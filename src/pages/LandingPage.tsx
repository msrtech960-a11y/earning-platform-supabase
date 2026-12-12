// ---------------------------------------------------------------------------
// LandingPage — the public index page of the website (route "/").
// Public: what the site is, how to earn, how payment works, and a live
// list of recent withdrawals (masked name + amount + method) from
// public_withdrawals (public read). Logged-in users go to /home or /admin.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ArrowDownToLine, Banknote, TrendingUp } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { PublicWithdrawal } from '../lib/types'
import { Button, Card, formatDate, formatTaka, Icon3D, VerifiedBadge } from '../components/ui'
import { isNativeApp } from '../services/admob.service'

const STEPS: { num: string; img: string; alt: string; title: string; body: string }[] = [
  {
    num: '1',
    img: '/img/3d-avatar.png',
    alt: 'New member avatar',
    title: '👋 Create a free account',
    body: 'Register with your email in under a minute. No fee, no deposit needed to start earning.',
  },
  {
    num: '2',
    img: 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-play.png',
    alt: 'Play button with gold coins',
    title: '🎬 Complete tasks & videos',
    body: 'Do tasks, watch videos and boost links. Every approved task and video adds real Taka to your wallet.',
  },
  {
    num: '3',
    img: 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-trophy.png',
    alt: 'Gold trophy',
    title: '🏆 Withdraw your Taka',
    body: 'Withdraw anytime to your bKash or Nagad number. The admin pays you and the payment shows up below.',
  },
]

export function LandingPage() {
  const { user, isAdmin, loading } = useAuth()
  const [proofs, setProofs] = useState<PublicWithdrawal[]>([])
  const [proofsError, setProofsError] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('public_withdrawals')
        .select('*')
        .order('paid_at', { ascending: false })
        .limit(10)
      if (cancelled) return
      if (error) {
        setProofsError(true)
        return
      }
      setProofs((data ?? []) as PublicWithdrawal[])
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) return null
  if (user) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />
  // Native app: no landing page — straight to Login until signed in.
  if (isNativeApp()) return <Navigate to="/login" replace />

  return (
    <div className="landing">
      <nav className="landing-nav">
        <span className="brand-name brand-with-logo"><img className="brand-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />TazUp</span>
        <span className="landing-nav-links">
          <Link to="/about">About</Link>
          <Link to="/how-it-works">How It Works</Link>
          <Link to="/login">Log in</Link>
        </span>
      </nav>

      <section className="landing-hero">
        <img className="landing-hero-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-gift-coins.png" alt="Gift box with gold coins" />
        <h1>💰 Earn Real Taka Online</h1>
        <p>
          TazUp is a place where you earn real Taka by completing tasks, watching
          videos and boosting links — then withdraw it to your bKash or Nagad number.
        </p>
        <Link to="/register">
          <Button>Create free account</Button>
        </Link>{' '}
        <Link to="/login">
          <Button tone="navy">Log in</Button>
        </Link>
      </section>

      <section className="landing-section">
        <h2>💡 What is TazUp?</h2>
        <p>A simple earning website for everyone.</p>
        <div className="mt">
          <Card>
            <p>
              You do small online jobs — watch a video, follow a page, like or comment, visit a
              website — and every approved job adds Taka to your wallet. You can also boost your
              own links so other people watch them, and post your own videos. Deposit with bKash
              or Nagad through our verified payment system, and withdraw your earnings the same
              way.
            </p>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>🪜 How it works</h2>
        <p>Three steps, and you are earning.</p>
        <div className="landing-grid mt">
          {STEPS.map((s) => (
            <div key={s.title} className="landing-step">
              <span className="png-tile png-tile-lg">
                <img src={s.img} alt={s.alt} />
              </span>
              <h3 style={{ marginTop: 12 }}>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section">
        <h2>💸 How you get paid</h2>
        <p>Deposit, earn, withdraw — with proof.</p>
        <div className="mt">
          <Card>
            <div className="pay-line">
              <Icon3D icon={ArrowDownToLine} tone="green" size="sm" />
              <p>
                <strong>Deposit</strong> with bKash or Nagad — send money to the number shown on
                the Deposit page and verify with your TrxID, or scan the QR code and verify with
                your number.
              </p>
            </div>
            <div className="pay-line">
              <Icon3D icon={TrendingUp} tone="blue" size="sm" />
              <p>
                <strong>Earn</strong> — approved tasks, videos and boosts add Taka to your wallet.
                Your balance is always withdrawable.
              </p>
            </div>
            <div className="pay-line">
              <Icon3D icon={Banknote} tone="gold" size="sm" />
              <p>
                <strong>Withdraw</strong> — request a withdrawal to your bKash or Nagad number.
                The admin sends the money and approves it.
              </p>
            </div>
            <div className="pay-line">
              <span className="png-tile png-tile-xs">
                <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-verified.png" alt="Verified badge" />
              </span>
              <p>
                <strong>Proof</strong> — every paid withdrawal appears below with the user&apos;s
                name and amount, so you can see real people getting paid.
              </p>
            </div>
          </Card>
        </div>
      </section>

      <section className="landing-section">
        <h2>🧾 Recent withdrawals</h2>
        <p>Real people, real payments.</p>
        <div className="mt">
          {proofsError ? (
            <Card>
              <p>Withdrawal proof could not be loaded right now. Please refresh the page.</p>
            </Card>
          ) : proofs.length === 0 ? (
            <Card>
              <p>
                No withdrawals paid out yet — create your account and be the first to appear here.
              </p>
            </Card>
          ) : (
            <div className="proof-list">
              {proofs.map((p) => (
                <div key={p.id} className="proof-row">
                  <span className="proof-avatar">
                    {(p.user_name || 'U').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="proof-main">
                    <span className="proof-name">
                      {p.user_name} <VerifiedBadge size={15} />
                    </span>
                    <span className="proof-sub">
                      withdrew {formatTaka(p.amount)} via {p.method} · {formatDate(p.paid_at)}
                    </span>
                  </span>
                  <span className="proof-amount">{formatTaka(p.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="landing-cta">
        <img className="landing-cta-img" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-avatar.png" alt="New member avatar" />
        <h2>🚀 Start earning today</h2>
        <p>Free to join. Real Taka. Paid to your bKash or Nagad.</p>
        <Link to="/register">
          <Button tone="navy">Create free account</Button>
        </Link>
      </section>
    </div>
  )
}
