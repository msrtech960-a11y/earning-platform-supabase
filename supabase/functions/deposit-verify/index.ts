// ---------------------------------------------------------------------------
// deposit-verify — the website's deposit verification endpoint.
// POST /functions/v1/deposit-verify
// The caller must be a signed-in user (Authorization: Bearer <user JWT>).
//
// CREATE (first call):
//   Auto: { kind: 'auto', trx_id, phone, method_name, method_number? }
//   QR:   { kind: 'qr', phone, method_name, method_number? }
//   READER-FIRST QUERY FLOW (William, clarified 2026-12-12 19:11):
//   we ASK the Reader app for the user's TrxID — the payment does
//   NOT need to be in our database first; the Reader app is the
//   source we query. So CREATE always creates the pending deposit
//   (placeholder amount) + a reader_requests row (status 'pending',
//   found=false, used=false) IMMEDIATELY, with no DB-first gate and
//   no wait-for-ingest. The Reader app sees the row via reader-poll
//   as a QUERY, looks the TrxID up, and sends back the correct
//   TrxID + sender number + amount. WE match the sender number
//   against the user's entered number ourselves. Match -> verify +
//   credit Taka -> only then confirm/tick (used=true) back to the
//   Reader. Wrong number -> only 'wrong', no credit, and no
//   confirmation/verified status in the Reader (the query row
//   itself being visible is expected and correct). Returns
//   { status, deposit_id?, request_id?, amount? }.
//   QR: same reader-first query — always create the request
//   immediately; the Reader answers with the newest payment from
//   the user's number. A spent/credited payment never re-verifies;
//   only a NEW payment from the same number does (second-payment
//   rule, William, 2026-12-11: never "already used" for a new
//   payment; already_used only when no newer payment arrived).
//   Auto keeps its TrxID rule: the same TrxID twice always shows
//   already_used (correct number only — wrong number sees 'wrong').
// POLL (later calls):
//   { deposit_id } or { request_id } or { trx_id }
//   Checks the linked reader_requests row and reader_payments; when the
//   payment is verified it credits the wallet atomically through the
//   credit_deposit RPC (idempotency key dep-{trxId} + the used flag).
//   Payment lookups read reader_payments first and fall back to the
//   guide's `payments` table (the author's app writes there directly via
//   REST; the payments->reader_payments trigger normally mirrors it, but
//   the fallback covers rows the trigger skipped or that predate it).
//
// Response status values:
//   'pending'      — waiting for the reader to verify (poll again).
//   'verified'     — verified; amount is the real amount. credited tells
//                    whether the wallet was credited (false when
//                    auto_payment is OFF — the deposit then waits for an
//                    admin approval).
//   'already_used' — "This transaction has already been used."
//   'wrong'        — "This transaction is wrong." (not found / sender
//                    mismatch).
//   'below_minimum'— matched payment is under Admin min_deposit:
//                    terminal clear message, no credit, payment NOT
//                    marked used (admin may credit manually later).
// Helpers are inlined (same as _shared/verify.ts) so this file can be
// pasted into the dashboard editor as-is.
// ---------------------------------------------------------------------------
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

// CORS — the website (earning-platform.pages.dev) calls this function from
// a browser, so the browser first sends an OPTIONS preflight. Without a
// CORS answer the preflight fails (405) and the browser blocks the POST —
// that was the "Could not reach the verification service" error. The
// function is still JWT-gated (getUserId), so `*` is safe here.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type SB = ReturnType<typeof serviceClient>

function serviceClient() {
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  })
}

function digitsOnly(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '')
}

function maskSender(sender: string | null | undefined): string {
  const d = digitsOnly(sender)
  if (!d) return ''
  if (d.length >= 7) return `${d.slice(0, 3)}***${d.slice(-4)}`
  return d
}

