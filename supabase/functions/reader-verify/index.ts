// ---------------------------------------------------------------------------
// reader-verify — the reader app answers a verification request.
// POST /functions/v1/reader-verify
// body { request_id, trx_id, amount, sender, method, sim_slot, status,
//        found, reader_key, claimed_by }
// The reader key is validated by SHA-256 against gateway_config (and
// gateway_config.active must be true); a wrong key returns 403.
// On status 'verified' the WEBSITE matches the sender number itself
// (fail-closed: a missing/too-short sender or phone never credits),
// credits the wallet ATOMICALLY through the credit_deposit RPC when
// the request is linked to a deposit (Auto) or carries a user (QR) and
// platform_settings auto_payment is true — and ONLY AFTER the credit
// succeeds (or the deposit is verified-marked when auto_payment is
// false) sends the approve tick: reader_requests used=true and the
// matching reader_payments row used=true. Wrong number: no credit, no
// tick, only not_matched. (Idempotency: dep-{trxId} key + used flag,
// so it never credits twice.)
// On 'not_found' / 'already_used' / 'not_matched' it records that status
// and never credits. Returns { ok, verified, credited }.
// Helpers are inlined (same as _shared/verify.ts) so this file can be
// pasted into the dashboard editor as-is.
// ---------------------------------------------------------------------------
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

type SB = ReturnType<typeof serviceClient>

function serviceClient() {
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Field-name flexibility (reader-api-guide): the app may send a field as
// snake_case (reader_key, trx_id) or camelCase (readerKey, trxId). Read
// either — the guide promises both names work.
function str(body: Record<string, unknown>, ...names: string[]): string | null {
  for (const n of names) {
    const v = body[n]
    if (typeof v === 'string') return v
  }
  return null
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
  // Sender stored without the leading 0 (e.g. 162***7908 for 0162...7908).
  return s.slice(0, 3) === p.slice(1, 4)
}

async function getAutoPayment(sb: SB): Promise<boolean> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'auto_payment').maybeSingle()
  const v = (data as { value?: unknown } | null)?.value
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v === 'true'
  return false
}

