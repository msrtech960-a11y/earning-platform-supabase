// ---------------------------------------------------------------------------
// reader-poll — the reader app asks for pending verification requests.
// POST /functions/v1/reader-poll  body { reader_key }
// Returns { requests: [{id, trx_id, phone, last4, amount, sender, method,
//   sim_slot, reader_key, status, created_at}] }.
// The reader key is validated by SHA-256 against gateway_config (and
// gateway_config.active must be true); a wrong key returns 403.
// Requests with reader_key NULL (single-site setup) are returned to any
// valid reader; a request with a reader_key is returned only to the reader
// holding that key. Helpers are inlined (same as _shared/verify.ts) so
// this file can be pasted into the dashboard editor as-is.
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
// snake_case (reader_key) or camelCase (readerKey). Read either — the
// guide promises both names work.
function str(body: Record<string, unknown>, ...names: string[]): string | null {
  for (const n of names) {
    const v = body[n]
    if (typeof v === 'string') return v
  }
  return null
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

  const { data, error } = await sb
    .from('reader_requests')
    .select('id, trx_id, phone, last4, amount, sender, method, sim_slot, reader_key, status, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(20)
  if (error) return json({ ok: false, error: error.message }, 500)

  const requests = (data ?? [])
    .filter((r: { reader_key?: string | null }) => !r.reader_key || r.reader_key === readerKey)
    .map((r) => ({
      ...r,
      // Requests created by deposit-verify carry no reader_key (the website
      // never knows the plaintext key). Stamp the proven reader's key on
      // the RESPONSE so the app sees its own key and accepts the request
      // instead of answering 'invalid_key'. The DB row is NOT changed —
      // the plaintext key is never stored.
      reader_key: r.reader_key ?? readerKey,
    }))
  return json({ requests })
})
