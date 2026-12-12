// ---------------------------------------------------------------------------
// deposit-verify — the website's deposit verification endpoint.
// POST /functions/v1/deposit-verify
// The caller must be a signed-in user (Authorization: Bearer <user JWT>).
//
// CREATE (first call):
//   Auto: { kind: 'auto', trx_id, phone, method_name, method_number? }
//   QR:   { kind: 'qr', phone, method_name, method_number? }
//   GATE: if the TrxID IS in reader_payments but its sender does not
//   match the user's number, the call is rejected as 'wrong' and NO
//   deposit and NO reader request are created — the TrxID is never
//   shown as correct and the status never shows Accept for a wrong
//   number. NO CONFIRMATION BEFORE VERIFY (William, 2026-12-12): if
//   the TrxID is NOT in the database yet, the function first waits a
//   few seconds for the late SMS ingest BEFORE creating anything —
//   if the payment lands and the sender mismatches, it returns
//   'wrong' having created NO deposit and NO reader request, so the
//   Reader app sees/shows nothing at all for a wrong number. Only if
//   the payment is still absent after the wait is a pending request
//   created to ask the reader app (status 'pending', found=false,
//   used=false); a confirmation/verified status appears in the
//   Reader only after match + credit. Returns
//   { status, deposit_id?, request_id?, amount? }.
//   QR second-payment rule (William, 2026-12-11): the same number
//   paying again must NEVER show "already used" for the new payment —
//   the function asks the reader app, which answers with the newest
//   payment from that number (verified) when one arrived. It DOES show
//   already_used when the same number did NOT pay again (the app's
//   newest payment is already credited). Auto keeps its TrxID rule:
//   the same TrxID twice always shows already_used.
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Wait briefly for a late SMS ingest before creating any deposit or
 * reader request. OWNER'S RULE (William, 2026-12-12): a wrong number
 * must show NO confirmation in the Reader app / database — so while
 * the payment is not in the DB yet, poll for it first; if it lands
 * and the sender mismatches, the caller rejects with 'wrong' having
 * created nothing. ~1s polls, ~6s total, well within function limits;
 * the frontend spinner is already showing meanwhile.
 */
async function waitForPaymentByTrxId(sb: SB, trxId: string) {
  let pay = await findPaymentByTrxId(sb, trxId)
  for (let i = 0; !pay && i < 6; i++) {
    await sleep(1000)
    pay = await findPaymentByTrxId(sb, trxId)
  }
  return pay
}

/** Same late-SMS wait for QR: newest unused payment from this number. */
async function waitForPaymentByPhone(sb: SB, phone: string) {
  let pay = await findPaymentByPhone(sb, phone)
  for (let i = 0; !pay && i < 6; i++) {
    await sleep(1000)
    pay = await findPaymentByPhone(sb, phone)
  }
  return pay
}