function senderMatches(maskedSender: string | null | undefined, phone: string | null | undefined): boolean {
  const s = digitsOnly(maskedSender)
  const p = digitsOnly(phone)
  if (!s || !p) return true
  if (s.length < 7 || p.length < 7) return true
  if (s.slice(-4) !== p.slice(-4)) return false
  if (s.slice(0, 3) === p.slice(0, 3)) return true
  // Sender stored without the leading 0 (e.g. 162***7908 for 0162...7908):
  // its first-3 then equals digits 2-4 of the full number.
  return s.slice(0, 3) === p.slice(1, 4)
}

async function getAutoPayment(sb: SB): Promise<boolean> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'auto_payment').maybeSingle()
  const v = (data as { value?: unknown } | null)?.value
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v === 'true'
  return false
}

// Binance (William 2026-12-14): reader amount is USD; credit Tk =
// USD * binance_deposit_rate (admin setting, default 120). No phone /
// sender match for Binance — Transaction ID only. bKash/Nagad/QR flow
// below is unchanged.
async function getMinDeposit(sb: SB): Promise<number> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'min_deposit').maybeSingle()
  const v = Number((data as { value?: unknown } | null)?.value)
  return Number.isFinite(v) && v > 0 ? v : 0
}
async function getBinanceRate(sb: SB): Promise<number> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'binance_deposit_rate').maybeSingle()
  const v = Number((data as { value?: unknown } | null)?.value)
  return Number.isFinite(v) && v > 0 ? v : 120
}
function isBinanceDeposit(deposit: Record<string, unknown> | null, request: Record<string, unknown> | null): boolean {
  return deposit?.kind === 'binance' || /binance/i.test(String(request?.method ?? ''))
}
async function toCreditAmount(sb: SB, binance: boolean, amount: number): Promise<number> {
  if (!binance) return amount
  return Math.round(amount * (await getBinanceRate(sb)) * 100) / 100
}

async function getUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization')
  if (!auth || !auth.startsWith('Bearer ')) return null
  const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } })
  const { data, error } = await anon.auth.getUser(auth.slice(7))
  if (error || !data?.user) return null
  return data.user.id
}

/**
 * Find a reader payment by TrxID. reader_payments is the primary table
 * (our Edge Functions + the payments->reader_payments trigger write it);
 * the guide's `payments` table is the fallback — the author's app writes
 * there directly via REST, and the trigger may not have mirrored a row
 * (a trx_id / amount the trigger skips, or a row that predates the
 * trigger). Returns the row from whichever table has it, or null.
 */
async function findPaymentByTrxId(sb: SB, trxId: string) {
  const { data: rp } = await sb
    .from('reader_payments')
    .select('trx_id, amount, sender, used')
    .eq('trx_id', trxId)
    .maybeSingle()
  if (rp) return rp
  const { data: p } = await sb
    .from('payments')
    .select('trx_id, amount, sender, used')
    .eq('trx_id', trxId)
    .maybeSingle()
  return p ?? null
}

/** Find an unused reader payment by phone (first-3 + last-4). Most recent first. */
async function findPaymentByPhone(sb: SB, phone: string) {
  const { data } = await sb
    .from('reader_payments')
    .select('trx_id, amount, sender, method, used')
    .eq('used', false)
    .order('received_at', { ascending: false, nullsFirst: false })
    .limit(50)
  for (const row of data ?? []) {
    if (senderMatches(row.sender as string | null, phone)) return row
  }
  // Fallback: the guide's `payments` table (author's app writes there
  // directly via REST; `payments` has created_at, not received_at).
  const { data: gp } = await sb
    .from('payments')
    .select('trx_id, amount, sender, method, used')
    .eq('used', false)
    .order('created_at', { ascending: false })
    .limit(50)
  for (const row of gp ?? []) {
    if (senderMatches(row.sender as string | null, phone)) return row
  }
  return null
}

type VerifyResult = {
  status: 'pending' | 'verified' | 'already_used' | 'wrong' | 'below_minimum'
  min_deposit?: number
  amount?: number | null
  deposit_id?: string | null
  request_id?: string | null
  credited?: boolean
  message?: string
}

/**
 * Check the current verification state of a deposit/request and credit it
 * when verified. Returns the status the website should show.
 */
