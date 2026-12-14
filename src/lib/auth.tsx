// ---------------------------------------------------------------------------
// Auth — Supabase Auth (email/password) + profile loading.
// - Sign up: creates the Supabase Auth user, then the app ensures a
//   `profiles` row (role 'user') on first sign-in. A `wallets` row is NOT
//   created by the client: there is deliberately no client INSERT policy
//   on wallets. It is created by the database trigger in
//   supabase/migrations/0002_auth_trigger.sql (apply it in the dashboard
//   SQL Editor) or by a signup Edge Function. Until then the app treats a
//   missing wallet as balance 0 — it never invents a balance.
// - Admin: profile.role in admin/super_admin OR a user_roles row.
//   Admins are bounced from user routes (see App.tsx guards).
// ---------------------------------------------------------------------------
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { ensureFreshSession, supabase } from './supabase'
import { emitLiveSync, subscribeLiveSync } from './liveSync'
import type { AccountMode, Profile } from './types'

export interface AuthState {
  user: User | null
  profile: Profile | null
  isAdmin: boolean
  loading: boolean
  signUp: (email: string, password: string, name: string) => Promise<{ error: string | null; needsConfirmation: boolean }>
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  resetPassword: (email: string) => Promise<{ error: string | null }>
  /** True after the user arrives from a password-reset email link. */
  recoveryMode: boolean
  setNewPassword: (password: string) => Promise<{ error: string | null }>
  refreshProfile: () => Promise<void>
  /** Worker (earn/withdraw) or Publisher (deposit/boost). Default worker. */
  mode: AccountMode
  /** Switch mode instantly; persists to profiles + auth metadata. */
  setMode: (mode: AccountMode) => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

async function loadProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()
  if (error || !data) return null
  return data as Profile
}

async function loadIsAdmin(userId: string, profile: Profile | null): Promise<boolean> {
  if (profile && (profile.role === 'admin' || profile.role === 'super_admin')) return true
  const { data } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .in('role', ['admin', 'super_admin'])
    .maybeSingle()
  return !!data
}

