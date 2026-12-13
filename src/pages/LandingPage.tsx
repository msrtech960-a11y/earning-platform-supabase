// ---------------------------------------------------------------------------
// LandingPage — public website index (route "/").
// Web visitors only: desktop gets a wide professional layout, mobile a
// stacked layout (CSS breakpoints in index.css, .lp-* classes).
// Native app: never sees this — logged-out goes straight to /login,
// logged-in to /home or /admin. Payment logic is not touched here.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  Banknote,
  BadgeCheck,
  Clapperboard,
  ListChecks,
  Megaphone,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { PublicWithdrawal } from '../lib/types'
import { formatDate, formatTaka, VerifiedBadge } from '../components/ui'
import { isNativeApp } from '../services/admob.service'
import { AppDownloadPopup, useApkUrl } from '../components/AppDownloadPrompt'

const IMG = 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images'

const FEATURES = [
  { icon: ListChecks, title: 'Tasks that pay', body: 'Follow, like, comment, visit — small online jobs with a clear reward for every approved submission.' },
  { icon: Clapperboard, title: 'Video campaigns', body: 'Watch videos and complete view, like, comment and share actions in one simple task.' },
  { icon: Megaphone, title: 'Boost your links', body: 'Publishers promote their own videos and links to real users, with proof for every completion.' },
  { icon: Wallet, title: 'Two clear balances', body: 'Worker earnings and publisher deposit balance stay separate — always clear, never mixed.' },
  { icon: BadgeCheck, title: 'Verified profiles', body: 'Get the lifetime verified badge next to your name and build trust with everyone.' },
  { icon: Users, title: 'Referral bonus', body: 'Invite friends and earn a platform bonus on their verified deposits — paid by TazUp, not by them.' },
]

const STEPS = [
  { num: '1', img: `${IMG}/3d-avatar.png`, alt: 'New member avatar', title: 'Create a free account', body: 'Register with your email in under a minute. No fee and no deposit needed to start earning.' },
  { num: '2', img: `${IMG}/3d-play.png`, alt: 'Play button with gold coins', title: 'Complete tasks & videos', body: 'Do tasks, watch videos and boost links. Every approved job adds real Taka to your wallet.' },
  { num: '3', img: `${IMG}/3d-trophy.png`, alt: 'Gold trophy', title: 'Withdraw your Taka', body: 'Withdraw anytime to your bKash or Nagad number — and see real paid withdrawals below.' },
]