/**
 * Mark a request + its reader payment as spent (the tick/approve the
 * reader app sees). OWNER'S RULE: this runs ONLY after the website has
 * matched the sender number itself AND the Taka has been credited (or
 * verified-marked when auto_payment is OFF). Never before.
 */
async function markUsedAfterCredit(
  sb: SB,
  requestId: string | null,
  trxId: string | null,
  amount: number,
  sender: string | null,
) {
  const now = new Date().toISOString()
  if (requestId) {
    await sb.from('reader_requests').update({
      status: 'verified',
      found: true,
      used: true,
      amount,
      ...(sender ? { sender } : {}),
      updated_at: now,
    }).eq('id', requestId)
  }
  if (trxId) {
    // Lock the payment row so it can never verify again. Both tables
    // have a `used` column; errors are ignored (row may live in only
    // one of them).
    await sb.from('reader_payments').update({ used: true, updated_at: now }).eq('trx_id', trxId)
    await sb.from('payments').update({ used: true }).eq('trx_id', trxId)
  }
}

/**
 * Credit a matched, verified deposit, THEN send the approve tick.
 * Order is the owner's flow: match (done by caller) -> credit Taka ->
 * used=true. If credit fails, nothing is marked used and the website
 * keeps polling (pending), so a retry can still credit.
 */
