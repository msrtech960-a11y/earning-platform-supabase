// ---------------------------------------------------------------------------
// reader-verify-site — the reader app's "Verify Site & Key" (Strict Verify).
// POST /functions/v1/reader-verify-site  body { reader_key, site_name? }
// The reader app sends the Supabase anon key as the apikey + Authorization
// Bearer headers (Supabase JWT check) and the reader key in the body.
// This implements the reader-api-guide's Rule 3 "Strict Verify (URL + Key
// Check)" for Supabase: it proves the URL + API key reach the project, the
// reader key is the site's key, and the three tables the app needs exist
// and are readable (reader_requests, reader_payments, reader_settings).
//
// SECURITY — the guide stores the PLAINTEXT reader key in reader_settings
// with an open select policy (using true). We do NOT copy that: our
// reader_settings.reader_key holds the SHA-256 HASH of the key (never
// plaintext), there is no anon/public policy on the table, and this
// function checks the hash server-side. The key is never logged or
// returned. Our payments table is reader_payments (not the guide's
// "payments") — the tables object reports our real table names.
//
// Returns on success:
//   { ok: true, key_valid: true, site_name: "Earning Platform",
//     active: true,
//     tables: { reader_requests: true, reader_payments: true,
//               reader_settings: true } }
// Wrong key        -> 403 { ok: false, error: "invalid_key" }
// Gateway inactive -> 403 { ok: false, error: "gateway_inactive" }
// No reader_settings row (or inactive) -> 403
//   { ok: false, error: "reader_settings_missing" }
// A table that cannot be read is reported as false in the tables object;
// it never turns the whole call into a 500.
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

  // 1. The key must match the active gateway config (SHA-256, server-side).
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

  // 2. The key hash must be registered (and active) in reader_settings.
  const { data: setting, error: setErr } = await sb
    .from('reader_settings')
    .select('reader_key, site_name, active')
    .eq('reader_key', keyHash)
    .maybeSingle()
  if (setErr || !setting || setting.active !== true) {
    return json({ ok: false, error: 'reader_settings_missing' }, 403)
  }

  // 3. The three tables the app needs must exist and be readable.
  // A table that cannot be read is reported as false, never a 500.
  // (Each check selects the table's own PK column.)
  async function tableOk(table: string, column: string): Promise<boolean> {
    const { error } = await sb.from(table).select(column).limit(1)
    return !error
  }
  const [requestsOk, paymentsOk, settingsOk] = await Promise.all([
    tableOk('reader_requests', 'id'),
    tableOk('reader_payments', 'trx_id'),
    tableOk('reader_settings', 'reader_key'),
  ])

  return json({
    ok: true,
    key_valid: true,
    site_name: (setting.site_name as string | null) ?? 'Earning Platform',
    active: true,
    tables: {
      reader_requests: requestsOk,
      reader_payments: paymentsOk,
      reader_settings: settingsOk,
    },
  })
})
