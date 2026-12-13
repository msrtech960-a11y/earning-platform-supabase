// ---------------------------------------------------------------------------
// Supabase client — the ONLY key the frontend may use is the ANON
// (publishable) key, read from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
// The service role key NEVER goes into frontend code, the APK, or git.
// Row Level Security on all 28 tables protects the data; the anon key
// alone cannot read or write anything the policies do not allow.
// ---------------------------------------------------------------------------
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !anonKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env and fill them in.',
  )
}

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

export const SUPABASE_URL = url

// ---------------------------------------------------------------------------
// Session freshness
//
// autoRefreshToken relies on timers. Mobile WebViews can suspend those
// timers while the app is in the background, leaving functions.invoke()
// with an expired access token even though the persisted refresh token is
// still valid. These helpers close that gap without touching any payment
// or verification rules: refresh only when the access token is expired or
// close to expiry, and retry a deposit-verify call once if it is rejected
// as unauthorized (the Edge Function returns 401 before doing any work).
// ---------------------------------------------------------------------------

const SESSION_REFRESH_WINDOW_MS = 2 * 60 * 1000
let sessionRefreshInFlight: Promise<boolean> | null = null

/** Refresh the persisted session once, sharing one in-flight refresh. */
export function refreshSessionOnce(): Promise<boolean> {
  if (sessionRefreshInFlight) return sessionRefreshInFlight
  const promise = (async () => {
    try {
      const { data, error } = await supabase.auth.refreshSession()
      return !error && !!data.session
    } catch {
      return false
    }
  })()
  sessionRefreshInFlight = promise
  void promise.finally(() => {
    if (sessionRefreshInFlight === promise) sessionRefreshInFlight = null
  })
  return promise
}

/**
 * Make sure the access token is usable before an authenticated call.
 * Returns false when there is no session or refreshing failed; callers may
 * still attempt their request and use the 401 retry below as a backstop.
 */
export async function ensureFreshSession(): Promise<boolean> {
  try {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession()
    if (error || !session) return false
    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0
    if (!expiresAtMs || expiresAtMs <= Date.now() + SESSION_REFRESH_WINDOW_MS) {
      return refreshSessionOnce()
    }
    return true
  } catch {
    return false
  }
}

interface FunctionErrorLike {
  name?: unknown
  message?: unknown
  context?: unknown
}

function functionErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 0
  const context = (error as FunctionErrorLike).context
  return context instanceof Response ? context.status : 0
}

async function isAuthFunctionError(error: unknown): Promise<boolean> {
  if (!error || typeof error !== 'object') return false
  const status = functionErrorStatus(error)
  if (status === 401) return true

  const { name, message, context } = error as FunctionErrorLike
  const label = `${typeof name === 'string' ? name : ''} ${typeof message === 'string' ? message : ''}`
  if (/unauthorized|jwt.*(expired|invalid)|invalid.*(jwt|token)|token.*expired|auth session/i.test(label)) {
    return true
  }

  // A 403 is only treated as an auth problem when the response body says
  // so; other 403s must not trigger a retry.
  if (status === 403 && context instanceof Response) {
    try {
      const text = await context.clone().text()
      return /unauthorized|jwt|token.*(expired|invalid)|invalid.*token|auth/i.test(text)
    } catch {
      return false
    }
  }
  return false
}

function isUnauthorizedPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false
  const error = (data as { error?: unknown }).error
  return typeof error === 'string' && /^(unauthorized|invalid_jwt|jwt_expired)$/i.test(error.trim())
}

/**
 * Invoke deposit-verify with a fresh session. If the call is rejected for
 * auth reasons, refresh the session and retry the exact same body once.
 * Verification, reader and money logic remain entirely server-side.
 */
export async function invokeDepositVerify<T>(body: Record<string, unknown>) {
  await ensureFreshSession()
  let result = await supabase.functions.invoke<T>('deposit-verify', { body })
  if ((result.error && (await isAuthFunctionError(result.error))) || isUnauthorizedPayload(result.data)) {
    if (await refreshSessionOnce()) {
      result = await supabase.functions.invoke<T>('deposit-verify', { body })
    }
  }
  return result
}

/** User-facing message that distinguishes offline from an expired session. */
export function depositVerifyErrorMessage(error: unknown): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'No internet connection. Please reconnect and try again.'
  }
  if (functionErrorStatus(error) === 401 || isUnauthorizedPayload(error)) {
    return 'Your session expired. Please log out and log in again.'
  }
  return 'Could not reach the verification service. Please try again.'
}
