// ---------------------------------------------------------------------------
// LoginPage — Supabase Auth email/password. Admins go to /admin, users to
// /home (the redirect is handled by the page after sign-in, via useAuth).
// Includes a "Forgot password" flow (reset link by email).
// Professional 3D design: navy gradient hero with a gold 3D icon, a
// floating form card, icon inputs with show/hide password, trust row.
// ---------------------------------------------------------------------------
import { isNativeApp } from '../services/admob.service'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, Lock, LogIn, Mail, ShieldCheck, Wallet, Zap, Clapperboard, Megaphone } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Button, Icon3D, Notice, TextInput } from '../components/ui'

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
  const [resetMsg, setResetMsg] = useState('')
  const [newPassword, setNewPasswordValue] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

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
    setError('')
    setResetMsg('')
    const res = await resetPassword(email.trim())
    if (res.error) setError(res.error)
    else setResetMsg('Password reset link sent — check your email inbox.')
  }

  // Arrived from a password-reset email link: set the new password first.
  if (recoveryMode) {
    return (
      <div className="app-shell">
        <main className="page-main">
          <div className="page auth-page">
            <div className="auth-hero">
              <img className="auth-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-logo.png" alt="TazUp" />
              <div className="auth-hero-ico">
                <img className="profile-avatar" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-shield-lock.png" alt="Shield with a gold padlock" />
              </div>
              <h1>Set a new password</h1>
              <p>Choose a new password for your account.</p>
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
            <img className="auth-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-logo.png" alt="TazUp" />
            <div className="auth-hero-ico">
              <img className="profile-avatar" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-shield-lock.png" alt="Shield with a gold padlock" />
            </div>
            <h1>Welcome back</h1>
            <p>Log in to continue earning Taka.</p>
            <ul className="auth-perks">
              <li className="auth-feature"><Icon3D icon={Clapperboard} tone="violet" size="sm" /> Watch videos &amp; complete tasks to earn</li>
              <li className="auth-feature"><Icon3D icon={Megaphone} tone="amber" size="sm" /> Publish campaigns and grow your links</li>
              <li className="auth-feature"><Icon3D icon={Wallet} tone="green" size="sm" /> Fast Taka withdrawal, anytime</li>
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
            <button type="button" className="auth-forgot" onClick={() => setShowReset((v) => !v)}>
              <KeyRound size={14} /> Forgot password?
            </button>
            {showReset ? (
              <div className="auth-reset">
                <form onSubmit={onReset} autoComplete={nativeApp ? 'off' : undefined}>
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
                      autoComplete={credentialAutoComplete}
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
            {!nativeApp ? (
              <Link to="/" className="auth-back">
                ← Back to the website
              </Link>
            ) : null}
          </div>

          <div className="auth-trust">
            <div className="auth-trust-item">
              <Icon3D icon={ShieldCheck} tone="gold" size="sm" />
              <strong>100% Secure</strong>
              <span>Your account and balance stay protected with encrypted sign-in.</span>
            </div>
            <div className="auth-trust-item">
              <Icon3D icon={Zap} tone="blue" size="sm" />
              <strong>Instant verify</strong>
              <span>Deposits verify automatically in seconds — no waiting, no manual steps.</span>
            </div>
            <div className="auth-trust-item">
              <Icon3D icon={Wallet} tone="green" size="sm" />
              <strong>Real Taka payout</strong>
              <span>Earn from tasks &amp; videos and withdraw real Taka to bKash or Nagad.</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