type VerifyResult = {
  status: 'pending' | 'verified' | 'already_used' | 'wrong'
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
): Promise<VerifyResult> {
  const autoPay = await getAutoPayment(sb)
  if (!autoPay) {
    await sb.from('deposits').update({
      amount,
      verified: true,
      verified_method: 'auto',
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', depId)
    await markUsedAfterCredit(sb, requestId, trxId, amount, sender)
    return { status: 'verified', amount, deposit_id: depId, request_id: requestId, credited: false, message: 'awaiting_admin_approval' }
  }
  const { data: credit, error: creditErr } = await sb.rpc('credit_deposit', { p_deposit_id: depId, p_amount: amount })
  if (creditErr) return { status: 'pending', deposit_id: depId, request_id: requestId }
  const credited = !!(credit as { ok?: boolean } | null)?.ok
  if (!credited) {
    // RPC declined (e.g. already credited by reader-verify): only send
    // the tick if the deposit really is approved; otherwise keep polling.
    const { data: dep } = await sb.from('deposits').select('status, verified').eq('id', depId).maybeSingle()
    if (!(dep && dep.status === 'approved' && dep.verified === true)) {
      return { status: 'pending', deposit_id: depId, request_id: requestId }
    }
  }
  await markUsedAfterCredit(sb, requestId, trxId, amount, sender)
  return { status: 'verified', amount, deposit_id: depId, request_id: requestId, credited: true }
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
        const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < 2 * 60 * 1000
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
      // NOT terminal yet: the payment SMS may land seconds after the
      // reader answered. Check the payment tables before saying wrong.
      const trxId = String(request.trx_id ?? deposit?.trx_id ?? '').toUpperCase() || null
      const createdMs = request.created_at ? Date.parse(String(request.created_at)) : NaN
      const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < 2 * 60 * 1000
      if (trxId) {
        // Auto: look the TrxID up directly.
        const pay = await findPaymentByTrxId(sb, trxId)
        if (pay) {
          if (!senderMatches(pay.sender as string | null, enteredPhone)) {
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
      if (sender && enteredPhone && !senderMatches(sender, enteredPhone)) {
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
      if (enteredPhone && !senderMatches(pay.sender as string | null, enteredPhone)) {
        return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
      }
      if (pay.used) {
        return { status: 'already_used', deposit_id: depositId, request_id: requestId, message: 'This transaction has already been used.' }
      }
      // Found + unused + sender matches: credit now; DB status
      // verified/found/used is written only after credit succeeds.
      const amount = Number(pay.amount)
      return await creditThenApprove(sb, depositId as string, requestId, trxId.toUpperCase(), amount, maskSender(pay.sender as string | null))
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
  const kind = body.kind === 'qr' ? 'qr' : 'auto'
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  const methodName = typeof body.method_name === 'string' && body.method_name ? body.method_name : (kind === 'qr' ? 'QR' : 'Auto')
  const methodNumber = typeof body.method_number === 'string' ? body.method_number : ''
  if (!/^01[0-9]{9}$/.test(phone)) {
    return json({ ok: false, error: 'invalid_phone' }, 400)
  }

  if (kind === 'auto') {
    const trxId = typeof body.trx_id === 'string' ? body.trx_id.trim().toUpperCase() : ''
    if (!/^[A-Z0-9]{6,20}$/.test(trxId)) {
      return json({ ok: false, error: 'invalid_trx_id' }, 400)
    }
    const depositId = `dep-${trxId}`
    // A deposit for this TrxID already exists.
    const { data: existing } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    if (existing) {
      // STRICT NUMBER RULE (William, 2026-12-12): wrong number always
      // shows 'wrong' — never already_used, never verified. Only the
      // number that made the payment may see its real status.
      if (!senderMatches(existing.sender_number as string | null, phone)) {
        return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
      }
      if (existing.user_id !== userId) {
        return json({ ok: true, status: 'already_used', message: 'This transaction has already been used.' })
      }
      if (existing.status === 'approved' && existing.verified === true) {
        return json({ ok: true, status: 'already_used', amount: existing.amount, deposit_id: depositId, message: 'This transaction has already been used.' })
      }
      const { data: req } = await sb.from('reader_requests').select('*').eq('deposit_id', depositId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const result = await tryVerify(sb, existing, req)
      return json({ ok: true, ...result })
    }
    // GATE (William's rule): if the TrxID IS in the database but its
    // sender does not match the user's number, reject now — create NO
    // deposit and NO reader request, so the TrxID is never shown as
    // correct and the status never shows Accept for a wrong number.
    // But if the TrxID is NOT in the database yet, the payment may
    // still be only in the reader app (a test message, or an SMS not
    // yet ingested) — so create the deposit + request and ask the
    // reader app, which checks its own local store. The deposit stays
    // pending and nothing shows as correct/Accept until the app
    // confirms the match.
    // (reader_payments first, then the guide's `payments` table.)
    // NO CONFIRMATION BEFORE VERIFY: if the payment is not in the DB
    // yet, wait ~6s for the late SMS BEFORE creating the deposit or
    // the reader request. If it lands with a mismatched sender, the
    // gate below returns 'wrong' and nothing was created — the
    // Reader app never sees a confirmation for a wrong number.
    const pay = await waitForPaymentByTrxId(sb, trxId)
    // STRICT NUMBER RULE (William, 2026-12-12): number check FIRST.
    // Wrong number + real TrxID = 'wrong' immediately, no deposit, no
    // reader request, and never already_used/verified. Only the
    // correct number proceeds (and only then is the reader asked /
    // the payment verified).
    if (pay && !senderMatches(pay.sender as string | null, phone)) {
      return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
    }
    if (pay && pay.used) {
      return json({ ok: true, status: 'already_used', message: 'This transaction has already been used.' })
    }
    const amount = pay && !pay.used ? Number(pay.amount) : 0.01
    // Create the deposit (real amount when matched, else placeholder
    // 0.01 until the reader confirms the real amount) + the linked
    // verification request.
    const { error: depErr } = await sb.from('deposits').insert({
      id: depositId,
      user_id: userId,
      trx_id: trxId,
      amount,
      method_name: methodName,
      method_number: methodNumber,
      sender_number: maskSender(phone),
      status: 'pending',
      kind: 'auto',
      verified: false,
    })
    if (depErr) return json({ ok: false, error: depErr.message }, 500)
    const { data: reqRow, error: reqErr } = await sb.from('reader_requests').insert({
      user_id: userId,
      trx_id: trxId,
      phone,
      last4: phone.slice(-4),
      sender: maskSender(phone),
      method: methodName,
      status: 'pending',
      found: false,
      used: false,
      deposit_id: depositId,
    }).select('id').single()
    if (reqErr) return json({ ok: false, error: reqErr.message }, 500)
    const { data: dep } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    const result = await tryVerify(sb, dep, reqRow ? { ...reqRow, user_id: userId, trx_id: trxId, phone, deposit_id: depositId, status: 'pending' } : null)
    return json({ ok: true, ...result, request_id: reqRow?.id ?? null })
  }

  // ---- CREATE (QR): no TrxID yet, so only the request is created. ----
  // QR second-payment rule (William, 2026-12-11): the same number paying
  // again must NEVER show "already used" for the new payment. A payment
  // found in the database whose deposit is already approved + verified
  // is SPENT — it must not block a newer payment from the same number.
  // Fall through and ask the reader app instead: the app answers with
  // the newest payment it has (verified), or already_used when there is
  // no newer payment. Auto keeps its TrxID rule: the same TrxID twice
  // always shows already_used (see the Auto branch above).
  // NO CONFIRMATION BEFORE VERIFY: wait ~6s for a late SMS first, so
  // a payment that lands in that window verifies (or is rejected as
  // spent/mismatched) without a pending confirmation ever showing in
  // the Reader app. Only if nothing usable arrives is a pending
  // request created to ask the reader app.
  let pay = await waitForPaymentByPhone(sb, phone)
  let spentPay = false
  if (pay) {
    const spentTrxId = String(pay.trx_id).toUpperCase()
    const { data: spentDep } = await sb.from('deposits').select('status, verified').eq('id', `dep-${spentTrxId}`).maybeSingle()
    spentPay = !!spentDep && spentDep.status === 'approved' && spentDep.verified === true
  }
  if (pay && spentPay) {
    // Newest unused-looking payment is actually spent: give a brand-new
    // payment a few seconds to land before asking the reader app, so
    // no confirmation shows for the old payment.
    let newer = null
    for (let i = 0; i < 6 && !newer; i++) {
      await sleep(1000)
      const cand = await findPaymentByPhone(sb, phone)
      if (cand && String(cand.trx_id).toUpperCase() !== String(pay.trx_id).toUpperCase()) newer = cand
    }
    if (newer) {
      pay = newer
      const nid = String(pay.trx_id).toUpperCase()
      const { data: nDep } = await sb.from('deposits').select('status, verified').eq('id', `dep-${nid}`).maybeSingle()
      spentPay = !!nDep && nDep.status === 'approved' && nDep.verified === true
    }
  }
  if (pay && !spentPay) {
    // Payment already in reader_payments: create the deposit + verify now.
    const trxId = String(pay.trx_id).toUpperCase()
    const depositId = `dep-${trxId}`
    const { data: existing } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    if (existing) {
      const { data: req } = await sb.from('reader_requests').select('*').eq('deposit_id', depositId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const result = await tryVerify(sb, existing, req)
      return json({ ok: true, ...result })
    }
    const amount = Number(pay.amount)
    const { error: depErr } = await sb.from('deposits').insert({
      id: depositId,
      user_id: userId,
      trx_id: trxId,
      amount,
      method_name: methodName,
      method_number: methodNumber,
      sender_number: maskSender(pay.sender as string | null),
      status: 'pending',
      kind: 'qr',
      verified: false,
    })
    if (depErr) return json({ ok: false, error: depErr.message }, 500)
    const { data: reqRow } = await sb.from('reader_requests').insert({
      user_id: userId,
      trx_id: trxId,
      phone,
      last4: phone.slice(-4),
      amount,
      sender: maskSender(pay.sender as string | null),
      method: methodName,
      // No confirmation before credit: DB row is pending/found=false;
      // verified/found/used written only by markUsedAfterCredit.
      status: 'pending',
      found: false,
      used: false,
      deposit_id: depositId,
    }).select('id').single()
    const { data: dep } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    const result = await tryVerify(sb, dep, reqRow ? { ...reqRow, user_id: userId, trx_id: trxId, phone, deposit_id: depositId, status: 'verified', amount, sender: maskSender(pay.sender as string | null) } : null)
    return json({ ok: true, ...result, request_id: reqRow?.id ?? null })
  }
  // No matching payment in the database yet: the payment may still be
  // only in the reader app (a test message, or an SMS not yet ingested)
  // — create the pending request and ask the reader app, which checks
  // its own local store. Nothing shows as correct/Accept until the app
  // confirms the match.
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