// Binance (William 2026-12-14): reader amount is USD, credit Tk =
// USD * binance_deposit_rate (default 120); no sender/phone match.
async function getBinanceRate(sb: SB): Promise<number> {
  const { data } = await sb.from('platform_settings').select('value').eq('key', 'binance_deposit_rate').maybeSingle()
  const v = Number((data as { value?: unknown } | null)?.value)
  return Number.isFinite(v) && v > 0 ? v : 120
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const readerKey = str(body, 'reader_key', 'readerKey')

  const sb = serviceClient()
  if (!readerKey) return json({ ok: false, error: 'missing_key' }, 403)
  const { data: cfg, error: cfgErr } = await sb
    .from('gateway_config')
    .select('key_hash, active')
    .eq('id', 'default')
    .maybeSingle()
  if (cfgErr || !cfg || !cfg.active || !cfg.key_hash) {
    return json({ ok: false, error: 'gateway_inactive' }, 403)
  }
  if ((await sha256Hex(readerKey)) !== cfg.key_hash) {
    return json({ ok: false, error: 'invalid_key' }, 403)
  }

  const requestId = str(body, 'request_id', 'requestId') ?? ''
  if (!requestId) return json({ ok: false, error: 'missing_request_id' }, 400)
  const { data: request, error: reqErr } = await sb
    .from('reader_requests')
    .select('*')
    .eq('id', requestId)
    .maybeSingle()
  if (reqErr || !request) return json({ ok: false, error: 'request_not_found' }, 404)

  // Idempotent: an already-answered request is never credited twice.
  if (request.used && request.status === 'verified') {
    let credited = false
    if (request.deposit_id) {
      const { data: dep } = await sb
        .from('deposits')
        .select('status, verified')
        .eq('id', request.deposit_id)
        .maybeSingle()
      credited = !!dep && dep.status === 'approved' && dep.verified === true
    }
    return json({ ok: true, verified: true, credited, amount: request.amount ?? null })
  }

  const status = str(body, 'status') ?? 'not_found'
  const found = body.found === true
  const trxId = (str(body, 'trx_id', 'trxId') ?? '').trim().toUpperCase()
  const amount = Number(body.amount)
  const senderMasked = maskSender(str(body, 'sender'))
  const method = str(body, 'method')
  const simSlotRaw = body.sim_slot ?? body.simSlot
  const simSlot = simSlotRaw === 1 || simSlotRaw === 2 ? simSlotRaw : null
  const claimedBy = str(body, 'claimed_by', 'claimedBy')
  const now = new Date().toISOString()

  // ---- Non-verified answers: record the status, never credit. ----
  if (status !== 'verified' || !found) {
    const finalStatus = ['not_found', 'already_used', 'not_matched', 'invalid_key'].includes(status)
      ? status
      : 'not_found'
    await sb.from('reader_requests').update({
      status: finalStatus,
      found: false,
      used: false,
      message: finalStatus,
      updated_at: now,
    }).eq('id', requestId)
    return json({ ok: true, verified: false, credited: false, status: finalStatus })
  }

  // ---- Verified: sanity checks before any money moves. ----
  if (!trxId || !/^[A-Z0-9]{6,64}$/.test(trxId) || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
    await sb.from('reader_requests').update({ status: 'not_matched', found: false, message: 'bad_answer', updated_at: now }).eq('id', requestId)
    return json({ ok: true, verified: false, credited: false, status: 'not_matched' })
  }
  // Auto requests carry a trx_id: the answer must be for that same TrxID.
  if (request.trx_id && request.trx_id !== trxId) {
    await sb.from('reader_requests').update({ status: 'not_matched', found: false, message: 'trx_mismatch', updated_at: now }).eq('id', requestId)
    return json({ ok: true, verified: false, credited: false, status: 'not_matched' })
  }
  // FAIL-CLOSED sender match (owner's flow): the website matches the
  // sender number itself before any money moves. If the sender or the
  // request phone is missing/too short to compare (first-3 + last-4
  // needs 7 digits), do NOT credit and do NOT tick — not_matched.
  // senderMatches() alone is fail-open on missing values, so the
  // comparability check must come first on this credit path.
  const binance = /binance/i.test(String(request.method ?? '')) || /binance/i.test(method ?? '')
  const creditAmount = binance ? Math.round(amount * (await getBinanceRate(sb)) * 100) / 100 : amount
  const senderComparable = digitsOnly(senderMasked).length >= 7
    && digitsOnly(request.phone as string | null).length >= 7
  if (!binance && (!senderComparable || !senderMatches(senderMasked, request.phone))) {
    await sb.from('reader_requests').update({ status: 'not_matched', found: false, message: 'sender_mismatch', updated_at: now }).eq('id', requestId)
    return json({ ok: true, verified: false, credited: false, status: 'not_matched' })
  }

  // ---- Resolve the deposit: Auto already has one; QR creates it now. ----
  let depositId: string | null = request.deposit_id as string | null
  if (depositId) {
    const { data: dep } = await sb.from('deposits').select('id, status, verified').eq('id', depositId).maybeSingle()
    if (dep && dep.status === 'approved' && dep.verified === true) {
      // The payment is already credited: mark the request already_used
      // so the website's poll ends with "already used" instead of
      // spinning on a request that will never change. (The app answered
      // from a stale local copy — it still marks the payment credited
      // locally from this response.)
      await sb.from('reader_requests').update({ status: 'already_used', found: true, used: false, message: 'already_used', updated_at: now }).eq('id', requestId)
      return json({ ok: true, verified: true, credited: true, amount })
    }
    if (!dep) depositId = null
  }
  if (!depositId) {
    // QR: create the deposit from the reader's answer (real TrxID + amount).
    if (!request.user_id) {
      return json({ ok: false, error: 'request_has_no_user' }, 400)
    }
    depositId = `dep-${trxId}`
    const { data: existing } = await sb.from('deposits').select('id, status, verified').eq('id', depositId).maybeSingle()
    if (existing) {
      if (existing.status === 'approved' && existing.verified === true) {
        // Already credited: mark the request already_used so the
        // website's poll ends with "already used" instead of spinning
        // on a request that will never change (see above).
        await sb.from('reader_requests').update({ status: 'already_used', found: true, used: false, message: 'already_used', updated_at: now }).eq('id', requestId)
        return json({ ok: true, verified: true, credited: true, amount })
      }
    } else {
      const { error: insErr } = await sb.from('deposits').insert({
        id: depositId,
        user_id: request.user_id,
        trx_id: trxId,
        amount: creditAmount,
        method_name: method ?? 'QR',
        method_number: '',
        sender_number: senderMasked,
        status: 'pending',
        kind: 'qr',
        verified: false,
      })
      if (insErr) return json({ ok: false, error: insErr.message }, 500)
    }
  }

  // ---- Record the verified answer, but NO approve tick yet. ----
  // OWNER'S RULE: match (done above) -> credit Taka -> only then
  // used=true, so the reader app accepts the payment as spent only
  // after the money actually moved. If credit fails, used stays
  // false and a retry (reader answer again, or the website's
  // deposit-verify poll) can still credit.
  await sb.from('reader_requests').update({
    trx_id: trxId,
    amount,
    sender: senderMasked,
    method,
    sim_slot: simSlot,
    status: 'verified',
    found: true,
    used: false,
    claimed_by: claimedBy,
    deposit_id: depositId,
    updated_at: now,
  }).eq('id', requestId)

  const sendApproveTick = async () => {
    const tickAt = new Date().toISOString()
    await sb.from('reader_requests').update({ used: true, updated_at: tickAt }).eq('id', requestId)
    await sb.from('reader_payments').update({ used: true, status: 'verified', updated_at: tickAt }).eq('trx_id', trxId)
  }

  // ---- Credit (only when auto_payment is ON). ----
  const autoPay = await getAutoPayment(sb)
  if (!autoPay) {
    // Verified but awaiting admin approval: mark verified, do not move
    // money, then send the tick (verified-marking is the success point
    // when auto_payment is OFF).
    const { error: markErr } = await sb.from('deposits').update({
      amount: creditAmount,
      verified: true,
      verified_method: 'auto',
      verified_at: now,
      updated_at: now,
    }).eq('id', depositId)
    if (markErr) return json({ ok: false, error: markErr.message }, 500)
    await sendApproveTick()
    return json({ ok: true, verified: true, credited: false, amount, message: 'awaiting_admin_approval' })
  }
  const { data: credit, error: creditErr } = await sb.rpc('credit_deposit', {
    p_deposit_id: depositId,
    p_amount: creditAmount,
  })
  if (creditErr) return json({ ok: false, error: creditErr.message }, 500)
  let credited = !!(credit as { ok?: boolean } | null)?.ok
  if (!credited) {
    // RPC declined (e.g. already credited by deposit-verify): only
    // send the tick if the deposit really is approved + verified;
    // otherwise used stays false so a retry can still credit.
    const { data: dep } = await sb.from('deposits').select('status, verified').eq('id', depositId).maybeSingle()
    if (dep && dep.status === 'approved' && dep.verified === true) {
      credited = true
    } else {
      return json({ ok: true, verified: true, credited: false, amount })
    }
  }
  // Taka credited: NOW the approve tick.
  await sendApproveTick()
  // Net credited amount only — silent charge % never shown to users.
  const netAmount = Number((credit as { amount?: number } | null)?.amount ?? amount)
  return json({ ok: true, verified: true, credited, amount: Number.isFinite(netAmount) && netAmount > 0 ? netAmount : amount })
})
