// ---------------------------------------------------------------------------
// LoginPage — Supabase Auth email/password. Admins go to /admin, users to
// /home (the redirect is handled by the page after sign-in, via useAuth).
// Includes a "Forgot password" flow (reset link by email).
// Professional 3D design: navy gradient hero with a gold 3D icon, a
// floating form card, icon inputs with show/hide password, trust row.
// ---------------------------------------------------------------------------
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, Lock, LogIn, Mail, ShieldCheck, Wallet, Zap } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Button, Icon3D, Notice, TextInput } from '../components/ui'

export function LoginPage() {
  const { user, isAdmin, loading, signIn, resetPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showReset, setShowReset] = useState(false)
  const [resetMsg, setResetMsg] = useState('')

  if (!loading && user) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />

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
    setError('')
    setResetMsg('')
    const res = await resetPassword(email.trim())
    if (res.error) setError(res.error)
    else setResetMsg('Password reset link sent — check your email inbox.')
  }

  return (
    <div className="app-shell">
      <main className="page-main">
        <div className="page auth-page">
          <div className="auth-hero">
            <div className="auth-brand">Earning Platform</div>
            <div className="auth-hero-ico">
              <img className="profile-avatar" src="/img/3d-shield-lock.png" alt="Shield with a gold padlock" />
            </div>
            <h1>Welcome back</h1>
            <p>Log in to continue earning Taka.</p>
          </div>

          <div className="auth-card">
            {error ? <Notice tone="error">{error}</Notice> : null}
            {resetMsg ? <Notice tone="ok">{resetMsg}</Notice> : null}
            <form onSubmit={onSubmit}>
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
                  autoComplete="email"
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
                  autoComplete="current-password"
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
            <button type="button" className="auth-forgot" onClick={() => setShowReset((v) => !v)}>
              <KeyRound size={14} /> Forgot password?
            </button>
            {showReset ? (
              <div className="auth-reset">
                <form onSubmit={onReset}>
                  <span className="auth-field-label">Reset link goes to this email</span>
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
                    />
                  </div>
                  <Button tone="navy" block type="submit">
                    Send reset link
                  </Button>
                </form>
              </div>
            ) : null}
            <div className="auth-divider">New here?</div>
            <p className="auth-switch">
              No account yet? <Link to="/register">Create a free account</Link>
            </p>
            <Link to="/" className="auth-back">
              ← Back to the website
            </Link>
          </div>

          <div className="auth-trust">
            <div className="auth-trust-item">
              <Icon3D icon={ShieldCheck} tone="gold" size="sm" />
              <span>100% Secure</span>
            </div>
            <div className="auth-trust-item">
              <Icon3D icon={Zap} tone="blue" size="sm" />
              <span>Instant verify</span>
            </div>
            <div className="auth-trust-item">
              <Icon3D icon={Wallet} tone="green" size="sm" />
              <span>Real Taka payout</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
