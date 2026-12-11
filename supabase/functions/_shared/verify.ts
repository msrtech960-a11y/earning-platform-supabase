// ---------------------------------------------------------------------------
// _shared/verify.ts — canonical shared helpers for the reader Edge Functions.
// The dashboard-deployed index.ts files inline these same helpers (see the
// "helpers" block at the top of each) so each file can be pasted into the
// Supabase dashboard Edge Functions editor as-is, with no _shared import
// to resolve. Keep the two copies in sync when changing this file.
// ---------------------------------------------------------------------------
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
export const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
export const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

export type ServiceClient = ReturnType<typeof serviceClient>

export function serviceClient() {
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function digitsOnly(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '')
}

/**
 * Field-name flexibility (reader-api-guide): the app may send a field as
 * snake_case (reader_key, trx_id) or camelCase (readerKey, trxId). Read
 * either — the guide promises both names work.
 */
export function str(body: Record<string, unknown>, ...names: string[]): string | null {
  for (const n of names) {
    const v = body[n]
    if (typeof v === 'string') return v
  }
  return null
}

/** Mask a sender to first-3 + last-4 (e.g. 016***7908). Already-masked input passes through. */
export function maskSender(sender: string | null | undefined): string {
  const d = digitsOnly(sender)
  if (!d) return ''
  if (d.length >= 7) return `${d.slice(0, 3)}***${d.slice(-4)}`
  return d
}

/**
 * Sender match (Firebase rule): a missing sender passes; when both sides
 * have at least 7 digits, the first 3 and last 4 must match.
 */
export function senderMatches(
  maskedSender: string | null | undefined,
  phone: string | null | undefined,
): boolean {
  const s = digitsOnly(maskedSender)
  const p = digitsOnly(phone)
  if (!s || !p) return true
  if (s.length < 7 || p.length < 7) return true
  return s.slice(0, 3) === p.slice(0, 3) && s.slice(-4) === p.slice(-4)
}

/** Validate a reader key by SHA-256 against gateway_config (and active=true). */
export async function validateReaderKey(
  sb: ServiceClient,
  readerKey: string | null | undefined,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!readerKey) return { ok: false, reason: 'missing_key' }
  const { data, error } = await sb
    .from('gateway_config')
    .select('key_hash, active')
    .eq('id', 'default')
    .maybeSingle()
  if (error || !data || !data.active || !data.key_hash) {
    return { ok: false, reason: 'gateway_inactive' }
  }
  const hash = await sha256Hex(readerKey)
  if (hash !== data.key_hash) return { ok: false, reason: 'invalid_key' }
  return { ok: true }
}

/** platform_settings.auto_payment (jsonb boolean). Defaults to false. */
export async function getAutoPayment(sb: ServiceClient): Promise<boolean> {
  const { data } = await sb
    .from('platform_settings')
    .select('value')
    .eq('key', 'auto_payment')
    .maybeSingle()
  const v = (data as { value?: unknown } | null)?.value
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') return v === 'true'
  return false
}

/** Atomic wallet credit via the credit_deposit RPC (idempotent, dep-{trxId}). */
export async function creditDeposit(
  sb: ServiceClient,
  depositId: string,
  amount: number,
): Promise<{ ok: boolean; already_credited?: boolean; amount?: number; reason?: string }> {
  const { data, error } = await sb.rpc('credit_deposit', {
    p_deposit_id: depositId,
    p_amount: amount,
  })
  if (error) return { ok: false, reason: 'rpc_error' }
  return data as { ok: boolean; already_credited?: boolean; amount?: number; reason?: string }
}

/** The authenticated user from the request's Authorization Bearer token. */
export async function getUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization')
  if (!auth || !auth.startsWith('Bearer ')) return null
  const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } })
  const { data, error } = await anon.auth.getUser(auth.slice(7))
  if (error || !data?.user) return null
  return data.user.id
}
