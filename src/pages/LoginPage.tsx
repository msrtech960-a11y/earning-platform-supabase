// ---------------------------------------------------------------------------
// LoginPage — Supabase Auth email/password. Admins go to /admin, users to
// /home (the redirect is handled by the page after sign-in, via useAuth).
// Includes a "Forgot password" flow (reset link by email).
// Professional 3D design: navy gradient hero with a gold 3D icon, a
// floating form card, icon inputs with show/hide password, trust row.
// ---------------------------------------------------------------------------
import { isNativeApp } from '../services/admob.service'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, Lock, LogIn, Mail, Send, UserPlus, Wallet, Clapperboard, Megaphone, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Button, Icon3D, Notice, TextInput } from '../components/ui'
import { supabase } from '../lib/supabase'
import { fetchSettings, settingBool } from '../lib/data'

export function LoginPage() {
  const nativeApp = isNativeApp()
  const credentialAutoComplete = nativeApp ? 'off' : undefined
  const { user, isAdmin, loading, signIn, resetPassword, recoveryMode, setNewPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showReset, setShowReset] = useState(false)
  const [forgotEnabled, setForgotEnabled] = useState<boolean | null>(null)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState('')
  const [resetMsg, setResetMsg] = useState('')
  const [newPassword, setNewPasswordValue] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  // Admin Forgot password ON/OFF (platform_settings) — live, no refresh.
  useEffect(() => {
    let alive = true
    const load = async () => {
      const settings = await fetchSettings()
      const ac = settings['app_control'] as Record<string, unknown> | undefined
      if (alive) setForgotEnabled(typeof ac?.forgotPasswordEnabled === 'boolean' ? ac.forgotPasswordEnabled : settingBool(settings, 'forgot_password_enabled', true))
    }
    void load()
    const channel = supabase
      .channel('forgot-password-setting')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings', filter: 'key=in.(app_control,forgot_password_enabled)' }, () => void load())
      .subscribe()
    const timer = window.setInterval(() => void load(), 5000)
    return () => { alive = false; window.clearInterval(timer); void supabase.removeChannel(channel) }
  }, [])
  useEffect(() => { if (forgotEnabled === false) setShowReset(false) }, [forgotEnabled])

  if (!loading && user && !recoveryMode) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />

  const onSetNewPassword = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('The two passwords do not match.')
      return
    }
    setBusy(true)
    const res = await setNewPassword(newPassword)
    setBusy(false)
    if (res.error) setError(res.error)
    // On success recoveryMode clears and the redirect above takes over.
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    const res = await signIn(email.trim(), password)
    setBusy(false)
    if (res.error) setError(res.error)
  }

  const onReset = async (e: FormEvent) => {
    e.preventDefault()
    if (!forgotEnabled) return
    setResetError('')
    setResetMsg('')
    setResetBusy(true)
    const res = await resetPassword(email.trim())
    setResetBusy(false)
    if (res.error) setResetError(res.error)
    else setResetMsg('Password reset link sent — check your email inbox.')
  }

  // Arrived from a password-reset email link: set the new password first.
  if (recoveryMode) {
    return (
      <div className="app-shell">
        <main className="page-main">
          <div className="page auth-page">
            <div className="auth-hero">
              <img className="auth-character" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/auth-login-character.webp" alt="3D character waving hello and holding dollar notes and gold coins" />
              <h1>Set a new password</h1>
            </div>
            <div className="auth-card">
              {error ? <Notice tone="error">{error}</Notice> : null}
              <form onSubmit={onSetNewPassword} autoComplete={nativeApp ? 'off' : undefined}>
                <span className="auth-field-label">New password</span>
                <div className="auth-field has-eye">
                  <span className="auth-field-ico" aria-hidden="true">
                    <Lock size={18} />
                  </span>
                  <TextInput
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPasswordValue(e.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete={credentialAutoComplete ?? 'new-password'}
                  />
                  <button
                    type="button"
                    className="auth-eye"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <span className="auth-field-label">Confirm new password</span>
                <div className="auth-field">
                  <span className="auth-field-ico" aria-hidden="true">
                    <Lock size={18} />
                  </span>
                  <TextInput
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Type it again"
                    autoComplete={credentialAutoComplete ?? 'new-password'}
                  />
                </div>
                <Button tone="gold" block disabled={busy} type="submit" className="auth-btn">
                  <KeyRound size={18} /> {busy ? 'Saving…' : 'Save new password'}
                </Button>
              </form>
            </div>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <main className="page-main">
        <div className="page auth-page">
          <div className="auth-hero">
            <img className="auth-character" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/auth-login-character.webp" alt="3D character waving hello and holding dollar notes and gold coins" />
            <h1>Welcome back</h1>
            <ul className="auth-perks auth-perks-hero">
              <li className="auth-feature"><Icon3D icon={Clapperboard} tone="violet" size="sm" /> Videos &amp; Tasks</li>
              <li className="auth-feature"><Icon3D icon={Megaphone} tone="amber" size="sm" /> Campaigns</li>
              <li className="auth-feature"><Icon3D icon={Wallet} tone="green" size="sm" /> Taka Payout</li>
            </ul>
          </div>

          <div className="auth-card">
            {error ? <Notice tone="error">{error}</Notice> : null}
            {resetMsg ? <Notice tone="ok">{resetMsg}</Notice> : null}
            <form onSubmit={onSubmit} autoComplete={nativeApp ? 'off' : undefined}>
              <span className="auth-field-label">Email</span>
              <div className="auth-field">
                <span className="auth-field-ico" aria-hidden="true">
                  <Mail size={18} />
                </span>
                <TextInput
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete={credentialAutoComplete ?? 'email'}
                />
              </div>
              <span className="auth-field-label">Password</span>
              <div className="auth-field has-eye">
                <span className="auth-field-ico" aria-hidden="true">
                  <Lock size={18} />
                </span>
                <TextInput
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Your password"
                  autoComplete={credentialAutoComplete ?? 'current-password'}
                />
                <button
                  type="button"
                  className="auth-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <Button tone="gold" block disabled={busy} type="submit" className="auth-btn">
                <LogIn size={18} /> {busy ? 'Logging in…' : 'Log in'}
              </Button>
            </form>
            {forgotEnabled ? (
              <button type="button" className="auth-forgot" onClick={() => { setResetError(''); setResetMsg(''); setShowReset(true) }}>
                <KeyRound size={14} /> Forgot password?
              </button>
            ) : null}
            <Link to="/register" className="auth-switch-link"><UserPlus size={17} /> Create a free account</Link>
          </div>
            <ul className="auth-perks auth-perks-mobile">
              <li className="auth-feature"><Icon3D icon={Clapperboard} tone="violet" size="sm" /> Videos &amp; Tasks</li>
              <li className="auth-feature"><Icon3D icon={Megaphone} tone="amber" size="sm" /> Campaigns</li>
              <li className="auth-feature"><Icon3D icon={Wallet} tone="green" size="sm" /> Taka Payout</li>
            </ul>
          {showReset && forgotEnabled ? (
            <div className="forgot-overlay" role="dialog" aria-modal="true" aria-label="Forgot password" onClick={() => setShowReset(false)}>
              <div className="forgot-popup" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="forgot-close" aria-label="Close" onClick={() => setShowReset(false)}><X size={18} /></button>
                <img className="forgot-character" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/auth-forgot-character.webp" alt="3D character who forgot his password, with a golden padlock and question mark" />
                <h2>Forgot password?</h2>
                <p>Enter your Gmail — we will send a password reset link.</p>
                {resetError ? <Notice tone="error">{resetError}</Notice> : null}
                {resetMsg ? <Notice tone="ok">{resetMsg}</Notice> : null}
                <form onSubmit={onReset} autoComplete={nativeApp ? 'off' : undefined}>
                  <span className="auth-field-label">Your Gmail</span>
                  <div className="auth-field">
                    <span className="auth-field-ico" aria-hidden="true"><Mail size={18} /></span>
                    <TextInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete={credentialAutoComplete ?? 'email'} />
                  </div>
                  <Button tone="gold" block disabled={resetBusy} type="submit" className="auth-btn">
                    <Send size={17} /> {resetBusy ? 'Sending…' : 'Send reset link'}
                  </Button>
                </form>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}
