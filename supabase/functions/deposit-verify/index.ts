// ---------------------------------------------------------------------------
// deposit-verify — the website's deposit verification endpoint.
// POST /functions/v1/deposit-verify
// The caller must be a signed-in user (Authorization: Bearer <user JWT>).
//
// CREATE (first call):
//   Auto: { kind: 'auto', trx_id, phone, method_name, method_number? }
//   QR:   { kind: 'qr', phone, method_name, method_number? }
//   DB-VERIFY-FIRST FLOW (William, FINAL RULE 2026-12-12 19:50 —
//   overrides the 19:11 reader-first rule): NOTHING is sent to the
//   Reader app until verification succeeds HERE. Wrong transaction
//   or wrong number must NEVER reach the Reader app (it was showing
//   verified for wrong transactions because query rows reached it).
//   So CREATE creates only the pending deposit (Auto) — NO
//   reader_requests row. Verification reads the ingested payment
//   SMS from reader_payments / payments: payment found + sender
//   matches the entered number + unused -> verify + credit Taka ->
//   ONLY THEN a reader_requests row is created with status
//   'verified', found=true, used=true as the accept signal to the
//   Reader, and the payment row is marked used. Sender mismatch ->
//   'wrong', no reader row ever. Payment not ingested yet ->
//   'pending' while the website polls (90s); still nothing after
//   90 seconds -> 'wrong'. Spent payment + correct number ->
//   'already_used'; wrong number -> only 'wrong' (strict number
//   rule). QR: same — no reader row, no placeholder deposit
//   (deposits.trx_id is NOT NULL); the newest unused payment by
//   phone is verified from the DB, spent payments never re-verify,
//   and polling uses a signed token instead of a DB row. The
//   accept-signal row is created only after credit, as above.
//   reader-verify stays only for legacy pending requests created
//   before this rule; deposit-verify never creates new ones, and
//   legacy answers still must pass the website sender match
//   (fail-closed) before any credit.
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
//   'pending'      — payment SMS not ingested yet (poll again, 90s).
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

const VERIFY_WINDOW_MS = 90 * 1000

/** Age check for the 90s verify window. Unknown start = still in window. */
function withinWindow(startIso: string | null | undefined): boolean {
  const ms = startIso ? Date.parse(startIso) : NaN
  return !Number.isFinite(ms) || (Date.now() - ms) < VERIFY_WINDOW_MS
}

// QR polling without any DB row: CREATE returns a signed token as
// request_id; POLL verifies the HMAC (keyed with the service key,
// never exposed) and re-runs the DB check. Nothing reaches the
// Reader app and no junk deposit is created while waiting.
type QrToken = { uid: string; phone: string; method: string; methodNumber: string; iat: number }

function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmacHex(data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(SERVICE_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function makeQrToken(t: QrToken): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify(t)))
  return `qr1.${payload}.${await hmacHex(payload)}`
}

async function readQrToken(token: string, userId: string): Promise<QrToken | null> {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'qr1') return null
  if ((await hmacHex(parts[1])) !== parts[2]) return null
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))
    const t = JSON.parse(json) as QrToken
    if (t.uid !== userId || !/^01[0-9]{9}$/.test(t.phone ?? '')) return null
    return t
  } catch {
    return null
  }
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
 * Send the accept signal to the Reader app + lock the payment row.
 * OWNER'S FINAL RULE (2026-12-12 19:50): NOTHING goes to the Reader
 * until verification succeeds here — this runs ONLY after the
 * website matched the sender itself AND the Taka was credited (or
 * verified-marked when auto_payment is OFF). With no legacy request
 * row, the verified/used row is CREATED here as the accept signal.
 */
type AcceptInfo = {
  userId: string | null
  phone: string | null
  method: string | null
  depositId: string | null
}