export function LandingPage() {
  const { user, isAdmin, loading } = useAuth()
  const [proofs, setProofs] = useState<PublicWithdrawal[]>([])
  const [proofsError, setProofsError] = useState(false)
  const apkUrl = useApkUrl()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('public_withdrawals')
        .select('*')
        .order('paid_at', { ascending: false })
        .limit(10)
      if (cancelled) return
      if (error) { setProofsError(true); return }
      setProofs((data ?? []) as PublicWithdrawal[])
    })()
    return () => { cancelled = true }
  }, [])

  if (loading) return null
  if (user) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />
  if (isNativeApp()) return <Navigate to="/login" replace />

  const totalPaid = proofs.reduce((sum, p) => sum + Number(p.amount || 0), 0)

  return (
    <div className="lp">
      <div className="lp-app-strip">
        <img src={`${IMG}/tazup-icon.png`} alt="" />
        <span><strong>TazUp Android app</strong><small>Earn faster on your phone — free download</small></span>
        <a className="lp-app-strip-btn" href={apkUrl}><ArrowDownToLine size={16} /> Download App</a>
      </div>
      <header className="lp-nav">
        <span className="brand-name brand-with-logo">
          <img className="brand-logo" src={`${IMG}/tazup-icon.png`} alt="TazUp logo" />
          TazUp
        </span>
        <nav className="lp-nav-links">
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <a href="#payments">Payments</a>
          <Link to="/about">About</Link>
        </nav>
        <span className="lp-nav-actions">
          <a className="lp-btn lp-btn-glass lp-nav-download" href={apkUrl}><ArrowDownToLine size={16} /> Download App</a>
          <Link className="lp-btn lp-btn-ghost" to="/login">Log in</Link>
          <Link className="lp-btn lp-btn-gold" to="/register">Create free account</Link>
        </span>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-copy">
          <span className="lp-eyebrow"><ShieldCheck size={15} /> Real Taka · bKash &amp; Nagad payouts</span>
          <h1>Earn real Taka online,<span className="lp-hero-accent"> one task at a time.</span></h1>
          <p>Complete tasks, watch videos and boost links on TazUp — then withdraw your earnings straight to your bKash or Nagad number. Free to join, clear rewards, proof of every payout.</p>
          <div className="lp-hero-cta">
            <Link className="lp-btn lp-btn-gold lp-btn-lg" to="/register">Start earning free</Link>
            <a className="lp-btn lp-btn-glass lp-btn-lg" href={apkUrl}><ArrowDownToLine size={18} /> Download Android App</a>
            <a className="lp-btn lp-btn-glass lp-btn-lg" href="#how">See how it works</a>
          </div>
          <div className="lp-stats">
            <span><strong>{proofs.length > 0 ? formatTaka(totalPaid) : 'Real'}</strong><small>{proofs.length > 0 ? 'paid in recent withdrawals' : 'Taka payouts'}</small></span>
            <span><strong>0 Tk</strong><small>joining fee</small></span>
            <span><strong>24/7</strong><small>earn anytime</small></span>
          </div>
        </div>
        <div className="lp-hero-visual" aria-hidden="true">
          <div className="lp-phone">
            <div className="lp-phone-notch" />
            <div className="lp-phone-head">
              <img src={`${IMG}/tazup-icon.png`} alt="" />
              <span><strong>TazUp</strong><small>Worker balance</small></span>
              <img className="lp-phone-badge" src={`${IMG}/3d-verified.png`} alt="" />
            </div>
            <div className="lp-phone-balance">
              <small>Available balance</small>
              <strong>48.08 Tk</strong>
              <span>Earned 60.68 Tk · Withdrawn 0 Tk</span>
            </div>
            <div className="lp-phone-row">
              <img src={`${IMG}/3d-play.png`} alt="" />
              <span><strong>Video task</strong><small>View · Like · Comment · Share</small></span>
              <b>+2.00 Tk</b>
            </div>
            <div className="lp-phone-row">
              <img src={`${IMG}/3d-trophy.png`} alt="" />
              <span><strong>Starter member</strong><small>On the way to Bronze</small></span>
              <b>★</b>
            </div>
            <div className="lp-phone-cta">Withdraw</div>
            <div className="lp-phone-nav">
              <span className="on">Home</span><span>Tasks</span><span>Videos</span><span>Wallet</span><span>Account</span>
            </div>
          </div>
          <img className="lp-hero-float lp-float-a" src={`${IMG}/3d-gift-coins.png`} alt="" />
          <img className="lp-hero-float lp-float-b" src={`${IMG}/3d-wallet.png`} alt="" />
        </div>
      </section>

      <section className="lp-section" id="features">
        <h2>Everything in one place</h2>
        <p className="lp-section-sub">Workers earn, publishers grow — one clean platform for both.</p>
        <div className="lp-features">
          {FEATURES.map((f) => (
            <article key={f.title} className="lp-feature">
              <span className="lp-feature-ico"><f.icon size={22} /></span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-section" id="how">
        <h2>How it works</h2>
        <p className="lp-section-sub">Three steps, and you are earning.</p>
        <div className="lp-steps">
          {STEPS.map((s) => (
            <article key={s.num} className="lp-step">
              <span className="lp-step-num">{s.num}</span>
              <img src={s.img} alt={s.alt} loading="lazy" />
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-section" id="payments">
        <h2>How you get paid</h2>
        <p className="lp-section-sub">Deposit, earn, withdraw — with proof.</p>
        <div className="lp-pay-grid">
          <article className="lp-pay"><ArrowDownToLine size={22} /><h3>Deposit</h3><p>Send money with bKash or Nagad to the number shown on the Deposit page and verify with your TrxID, or scan the QR code and verify with your number.</p></article>
          <article className="lp-pay"><TrendingUp size={22} /><h3>Earn</h3><p>Approved tasks, videos and boosts add Taka to your worker balance. Your earnings stay withdrawable.</p></article>
          <article className="lp-pay"><Banknote size={22} /><h3>Withdraw</h3><p>Request a withdrawal to your bKash or Nagad number. The admin sends the money and approves it.</p></article>
          <article className="lp-pay"><img src={`${IMG}/3d-verified.png`} alt="Verified badge" loading="lazy" /><h3>Proof</h3><p>Every paid withdrawal appears below with the user&apos;s name and amount, so you can see real people getting paid.</p></article>
        </div>
      </section>

      <section className="lp-section">
        <h2>Recent withdrawals</h2>
        <p className="lp-section-sub">Real people, real payments.</p>
        {proofsError ? (
          <div className="lp-empty">Withdrawal proof could not be loaded right now. Please refresh the page.</div>
        ) : proofs.length === 0 ? (
          <div className="lp-empty">No withdrawals paid out yet — create your account and be the first to appear here.</div>
        ) : (
          <div className="lp-proofs">
            {proofs.map((p) => (
              <div key={p.id} className="proof-row">
                <span className="proof-avatar">{(p.user_name || 'U').trim().charAt(0).toUpperCase()}</span>
                <span className="proof-main">
                  <span className="proof-name">{p.user_name} <VerifiedBadge size={15} /></span>
                  <span className="proof-sub">withdrew {formatTaka(p.amount)} via {p.method} · {formatDate(p.paid_at)}</span>
                </span>
                <span className="proof-amount">{formatTaka(p.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="lp-cta">
        <img src={`${IMG}/3d-avatar.png`} alt="New member avatar" loading="lazy" />
        <h2>Start earning today</h2>
        <p>Free to join. Real Taka. Paid to your bKash or Nagad.</p>
        <Link className="lp-btn lp-btn-navy lp-btn-lg" to="/register">Create free account</Link>
      </section>

      <footer className="lp-footer">
        <span className="brand-name brand-with-logo">
          <img className="brand-logo" src={`${IMG}/tazup-icon.png`} alt="TazUp logo" />
          TazUp
        </span>
        <nav>
          <Link to="/about">About</Link>
          <Link to="/how-it-works">How It Works</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/support">Support</Link>
        </nav>
        <small>© {new Date().getFullYear()} TazUp. Earn real Taka, withdraw with proof.</small>
      </footer>
      <AppDownloadPopup />
    </div>
  )
}
