// ---------------------------------------------------------------------------
// reader-ingest — the reader app sends a payment it caught (SMS /
// notification). POST /functions/v1/reader-ingest
// body { trx_id, amount, sender, method, sim_slot, source, raw_text, reader_key }
// The reader key is validated by SHA-256 against gateway_config (and
// gateway_config.active must be true); a wrong key returns 403.
// The sender is stored MASKED (first-3 + last-4); raw_text is stored
// as-is (admin-only, may contain the full SMS text). If the trx_id
// already exists, it is updated only while still unused — a used record
// is never overwritten. Returns { ok, trx_id }.
// Helpers are inlined (same as _shared/verify.ts) so this file can be
// pasted into the dashboard editor as-is.
// ---------------------------------------------------------------------------
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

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

  const trxId = (str(body, 'trx_id', 'trxId') ?? '').trim().toUpperCase()
  const amount = Number(body.amount)
  // 6-64: Binance TxID long (William 2026-12-14)
  if (!/^[A-Z0-9]{6,64}$/.test(trxId)) {
    return json({ ok: false, error: 'invalid_trx_id' }, 400)
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
    return json({ ok: false, error: 'invalid_amount' }, 400)
  }
  const simSlotRaw = body.sim_slot ?? body.simSlot
  const simSlot = simSlotRaw === 1 || simSlotRaw === 2 ? simSlotRaw : null

  const row = {
    trx_id: trxId,
    amount,
    sender: maskSender(str(body, 'sender')),
    method: str(body, 'method'),
    sim_slot: simSlot,
    source: str(body, 'source') ?? 'sms',
    auth_kind: 'key',
    used: false,
    raw_text: str(body, 'raw_text', 'rawText'),
    updated_at: new Date().toISOString(),
  }

  // Never overwrite a used record. The refresh below is also guarded:
  // it only applies while the row is still unused, so a concurrent
  // credit (which flips used=true) cannot be un-done by a re-sent
  // payment — the stale used=false rows behind the QR second-payment
  // bug (2026-12-11) came from exactly that.
  const { data: existing } = await sb
    .from('reader_payments')
    .select('trx_id, used')
    .eq('trx_id', trxId)
    .maybeSingle()
  if (existing) {
    if (existing.used) return json({ ok: true, trx_id: trxId, skipped: 'already_used' })
    const { error } = await sb.from('reader_payments').update(row).eq('trx_id', trxId).eq('used', false)
    if (error) return json({ ok: false, error: error.message }, 500)
    return json({ ok: true, trx_id: trxId, updated: true })
  }
  const { error } = await sb.from('reader_payments').insert(row)
  if (error) return json({ ok: false, error: error.message }, 500)
  return json({ ok: true, trx_id: trxId })
})