async function markUsedAfterCredit(
  sb: SB,
  requestId: string | null,
  trxId: string | null,
  amount: number,
  sender: string | null,
  accept?: AcceptInfo,
) {
  const now = new Date().toISOString()
  if (requestId) {
    // Legacy pending request: flip it to the accept signal.
    await sb.from('reader_requests').update({
      status: 'verified',
      found: true,
      used: true,
      amount,
      ...(sender ? { sender } : {}),
      updated_at: now,
    }).eq('id', requestId)
  } else if (accept?.depositId) {
    // DB-VERIFY-FIRST: this row IS the accept signal — created
    // only now, after match + credit. Nothing was sent to the
    // Reader app before this moment. Idempotent: skip if an
    // accept row for this deposit already exists (repeat poll).
    const { data: existing } = await sb.from('reader_requests')
      .select('id').eq('deposit_id', accept.depositId).eq('status', 'verified').limit(1).maybeSingle()
    if (!existing) {
      await sb.from('reader_requests').insert({
        user_id: accept.userId,
        trx_id: trxId,
        phone: accept.phone,
        last4: accept.phone ? digitsOnly(accept.phone).slice(-4) : null,
        amount,
        sender,
        method: accept.method,
        status: 'verified',
        found: true,
        used: true,
        deposit_id: accept.depositId,
      })
    }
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
  accept?: AcceptInfo,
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
    await markUsedAfterCredit(sb, requestId, trxId, amount, sender, accept)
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
  await markUsedAfterCredit(sb, requestId, trxId, amount, sender, accept)
  return { status: 'verified', amount, deposit_id: depId, request_id: requestId, credited: true }
}

/**
 * Check the current verification state of a deposit/request and credit it
 * when verified. Returns the status the website should show.
 *
 * OWNER'S FINAL FLOW (William, 2026-12-12 19:50, DB-VERIFY-FIRST):
 * user gives TrxID + number -> website verifies HERE from the
 * ingested payment SMS (reader_payments / payments), matching the
 * sender itself -> match + unused: verify + credit Taka -> ONLY
 * THEN the accept signal row (verified/found/used) is created for
 * the Reader app. Wrong transaction/number: 'wrong', and NOTHING
 * ever reaches the Reader. QR: newest unused payment by phone
 * from the DB; spent never re-verifies, new payment only. Legacy
 * pending reader_requests (created before this rule) are still
 * honoured, but their answers must pass the same fail-closed
 * website sender match before credit.
 */
async function tryVerify(
  sb: SB,
  deposit: Record<string, unknown> | null,
  request: Record<string, unknown> | null,
  opts?: { phone?: string; method?: string; methodNumber?: string },
): Promise<VerifyResult> {
  const requestId = (request?.id as string | null) ?? null
  const depositId = (deposit?.id as string | null) ?? (request?.deposit_id as string | null) ?? null
  const enteredPhone = opts?.phone ?? (request?.phone as string | null) ?? (deposit?.sender_number as string | null) ?? null
  const acceptFor = (depId: string | null): AcceptInfo => ({
    userId: (deposit?.user_id as string | null) ?? (request?.user_id as string | null) ?? null,
    phone: enteredPhone,
    method: opts?.method ?? (deposit?.method_name as string | null) ?? (request?.method as string | null) ?? null,
    depositId: depId,
  })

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
      // (used stays false). Keep polling within the 90s window in case the
      // payment row (with its sender) lands seconds later; then wrong.
      // senderMatches() alone is fail-open on missing values, so the
      // comparability check must come first here. (Other
      // senderMatches uses keep their skip-on-missing meaning.)
      const senderComparable = digitsOnly(sender).length >= 7
        && digitsOnly(enteredPhone).length >= 7
      if (!senderComparable) {
        const createdMs = request.created_at ? Date.parse(String(request.created_at)) : NaN
        const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < VERIFY_WINDOW_MS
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
            method_number: opts?.methodNumber ?? '',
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
      return await creditThenApprove(sb, depId, requestId, trxId, amount, maskSender(sender), acceptFor(depId))
    }
    if (request.status === 'not_found' || request.status === 'not_matched') {
      // NOT terminal yet: the payment SMS may land seconds after the
      // reader answered. Check the payment tables before saying wrong.
      const trxId = String(request.trx_id ?? deposit?.trx_id ?? '').toUpperCase() || null
      const createdMs = request.created_at ? Date.parse(String(request.created_at)) : NaN
      const recent = !Number.isFinite(createdMs) || (Date.now() - createdMs) < VERIFY_WINDOW_MS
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

  // DB-VERIFY-FIRST (Auto): verify from the ingested payment SMS.
  // No reader row exists and none is created unless this credits.
  if (deposit && deposit.trx_id) {
    const trxId = String(deposit.trx_id)
    const pay = await findPaymentByTrxId(sb, trxId)
    if (!pay) {
      // SMS not ingested yet: pending inside the 90s window (the
      // website polls), then 'wrong'. Nothing reaches the Reader.
      const startIso = (deposit.updated_at as string | null) ?? (deposit.created_at as string | null)
      if (withinWindow(startIso)) return { status: 'pending', deposit_id: depositId, request_id: requestId }
      return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
    }
    // STRICT NUMBER RULE + FAIL-CLOSED: sender must be comparable
    // and match the entered number before anything else. Wrong
    // number always shows 'wrong' — never 'verified', never
    // 'already_used', and no reader row is ever created.
    const senderComparable = digitsOnly(pay.sender as string | null).length >= 7
      && digitsOnly(enteredPhone).length >= 7
    if (!senderComparable || !senderMatches(pay.sender as string | null, enteredPhone)) {
      return { status: 'wrong', deposit_id: depositId, request_id: requestId, message: 'This transaction is wrong.' }
    }
    if (pay.used) {
      return { status: 'already_used', deposit_id: depositId, request_id: requestId, message: 'This transaction has already been used.' }
    }
    // Match + unused: credit now; the accept-signal row for the
    // Reader is created only after credit succeeds.
    const amount = Number(pay.amount)
    return await creditThenApprove(sb, depositId as string, requestId, trxId.toUpperCase(), amount, maskSender(pay.sender as string | null), acceptFor(depositId))
  }

  // DB-VERIFY-FIRST (QR): newest UNUSED payment by phone from the
  // DB. No reader row, no placeholder deposit (trx_id is NOT NULL)
  // — polling carries a signed token; the deposit is created only
  // on a match, and the accept-signal row only after credit.
  if (!deposit && request?.phone) {
    const startIso = (request.created_at as string | null) ?? null
    const pay = await findPaymentByPhone(sb, String(request.phone))
    if (!pay) {
      if (withinWindow(startIso)) return { status: 'pending', deposit_id: null, request_id: requestId }
      return { status: 'wrong', deposit_id: null, request_id: requestId, message: 'This transaction is wrong.' }
    }
    const payTrxId = String(pay.trx_id).toUpperCase()
    const { data: payDep } = await sb.from('deposits').select('id, user_id, status, verified').eq('id', `dep-${payTrxId}`).maybeSingle()
    if (payDep && payDep.status === 'approved' && payDep.verified === true) {
      // Spent payment: never re-verifies. Wait out the window for a
      // NEW payment from this number, then already_used.
      if (withinWindow(startIso)) return { status: 'pending', deposit_id: null, request_id: requestId }
      return { status: 'already_used', deposit_id: null, request_id: requestId, message: 'This transaction has already been used.' }
    }
    if (payDep && payDep.user_id !== request.user_id) {
      // Someone else's pending deposit for this payment: never
      // credit it here; wait for a newer payment, then wrong.
      if (withinWindow(startIso)) return { status: 'pending', deposit_id: null, request_id: requestId }
      return { status: 'wrong', deposit_id: null, request_id: requestId, message: 'This transaction is wrong.' }
    }
    // Synthetic verified request; sender match re-checked
    // fail-closed in the verified branch before credit, and the
    // accept-signal row is created only after credit.
    return await tryVerify(sb, payDep ?? null, {
      ...request, status: 'verified', trx_id: pay.trx_id,
      amount: pay.amount, sender: maskSender(pay.sender as string | null),
      method: (pay.method as string | null) ?? (request.method as string | null),
      deposit_id: payDep?.id ?? null,
    }, opts)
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
    if (pollRequestId && pollRequestId.startsWith('qr1.')) {
      // QR signed poll token: no DB row exists (nothing was sent
      // to the Reader); re-run the DB check from the token data.
      const t = await readQrToken(pollRequestId, userId)
      if (!t) return json({ ok: false, error: 'not_found' }, 404)
      const result = await tryVerify(sb, null, {
        id: null, user_id: userId, phone: t.phone, method: t.method,
        status: 'pending', created_at: new Date(t.iat).toISOString(),
      }, { phone: t.phone, method: t.method, methodNumber: t.methodNumber })
      return json({ ok: true, ...result, request_id: result.request_id ?? pollRequestId })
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
    // DB-VERIFY-FIRST: NO reader_requests row is created here.
    // Nothing goes to the Reader app until match + credit; only
    // then is the accept-signal row created (markUsedAfterCredit).
    const { data: existing } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    if (existing) {
      if (existing.status === 'approved' && existing.verified === true) {
        // STRICT NUMBER RULE: wrong number always 'wrong' — never
        // already_used, never verified.
        if (!senderMatches(existing.sender_number as string | null, phone)) {
          return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
        }
        return json({ ok: true, status: 'already_used', amount: existing.amount, deposit_id: depositId, message: 'This transaction has already been used.' })
      }
      if (existing.user_id !== userId) {
        // Another user's pending deposit: never verify/credit it
        // for someone else, and nothing reaches the Reader.
        if (!senderMatches(existing.sender_number as string | null, phone)) {
          return json({ ok: true, status: 'wrong', message: 'This transaction is wrong.' })
        }
        return json({ ok: true, status: 'already_used', message: 'This transaction has already been used.' })
      }
      // Existing PENDING deposit (same user retrying): update the
      // entered number and restart the 90s window, then re-run
      // the DB verify. Still no reader row.
      await sb.from('deposits').update({ sender_number: maskSender(phone), updated_at: new Date().toISOString() }).eq('id', depositId)
      const { data: dep } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
      // Honour a legacy pending request if one exists (pre-rule);
      // its answer still must pass the website sender match.
      const { data: legacyReq } = await sb.from('reader_requests').select('*').eq('deposit_id', depositId).order('created_at', { ascending: false }).limit(1).maybeSingle()
      const result = await tryVerify(sb, dep, legacyReq ?? null, { phone, method: methodName, methodNumber })
      return json({ ok: true, ...result })
    }
    // New deposit: pending only (placeholder amount until the
    // ingested payment gives the real one). Verify from the DB.
    const { error: depErr } = await sb.from('deposits').insert({
      id: depositId,
      user_id: userId,
      trx_id: trxId,
      amount: 0.01,
      method_name: methodName,
      method_number: methodNumber,
      sender_number: maskSender(phone),
      status: 'pending',
      kind: 'auto',
      verified: false,
    })
    if (depErr) return json({ ok: false, error: depErr.message }, 500)
    const { data: dep } = await sb.from('deposits').select('*').eq('id', depositId).maybeSingle()
    const result = await tryVerify(sb, dep, null, { phone, method: methodName, methodNumber })
    return json({ ok: true, ...result })
  }

  // ---- CREATE (QR): DB-VERIFY-FIRST, same final rule. ----
  // No reader row and no placeholder deposit (deposits.trx_id is
  // NOT NULL with id = 'dep-' || trx_id). Verify the newest
  // UNUSED payment by phone from the DB now; if the SMS has not
  // landed yet, return pending with a signed poll token — the
  // website polls for 90s and each poll re-checks the DB.
  // Nothing reaches the Reader app until match + credit, when
  // the accept-signal row is created. A spent payment never
  // re-verifies; only a NEW payment from the same number does.
  const qrRequest = {
    id: null, user_id: userId, phone, method: methodName,
    status: 'pending', created_at: new Date().toISOString(),
  }
  const result = await tryVerify(sb, null, qrRequest, { phone, method: methodName, methodNumber })
  if (result.status !== 'pending') return json({ ok: true, ...result })
  const token = await makeQrToken({
    uid: userId, phone, method: methodName, methodNumber, iat: Date.now(),
  })
  return json({ ok: true, status: 'pending', deposit_id: null, request_id: token, message: 'Waiting for your payment to arrive.' })
})