async function creditThenApprove(
  sb: SB,
  depId: string,
  requestId: string | null,
  trxId: string | null,
  amount: number,
  sender: string | null,
  requestAmount?: number,
): Promise<VerifyResult> {
  // Below Admin minimum (William 2026-12-16): terminal, clear message,
  // stop polling. No credit and payment stays UNUSED for manual handling.
  const minDeposit = await getMinDeposit(sb)
  if (minDeposit > 0 && amount > 0 && amount < minDeposit) {
    return { status: 'below_minimum', amount, min_deposit: minDeposit, deposit_id: depId, request_id: requestId, credited: false, message: `Minimum deposit ${minDeposit} Tk — you sent ${amount} Tk. Please contact support.` }
  }
  const autoPay = await getAutoPayment(sb)
  if (!autoPay) {
    await sb.from('deposits').update({
      amount,
      verified: true,
      verified_method: 'auto',
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', depId)
    await markUsedAfterCredit(sb, requestId, trxId, requestAmount ?? amount, sender)
    return { status: 'verified', amount, deposit_id: depId, request_id: requestId, credited: false, message: 'awaiting_admin_approval' }
  }
  const { data: credit, error: creditErr } = await sb.rpc('credit_deposit', { p_deposit_id: depId, p_amount: amount })
  if (creditErr) return { status: 'pending', deposit_id: depId, request_id: requestId }
  const credited = !!(credit as { ok?: boolean } | null)?.ok
  if (!credited && (credit as { reason?: string } | null)?.reason === 'below_minimum_deposit') {
    const minDeposit = await getMinDeposit(sb)
    return { status: 'below_minimum', amount, min_deposit: minDeposit, deposit_id: depId, request_id: requestId, credited: false, message: `Minimum deposit ${minDeposit} Tk — you sent ${amount} Tk. Please contact support.` }
  }
  if (!credited) {
    // RPC declined (e.g. already credited by reader-verify): only send
    // the tick if the deposit really is approved; otherwise keep polling.
    const { data: dep } = await sb.from('deposits').select('status, verified').eq('id', depId).maybeSingle()
    if (!(dep && dep.status === 'approved' && dep.verified === true)) {
      return { status: 'pending', deposit_id: depId, request_id: requestId }
    }
  }
  await markUsedAfterCredit(sb, requestId, trxId, requestAmount ?? amount, sender)
  // Silent per-method charge % is deducted inside credit_deposit; the user
  // only ever sees the NET amount added (never the charge/percent).
  const netAmount = Number((credit as { amount?: number } | null)?.amount ?? amount)
  return { status: 'verified', amount: Number.isFinite(netAmount) && netAmount > 0 ? netAmount : amount, deposit_id: depId, request_id: requestId, credited: true }
}

/**
 * Check the current verification state of a deposit/request and credit it
 * when verified. Returns the status the website should show.
 *
 * OWNER'S FLOW (William, 2026-12-12): user gives TrxID + number ->
 * website asks the reader app for that TrxID's sender number -> reader
 * returns it -> WEBSITE matches the numbers itself -> only on a match:
 * verify + credit Taka -> only then the tick/approve (used=true) so the
 * reader accepts the payment as spent. Wrong number: no verify, no
 * credit, no approve — only 'wrong'. QR: ask for the newest payment
 * from the number each time; a credited payment never verifies again,
 * only a NEW payment from the same number does.
 */
async function tryVerify(
  sb: SB,
  deposit: Record<string, unknown> | null,
  request: Record<string, unknown> | null,
): Promise<VerifyResult> {
  const requestId = (request?.id as string | null) ?? null
  const depositId = (deposit?.id as string | null) ?? (request?.deposit_id as string | null) ?? null
  const enteredPhone = (request?.phone as string | null) ?? (deposit?.sender_number as string | null) ?? null

  // Already credited.
  if (deposit && deposit.status === 'approved' && deposit.verified === true) {
    return { status: 'verified', amount: deposit.amount as number, deposit_id: depositId, request_id: requestId, credited: true }
  }

  // The reader answered the request.
  if (request) {
    if (request.status === 'verified') {
      const amount = Number(request.amount)
      if (!Number.isFinite(amount) || amount <= 0) {
        return { status: 'pending', deposit_id: depositId, request_id: requestId }
      }
      const trxId = String(request.trx_id ?? deposit?.trx_id ?? '').toUpperCase() || null
      if (isBinanceDeposit(deposit, request)) {
        // Binance: amount is USD from the reader; no sender/phone match.
        // Credit Tk = USD * rate; reader request keeps the USD amount.
        let depId = depositId
        if (!depId) return { status: 'pending', deposit_id: null, request_id: requestId }
        const creditAmount = await toCreditAmount(sb, true, amount)
        return await creditThenApprove(sb, depId, requestId, trxId, creditAmount, null, amount)
      }
      // WEBSITE MATCHES ITSELF: never credit on the reader's word alone.
      // The sender the reader returned must match the number the user
      // entered; if the answer carries no sender, fall back to the
      // payment row. Mismatch = 'wrong', no credit, no approve tick.
      let sender = (request.sender as string | null) ?? null
      const payRow = trxId ? await findPaymentByTrxId(sb, trxId) : null
      if (!sender && payRow) sender = payRow.sender as string | null
      // FAIL-CLOSED on this credit path: if no sender is available
      // anywhere (request.sender and the payment row both missing /
      // too short to compare), or the entered number is missing, the
      // match cannot be proven — do NOT credit and do NOT tick
      // (used stays false). Keep polling briefly in case the payment
      // row (with its sender) lands seconds later; after that, wrong.
      // senderMatches() alone is fail-open on missing values, so the
      // comparability check must come first here. (Other
      // senderMatches uses keep their skip-on-missing meaning.)
      const senderComparable = digitsOnly(sender).length >= 7
        && digitsOnly(enteredPhone).length >= 7
      if (!senderComparable) {
        const createdMs = request.created_at ? Date.parse(String(request.created_at)) : NaN
        const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < 15 * 1000
        if (recent) return { status: 'pending', deposit_id: depositId, request_id: requestId }
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      const senderOk = senderMatches(sender, enteredPhone)
        && (!payRow || senderMatches(payRow.sender as string | null, enteredPhone))
      if (!senderOk) {
        await sb.from('reader_requests').update({
          status: 'not_matched',
          found: false,
          used: false,
          message: 'sender_mismatch',
          updated_at: new Date().toISOString(),
        }).eq('id', requestId)
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      // QR: the deposit is created now, from the verified request.
      let depId = depositId
      if (!depId) {
        const userId = request.user_id as string | null
        if (!trxId || !userId) {
          return { status: 'pending', deposit_id: null, request_id: requestId }
        }
        depId = `dep-${trxId}`
        const { data: existing } = await sb.from('deposits').select('id, status, verified').eq('id', depId).maybeSingle()
        if (existing) {
          if (existing.status === 'approved' && existing.verified === true) {
            return { status: 'verified', amount, deposit_id: depId, request_id: requestId, credited: true }
          }
        } else {
          const { error } = await sb.from('deposits').insert({
            id: depId,
            user_id: userId,
            trx_id: trxId,
            amount,
            method_name: (request.method as string | null) ?? 'QR',
            method_number: '',
            sender_number: maskSender(sender),
            status: 'pending',
            kind: 'qr',
            verified: false,
          })
          if (error) return { status: 'pending', deposit_id: depId, request_id: requestId }
        }
        await sb.from('reader_requests').update({ deposit_id: depId, updated_at: new Date().toISOString() }).eq('id', requestId)
      }
      // Match confirmed above: credit first, approve tick after.
      return await creditThenApprove(sb, depId, requestId, trxId, amount, maskSender(sender))
    }
    if (request.status === 'not_found' || request.status === 'not_matched') {
      // Reader already answered not verified: show 'wrong' fast. Only a
      // brief 15s grace for an SMS landing right after the answer;
      // after that, wrong immediately — never spin for minutes.
      const trxId = String(request.trx_id ?? deposit?.trx_id ?? '').toUpperCase() || null
      const createdMs = request.created_at ? Date.parse(String(request.created_at)) : NaN
      const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < 15 * 1000
      if (trxId) {
        // Auto: look the TrxID up directly.
        const pay = await findPaymentByTrxId(sb, trxId)
        if (pay) {
          if (!isBinanceDeposit(deposit, request) && !senderMatches(pay.sender as string | null, enteredPhone)) {
            return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
          }
          if (pay.used) {
            return { status: 'already_used', deposit_id: depositId, request_id: requestId, message: 'This transaction has already been used.' }
          }
          // Late SMS, sender matches, unused: verify + credit now.
          // DB row stays 'pending'/found=false until credit succeeds
          // (markUsedAfterCredit writes verified) — no confirmation
          // shows anywhere before credit. Synthetic request only.
          return await tryVerify(sb, deposit, {
            ...request, status: 'verified', amount: pay.amount,
            sender: maskSender(pay.sender as string | null),
          })
        }
        // No payment row yet: keep polling briefly for the late SMS.
        if (recent) return { status: 'pending', deposit_id: depositId, request_id: requestId }
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      // QR: newest UNUSED payment from this number.
      if (request.phone) {
        const pay = await findPaymentByPhone(sb, String(request.phone))
        if (pay) {
          const payTrxId = String(pay.trx_id).toUpperCase()
          const { data: payDep } = await sb.from('deposits').select('status, verified').eq('id', `dep-${payTrxId}`).maybeSingle()
          if (payDep && payDep.status === 'approved' && payDep.verified === true) {
            // That payment is spent; only a NEW payment may verify.
            if (recent) return { status: 'pending', deposit_id: null, request_id: requestId }
            return { status: 'already_used', deposit_id: null, request_id: requestId, message: 'This transaction has already been used.' }
          }
          // Synthetic verified request; DB stays pending until credit.
          return await tryVerify(sb, null, {
            ...request, status: 'verified', trx_id: pay.trx_id,
            amount: pay.amount, sender: maskSender(pay.sender as string | null),
            method: (pay.method as string | null) ?? (request.method as string | null),
          })
        }
        if (recent) return { status: 'pending', deposit_id: null, request_id: requestId }
        return { status: 'wrong', deposit_id: null, request_id: requestId, message: 'This transaction is wrong.' }
      }
      return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
    }
    if (request.status === 'already_used') {
      // STRICT NUMBER RULE: a wrong number never sees already_used.
      const trxId = String(request.trx_id ?? deposit?.trx_id ?? '').toUpperCase() || null
      const pay = trxId ? await findPaymentByTrxId(sb, trxId) : null
      const sender = (pay?.sender as string | null) ?? (request.sender as string | null) ?? null
      if (!isBinanceDeposit(deposit, request) && sender && enteredPhone && !senderMatches(sender, enteredPhone)) {
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      return { status: 'already_used', deposit_id: depositId, request_id: requestId, message: 'This transaction has already been used.' }
    }
    if (request.status === 'invalid_key') {
      // The reader app rejected the request because its key did not match
      // the request. Terminal — never leave the website spinning on it.
      return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'Reader key mismatch — the reader app could not verify this request.' }
    }
  }

  // Still pending: check reader_payments directly (the payment may already
  // have been ingested even if the reader app has not answered yet).
  // Falls back to the guide's `payments` table (author's app, direct REST).
  if (deposit && deposit.trx_id) {
    const trxId = String(deposit.trx_id)
    const pay = await findPaymentByTrxId(sb, trxId)
    if (pay) {
      // STRICT NUMBER RULE (William, 2026-12-12): a wrong number must
      // ALWAYS show 'wrong' — never 'verified' and never
      // 'already_used', even when the TrxID is real and already spent.
      // The number check therefore comes BEFORE the used check. Only
      // the correct number may ever see already_used.
      const binance = isBinanceDeposit(deposit, request)
      if (!binance && enteredPhone && !senderMatches(pay.sender as string | null, enteredPhone)) {
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      if (pay.used) {
        return { status: 'already_used', deposit_id: depositId, request_id: requestId, message: 'This transaction has already been used.' }
      }
      // Found + unused + sender matches: credit now; DB status
      // verified/found/used is written only after credit succeeds.
      // Binance: pay.amount is USD, credit Tk = USD * rate.
      const amount = Number(pay.amount)
      const creditAmount = await toCreditAmount(sb, binance, amount)
      return await creditThenApprove(sb, depositId as string, requestId, trxId.toUpperCase(), creditAmount, binance ? null : maskSender(pay.sender as string | null), amount)
    }
    return { status: 'pending', deposit_id: depositId, request_id: requestId }
  }

  // QR, no deposit yet: look for a payment by phone (first-3 + last-4).
  // findPaymentByPhone returns only UNUSED payments, newest first.
  if (request && request.phone) {
    const pay = await findPaymentByPhone(sb, String(request.phone))
    if (!pay) return { status: 'pending', deposit_id: null, request_id: requestId }
    // A payment whose deposit is already approved + verified is SPENT:
    // never re-verify it as the user's new payment. Stay pending and
    // wait for the reader app's answer — it has the newest payment from
    // this number (verified), or already_used when there is none.
    const payTrxId = String(pay.trx_id).toUpperCase()
    const { data: payDep } = await sb.from('deposits').select('status, verified').eq('id', `dep-${payTrxId}`).maybeSingle()
    if (payDep && payDep.status === 'approved' && payDep.verified === true) {
      return { status: 'pending', deposit_id: null, request_id: requestId }
    }
    // Re-run as a synthetic verified request; DB row stays
    // pending/found=false until credit succeeds.
    return await tryVerify(sb, null, {
      ...request, status: 'verified', trx_id: pay.trx_id,
      amount: pay.amount, sender: maskSender(pay.sender as string | null),
      method: (pay.method as string | null) ?? (request.method as string | null),
    })
  }

  return { status: 'pending', deposit_id: depositId, request_id: requestId }
}

Deno.serve(async (req) => {
  // CORS preflight (the browser sends this before the real POST).
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const sb = serviceClient()

  const userId = await getUserId(req)
  if (!userId) return json({ ok: false, error: 'unauthorized' }, 401)

  // ---- POLL: { deposit_id } or { request_id } or { trx_id } ----
  const pollDepositId = typeof body.deposit_id === 'string' ? body.deposit_id : null
  const pollRequestId = typeof body.request_id === 'string' ? body.request_id : null
  const pollTrxId = typeof body.trx_id === 'string' && !body.kind ? body.trx_id.trim().toUpperCase() : null
  if (pollDepositId || pollRequestId || pollTrxId) {
    let deposit: Record<string, unknown> | null = null
    let request: Record<string, unknown> | null = null
    if (pollDepositId) {
      const { data } = await sb.from('deposits').select('*').eq('id', pollDepositId).eq('user_id', userId).maybeSingle()
      deposit = data
    } else if (pollTrxId) {
      const { data } = await sb.from('deposits').select('*').eq('trx_id', pollTrxId).eq('user_id', userId).maybeSingle()
      deposit = data
    }
    if (pollRequestId) {
      const { data } = await sb.from('reader_requests').select('*').eq('id', pollRequestId).eq('user_id', userId).maybeSingle()
      request = data
    } else if (deposit) {
      const { data } = await sb.from('reader_requests').select('*').eq('deposit_id', deposit.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
      request = data
    }
    if (!deposit && !request) return json({ ok: false, error: 'not_found' }, 404)
    const result = await tryVerify(sb, deposit, request)
    return json({ ok: true, ...result })
  }

  // ---- CREATE ----
  const kind = body.kind === 'qr' ? 'qr' : body.kind === 'binance' ? 'binance' : 'auto'
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  const methodName = typeof body.method_name === 'string' && body.method_name ? body.method_name : (kind === 'qr' ? 'QR' : 'Auto')
  const methodNumber = typeof body.method_number === 'string' ? body.method_number : ''
  if (kind !== 'binance' && !/^01[0-9]{9}$/.test(phone)) {
    return json({ ok: false, error: 'invalid_phone' }, 400)
  }

  if (kind === 'auto' || kind === 'binance') {
    const binance = kind === 'binance'
    const trxId = typeof body.trx_id === 'string' ? body.trx_id.trim().toUpperCase() : ''
    if (!(binance ? /^[A-Z0-9]{6,64}$/ : /^[A-Z0-9]{6,20}$/).test(trxId)) {
      return json({ ok: false, error: 'invalid_trx_id' }, 400)
    }
    const depositId = `dep-${trxId}`
    // Helper: create a fresh reader QUERY row. The Reader app sees
    // it via reader-poll, looks the TrxID up, and answers with the
    // correct TrxID + sender number + amount. Status stays
    // 'pending', found=false, used=false — a query, never a
    // confirmation. Confirmation/verified is written only after
    // match + credit (markUsedAfterCredit).
    const createReaderQuery = async () => {
      const { data: reqRow, error: reqErr } = await sb.from('reader_requests').insert({
        user_id: userId,
        trx_id: trxId,
        phone: binance ? null : phone,
        last4: binance ? null : phone.slice(-4),
        sender: binance ? null : maskSender(phone),
        method: binance ? 'Binance' : methodName,
        status: 'pending',
        found: false,
        used: false,
        deposit_id: depositId,
      }).select('*').single()
      if (reqErr) throw new Error(reqErr.message)
      return reqRow
    }
    // A deposit for this TrxID already exists.
    const { data: existing } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    if (existing) {
      if (existing.status === 'approved' && existing.verified === true) {
        // STRICT NUMBER RULE (William, 2026-12-12): wrong number
        // always shows 'wrong' — never already_used, never
        // verified. Only the number that made the payment may see
        // its real status.
        if (!binance && !senderMatches(existing.sender_number as string | null, phone)) {
          return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
        }
        return json({ ok: true, status: 'already_used', amount: existing.amount, deposit_id: depositId, message: 'This transaction has already been used.' })
      }
      if (existing.user_id !== userId) {
        // Another user's pending deposit for this TrxID: never
        // re-query or credit it for someone else.
        if (!binance && !senderMatches(existing.sender_number as string | null, phone)) {
          return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
        }
        return json({ ok: true, status: 'already_used', message: 'This transaction has already been used.' })
      }
      // Existing PENDING deposit (same user retrying): RE-QUERY the
      // Reader app with a fresh request — unless a pending query
      // less than 30s old already exists (Reader may still be
      // answering that one; don't spam it with duplicates).
      const { data: latestReq } = await sb.from('reader_requests').select('*').eq('deposit_id', depositId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const latestAgeMs = latestReq?.created_at ? Date.now() - Date.parse(String(latestReq.created_at)) : Infinity
      let req = latestReq
      const reuseLatest = latestReq && (
        latestReq.status === 'verified'
        || (latestReq.status === 'pending' && latestAgeMs < 30 * 1000 && (binance || latestReq.phone === phone))
      )
      if (!reuseLatest) {
        // Keep the deposit's entered number current (user may have
        // corrected it on retry); the fresh query carries it too.
        if (!binance) await sb.from('deposits').update({ sender_number: maskSender(phone), updated_at: new Date().toISOString() }).eq('id', depositId)
        try {
          req = await createReaderQuery()
        } catch (e) {
          return json({ ok: false, error: (e as Error).message }, 500)
        }
      }
      const result = await tryVerify(sb, existing, req)
      return json({ ok: true, ...result, request_id: (req?.id as string | null) ?? result.request_id ?? null })
    }
    // READER-FIRST: no DB-first gate, no wait-for-ingest. Create
    // the pending deposit (placeholder amount until the Reader
    // answers with the real one) + the reader query IMMEDIATELY.
    // The payment does not need to be in our DB first — the
    // Reader app is the source we query. We match the sender it
    // returns against the entered number ourselves (tryVerify /
    // reader-verify, fail-closed); wrong number = only 'wrong',
    // no credit, no confirmation in the Reader.
    const { error: depErr } = await sb.from('deposits').insert({
      id: depositId,
      user_id: userId,
      trx_id: trxId,
      amount: 0.01,
      currency: binance ? 'USDT' : 'BDT',
      method_name: binance ? 'Binance' : methodName,
      method_number: methodNumber,
      sender_number: binance ? '' : maskSender(phone),
      status: 'pending',
      kind,
      verified: false,
    })
    if (depErr) return json({ ok: false, error: depErr.message }, 500)
    let reqRow
    try {
      reqRow = await createReaderQuery()
    } catch (e) {
      return json({ ok: false, error: (e as Error).message }, 500)
    }
    const { data: dep } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    // Immediate check is only the DB fallback (payment already
    // ingested); otherwise this returns 'pending' and the website
    // polls while the Reader answers the query.
    const result = await tryVerify(sb, dep, reqRow)
    if (result.status === 'wrong' || result.status === 'already_used') {
      // DB fallback already settled it terminally: close the query
      // row so it does not linger as a pending confirmation-like
      // entry in the Reader. found/used stay false — no tick.
      await sb.from('reader_requests').update({
        status: result.status === 'wrong' ? 'not_matched' : 'already_used',
        found: false,
        used: false,
        message: result.status === 'wrong' ? 'sender_mismatch' : 'already_used',
        updated_at: new Date().toISOString(),
      }).eq('id', reqRow.id)
    }
    return json({ ok: true, ...result, request_id: reqRow?.id ?? null })
  }

  // ---- CREATE (QR): reader-first query, same as Auto. ----
  // Always create the reader request IMMEDIATELY (no DB-first
  // wait/pre-check): we ASK the Reader app for the newest payment
  // from the user's number, it answers with TrxID + sender +
  // amount, and we match the sender ourselves before crediting.
  // QR second-payment rule (William, 2026-12-11): the same number
  // paying again must NEVER show "already used" for the new
  // payment; a spent/credited payment never re-verifies — only a
  // NEW payment does. Spent-payment guards live in tryVerify and
  // reader-verify. The query row is 'pending', found=false,
  // used=false — visible in the Reader as a query (expected);
  // confirmation/verified only after match + credit.
  const { data: reqRow, error: reqErr } = await sb.from('reader_requests').insert({
    user_id: userId,
    phone,
    last4: phone.slice(-4),
    method: methodName,
    status: 'pending',
    found: false,
    used: false,
  }).select('id').single()
  if (reqErr) return json({ ok: false, error: reqErr.message }, 500)
  return json({ ok: true, status: 'pending', deposit_id: null, request_id: reqRow?.id ?? null, message: 'Waiting for the reader to verify your payment.' })
})