/** Create the profiles row for a newly signed-in user if it does not exist. */
async function ensureProfile(user: User, fallbackName: string): Promise<Profile | null> {
  const existing = await loadProfile(user.id)
  if (existing) return existing
  // Display name is max 10 characters including spaces (William,
  // 2026-12-14) — enforced here too so metadata/email fallbacks can
  // never create a longer profile name.
  const name = (
    fallbackName ||
    (user.user_metadata?.name as string | undefined) ||
    user.email?.split('@')[0] ||
    'User'
  ).slice(0, 10)
  const { data, error } = await supabase
    .from('profiles')
    .insert({ id: user.id, email: user.email ?? '', name, role: 'user' })
    .select()
    .single()
  if (error || !data) return null
  return data as Profile
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [recoveryMode, setRecoveryMode] = useState(false)
  // Instant mode switch: local override wins until profile reloads.
  const [modeOverride, setModeOverride] = useState<{ userId: string; mode: AccountMode } | null>(null)

  const profileMode = profile?.account_mode
  const metaMode = user?.user_metadata?.account_mode as string | undefined
  const mode: AccountMode =
    modeOverride && user && modeOverride.userId === user.id
      ? modeOverride.mode
      : profileMode === 'publisher' || profileMode === 'worker'
        ? profileMode
        : metaMode === 'publisher'
          ? 'publisher'
          : 'worker'

  const setMode = async (next: AccountMode) => {
    if (!user) return
    setModeOverride({ userId: user.id, mode: next })
    setProfile((p) => (p ? { ...p, account_mode: next } : p))
    // Persist both places; ignore errors (column may not exist yet —
    // the auth metadata mirror still carries the choice).
    await supabase.from('profiles').update({ account_mode: next }).eq('id', user.id)
    await supabase.auth.updateUser({ data: { account_mode: next } })
  }

  // Live sync: another device switching mode / completing work updates
  // this device instantly (Realtime) with a 15s poll fallback.
  useEffect(() => {
    if (!user) return
    const unsub = subscribeLiveSync(user.id, (row) => {
      setProfile((p) => (p ? ({ ...p, ...row } as Profile) : p))
      setModeOverride(null)
    })
    const timer = window.setInterval(() => {
      void (async () => {
        const p = await loadProfile(user.id)
        if (p) {
          setProfile(p)
          setModeOverride(null)
        }
        emitLiveSync()
      })()
    }, 15000)
    return () => {
      unsub()
      window.clearInterval(timer)
    }
  }, [user?.id])

  // Mobile WebViews can suspend Supabase's auto-refresh timer while the
  // app is backgrounded. On resume/focus/reconnect, refresh the persisted
  // session if its access token expired or is about to expire, so users
  // do not have to log out and back in to recover.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void ensureFreshSession()
    }
    const onVisibilityChange = () => refreshIfVisible()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refreshIfVisible)
    window.addEventListener('pageshow', refreshIfVisible)
    window.addEventListener('online', refreshIfVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refreshIfVisible)
      window.removeEventListener('pageshow', refreshIfVisible)
      window.removeEventListener('online', refreshIfVisible)
    }
  }, [])

  const refreshProfile = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const u = session?.user ?? null
    setUser(u)
    if (!u) {
      setProfile(null)
      setIsAdmin(false)
      return
    }
    const p = (await ensureProfile(u, '')) ?? (await loadProfile(u.id))
    setProfile(p)
    setIsAdmin(await loadIsAdmin(u.id, p))
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      // Password-reset email links land here with tokens in the URL hash.
      // With HashRouter the hash looks like "#/login#access_token=...&type=recovery",
      // which supabase-js cannot parse on its own — extract the tokens,
      // start the recovery session, and clean the URL back to "#/login".
      const hash = window.location.hash
      const tokenStart = hash.indexOf('access_token=')
      if (tokenStart !== -1) {
        const params = new URLSearchParams(hash.slice(tokenStart))
        const accessToken = params.get('access_token')
        const refreshToken = params.get('refresh_token')
        if (params.get('type') === 'recovery' && accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          })
          if (!error && alive) setRecoveryMode(true)
          window.history.replaceState(null, '', `${window.location.pathname}#/login`)
        }
      }
      await ensureFreshSession()
      await refreshProfile()
      if (alive) setLoading(false)
    })()
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true)
      void (async () => {
        const u = session?.user ?? null
        setUser(u)
        if (!u) {
          setProfile(null)
          setIsAdmin(false)
          return
        }
        const p = (await ensureProfile(u, '')) ?? (await loadProfile(u.id))
        setProfile(p)
        setIsAdmin(await loadIsAdmin(u.id, p))
      })()
    })
    return () => {
      alive = false
      subscription.unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const signUp = async (email: string, password: string, rawName: string) => {
    const name = rawName.slice(0, 10)
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name } },
    })
    if (error) return { error: error.message, needsConfirmation: false }
    // If email confirmation is on, there is no session yet — the profile
    // is created on first sign-in (ensureProfile). If a session already
    // exists, create it now.
    const u = data.user
    const needsConfirmation = !data.session
    if (u && data.session) {
      await ensureProfile(u, name)
      await refreshProfile()
    }
    return { error: null, needsConfirmation }
  }

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { error: error.message }
    await refreshProfile()
    return { error: null }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setUser(null)
    setProfile(null)
    setIsAdmin(false)
    setRecoveryMode(false)
    setModeOverride(null)
  }

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}${window.location.pathname}#/login`,
    })
    if (error) return { error: error.message }
    return { error: null }
  }

  /** Set a new password from the recovery session (reset email link). */
  const setNewPassword = async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return { error: error.message }
    setRecoveryMode(false)
    await refreshProfile()
    return { error: null }
  }

  return (
    <AuthContext.Provider
      value={{ user, profile, isAdmin, loading, signUp, signIn, signOut, resetPassword, recoveryMode, setNewPassword, refreshProfile, mode, setMode }}
    >
      {children}
    </AuthContext.Provider>
  )
}
