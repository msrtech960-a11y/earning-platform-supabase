// ---------------------------------------------------------------------------
// RegisterPage — Supabase Auth sign-up. Creates the Auth user; the app
// ensures a `profiles` row (role 'user') on first sign-in. If email
// confirmation is enabled in Supabase Auth, the user must confirm by
// email before signing in — the page says so plainly.
// Professional 3D design: navy gradient hero with a gold 3D icon, a
// floating form card, icon inputs with show/hide password, trust row.
// ---------------------------------------------------------------------------
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Gift, Lock, Mail, ShieldCheck, User, UserPlus, Wallet, Zap, Clapperboard } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { isNativeApp } from '../services/admob.service'
import { supabase } from '../lib/supabase'
import { Button, Icon3D, Notice, TextInput } from '../components/ui'

export function RegisterPage() {
  const nativeApp = isNativeApp()
  const credentialAutoComplete = nativeApp ? 'off' : undefined
  const { user, isAdmin, loading, signUp } = useAuth()
  const [searchParams] = useSearchParams()
  const refCode = (searchParams.get('ref') ?? '').trim().toUpperCase()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [referralCode, setReferralCode] = useState(refCode)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  if (!loading && user) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setDone('')
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setBusy(true)
    const res = await signUp(email.trim(), password, name.trim())
    setBusy(false)
    if (res.error) {
      setError(res.error)
      return
    }
    // Referral code (typed, or auto-filled from a ?ref=CODE link):
    // attach this new account to the referrer. An unknown code is
    // reported clearly; the account itself is still created.
    let referralNote = ''
    const code = referralCode.trim().toUpperCase()
    if (code) {
      const { data } = await supabase.rpc('apply_referral', { p_code: code })
      const r = data as { ok?: boolean; reason?: string } | null
      if (r && !r.ok && r.reason === 'code_not_found') {
        referralNote = 'Note: that referral code was not found, so no referrer was linked.'
      }
    }
    if (res.needsConfirmation) {
      setDone(
        'Account created! Check your email and click the confirmation link, then log in.' + referralNote,
      )
    } else {
      setDone('Account created! You are now logged in.' + referralNote)
    }
  }

  return (
    <div className="app-shell">
      <main className="page-main">
        <div className="page auth-page">
          <div className="auth-hero">
            <img className="auth-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-logo.png" alt="TazUp" />
            <div className="auth-hero-ico">
              <img className="profile-avatar" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-avatar.png" alt="Your new profile avatar" />
            </div>
            <h1>Create your account</h1>
            <p>Start earning Taka in under a minute.</p>
            <ul className="auth-perks">
              <li className="auth-feature"><Icon3D icon={Gift} tone="rose" size="sm" /> Free to join — start earning today</li>
              <li className="auth-feature"><Icon3D icon={Clapperboard} tone="violet" size="sm" /> Videos, tasks &amp; publisher campaigns</li>
              <li className="auth-feature"><Icon3D icon={Wallet} tone="green" size="sm" /> Real Taka payout to bKash / Nagad</li>
            </ul>
          </div>

          <div className="auth-card">
            {error ? <Notice tone="error">{error}</Notice> : null}
            {done ? <Notice tone="ok">{done}</Notice> : null}
            <form onSubmit={onSubmit} autoComplete={nativeApp ? 'off' : undefined}>
              <span className="auth-field-label">Your name <span className="muted">({name.length}/10)</span></span>
              <div className="auth-field">
                <span className="auth-field-ico" aria-hidden="true">
                  <User size={18} />
                </span>
                <TextInput
                  type="text"
                  required
                  maxLength={10}
                  value={name}
                  onChange={(e) => setName(e.target.value.slice(0, 10))}
                  placeholder="Your name (max 10 characters)"
                  autoComplete={credentialAutoComplete ?? 'name'}
                />
              </div>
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
                  placeholder="Choose a password"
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
              <span className="auth-field-label">Referral code (optional)</span>
              <div className="auth-field">
                <span className="auth-field-ico" aria-hidden="true">
                  <Gift size={18} />
                </span>
                <TextInput
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                  placeholder="Referral code (if you have one)"
                  autoComplete="off"
                />
              </div>
              <Button tone="gold" block disabled={busy} type="submit" className="auth-btn">
                <UserPlus size={18} /> {busy ? 'Creating…' : 'Create account'}
              </Button>
            </form>
            <p className="auth-switch">
              Already have an account? <Link to="/login">Log in</Link>
            </p>
            <p className="auth-terms muted">
              By registering you agree to the <Link to="/terms">Terms</Link> and{' '}
              <Link to="/privacy">Privacy Policy</Link>.
            </p>
            <Link to="/" className="auth-back">
              ← Back to the website
            </Link>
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
