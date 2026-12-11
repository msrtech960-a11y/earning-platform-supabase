// ---------------------------------------------------------------------------
// reader-presence — the reader app reports it is online (heartbeat).
// POST /functions/v1/reader-presence
// body { reader_key, device_id, app_version, project_name }
// The reader key is validated by SHA-256 against gateway_config (and
// gateway_config.active must be true); a wrong key returns 403.
// Upserts gateway_devices (device_id, last_seen_at = now, active = true,
// app_version). The admin Gateway page reads last_seen_at and shows the
// reader as Online when it is within ~5 minutes. Returns { ok }.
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
// snake_case (reader_key, device_id) or camelCase (readerKey, deviceId).
// Read either — the guide promises both names work.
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
  const deviceId = (str(body, 'device_id', 'deviceId') ?? '').trim()

  const sb = serviceClient()
  if (!readerKey) return json({ ok: false, error: 'missing_key' }, 403)
  if (!deviceId) return json({ ok: false, error: 'missing_device_id' }, 400)
  const { data: cfg, error: cfgErr } = await sb
    .from('gateway_config')
    .select('key_hash, active')
    .eq('id', 'default')
    .maybeSingle()
  if (cfgErr || !cfg || !cfg.active || !cfg.key_hash) {
    return json({ ok: false, error: 'gateway_inactive' }, 403)
  }
  const keyHash = await sha256Hex(readerKey)
  if (keyHash !== cfg.key_hash) {
    return json({ ok: false, error: 'invalid_key' }, 403)
  }

  const now = new Date().toISOString()
  const { data: existing } = await sb
    .from('gateway_devices')
    .select('device_id')
    .eq('device_id', deviceId)
    .maybeSingle()
  if (existing) {
    const { error } = await sb
      .from('gateway_devices')
      .update({
        gateway_key_hash: keyHash,
        active: true,
        app_version: str(body, 'app_version', 'appVersion'),
        last_seen_at: now,
        updated_at: now,
      })
      .eq('device_id', deviceId)
    if (error) return json({ ok: false, error: error.message }, 500)
  } else {
    const { error } = await sb.from('gateway_devices').insert({
      device_id: deviceId,
      gateway_key_hash: keyHash,
      active: true,
      app_version: str(body, 'app_version', 'appVersion'),
      activated_at: now,
      last_seen_at: now,
    })
    if (error) return json({ ok: false, error: error.message }, 500)
  }
  return json({ ok: true })
})
