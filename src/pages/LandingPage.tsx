// ---------------------------------------------------------------------------
// LandingPage — public website index (route "/").
// Clean light marketplace style: white/pale sections, navy headings, green
// pill CTAs with TazUp gold accents, rounded cards, generous whitespace.
// Original copy/design. Web visitors only — native app never sees this
// (logged-out goes straight to /login). Payment logic is not touched here.
// Stats come from real Supabase counts; when a count is not publicly
// readable yet we show an honest dash instead of inventing numbers.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  ArrowRight,
  BadgeCheck,
  Banknote,
  Check,
  Clapperboard,
  ThumbsUp,
  Gift,
  Headset,
  History,
  ListChecks,
  Megaphone,
  MessageCircle,
  Send,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  Play,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { PublicWithdrawal } from '../lib/types'
import { formatDate, formatTaka, VerifiedBadge } from '../components/ui'
import { isNativeApp } from '../services/admob.service'
import { AppDownloadPopup, useApkUrl } from '../components/AppDownloadPrompt'
import { fetchLevels, type LevelRow } from '../lib/levels'
import { LevelIcon } from '../components/LevelIcon'

const IMG = 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images'

const SERVICES = [
  {
    icon: ListChecks,
    img: `${IMG}/3d-play.png`,
    title: 'Work & Earn',
    body: 'Pick small online jobs and video tasks, send your proof, and get paid in real Taka for every approved submission.',
    points: ['Tasks with a clear reward', 'Video view, like, comment & share', 'Proof checked by the publisher', 'Earnings land in your worker balance'],
    cta: 'Start working',
  },
  {
    icon: Megaphone,
    img: `${IMG}/3d-trophy.png`,
    title: 'Post a Job',
    body: 'Grow your channel, page or link with real people. Set your reward and quantity — you only approve genuine proof.',
    points: ['Promote videos and social links', 'You set reward and quantity', 'Review proof before paying', 'Budget refunded if you cancel'],
    cta: 'Post your job',
  },
  {
    icon: Wallet,
    img: `${IMG}/3d-wallet.png`,
    title: 'Deposit & Withdraw',
    body: 'Add money with bKash or Nagad and verify in seconds. Withdraw your earnings back to your own number anytime.',
    points: ['bKash & Nagad supported', 'Automatic deposit verification', 'Separate worker & publisher balances', 'Every paid withdrawal shown publicly'],
    cta: 'See how it pays',
  },
]

type Stats = { users: number | null; tasks: number | null; videos: number | null; paid: number | null }

export function LandingPage() {
  const { user, isAdmin, loading } = useAuth()
  const [proofs, setProofs] = useState<PublicWithdrawal[]>([])
  const [proofsError, setProofsError] = useState(false)
  const [stats, setStats] = useState<Stats>({ users: null, tasks: null, videos: null, paid: null })
  const [levels, setLevels] = useState<LevelRow[]>([])
  const apkUrl = useApkUrl()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('public_withdrawals')
        .select('*')
        .order('paid_at', { ascending: false })
        .limit(8)
      if (cancelled) return
      if (error) { setProofsError(true); return }
      setProofs((data ?? []) as PublicWithdrawal[])
    })()
    ;(async () => {
      const count = async (table: string) => {
        const { count: c, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
        return error || !c ? null : c
      }
      const [users, tasks, videos, paidRows] = await Promise.all([
        count('profiles'),
        count('tasks'),
        count('video_campaigns'),
        supabase.from('public_withdrawals').select('amount'),
      ])
      if (cancelled) return
      const paid = paidRows.error || !paidRows.data?.length
        ? null
        : paidRows.data.reduce((s, r) => s + Number(r.amount || 0), 0)
      setStats({ users, tasks, videos, paid })
    })()
    // Live levels — whatever Admin sets (name, earning target, bonus)
    // shows here automatically; defaults only if the table is empty.
    fetchLevels().then((rows) => { if (!cancelled) setLevels(rows) })
    return () => { cancelled = true }
  }, [])

  if (loading) return null
  if (user) return <Navigate to={isAdmin ? '/admin' : '/home'} replace />
  if (isNativeApp()) return <Navigate to="/login" replace />

  const statCards = [
    { icon: Users, value: stats.users ? stats.users.toLocaleString() : '—', label: 'Registered members' },
    { icon: ListChecks, value: stats.tasks ? stats.tasks.toLocaleString() : '—', label: 'Tasks posted' },
    { icon: Clapperboard, value: stats.videos ? stats.videos.toLocaleString() : '—', label: 'Video campaigns' },
    { icon: Banknote, value: stats.paid ? formatTaka(stats.paid) : '—', label: 'Paid to members' },
  ]

  return (
    <div className="lp2">
      {/* Permanent app strip — always visible on the website */}
      <div className="lp2-strip">
        <img src={`${IMG}/tazup-icon.png`} alt="" />
        <span><strong>TazUp Android app</strong><small>Earn faster on your phone — free download</small></span>
        <a className="lp2-strip-btn" href={apkUrl}><ArrowDownToLine size={16} /> Download App</a>
      </div>

      <header className="lp2-header">
        <Link to="/" className="lp2-logo">
          <img src={`${IMG}/tazup-icon.png`} alt="TazUp logo" />
          <span>Taz<em>Up</em></span>
        </Link>
        <nav className="lp2-nav">
          <a href="#activity"><History size={15} /> Withdraw History</a>
          <Link to="/support"><Headset size={15} /> Live Support</Link>
          <a href="#levels"><BadgeCheck size={15} /> Level Up</a>
          <a href="#referral"><Gift size={15} /> Referral</a>
        </nav>
        <span className="lp2-header-actions">
          <a className="lp2-btn lp2-btn-outline lp2-hide-sm" href={apkUrl}><ArrowDownToLine size={16} /> Download App</a>
          <Link className="lp2-btn lp2-btn-ghost" to="/login">Login</Link>
          <Link className="lp2-btn lp2-btn-green" to="/register">Register</Link>
        </span>
      </header>

      {/* Hero */}
      <section className="lp2-hero">
        <div className="lp2-hero-copy">
          <span className="lp2-eyebrow"><ShieldCheck size={15} /> Real Taka · bKash &amp; Nagad payouts</span>
          <h1>Small tasks.<br />Real Taka.<span className="lp2-accent"> Paid to you.</span></h1>
          <p>TazUp connects people who need online work done with people ready to do it. Complete tasks and video jobs, or post your own and grow — every approved job pays real money.</p>
          <div className="lp2-hero-cta">
            <Link className="lp2-btn lp2-btn-green lp2-btn-lg" to="/register">Earn Now <ArrowRight size={18} /></Link>
            <a className="lp2-btn lp2-btn-outline lp2-btn-lg" href="#services">How it works</a>
          </div>
          <ul className="lp2-hero-points">
            <li><Check size={16} /> Free to join — no deposit needed</li>
            <li><Check size={16} /> Withdraw to bKash or Nagad</li>
            <li><Check size={16} /> Public proof of every payout</li>
          </ul>
        </div>
        <div className="lp2-hero-art" aria-hidden="true">
          <span className="lp2-blob lp2-blob-a" />
          <span className="lp2-blob lp2-blob-b" />
          <span className="lp2-ring" />
          <img className="lp2-art-main" src={`${IMG}/3d-wallet.png`} alt="" />
          <img className="lp2-art-float lp2-art-a" src={`${IMG}/3d-gift-coins.png`} alt="" />
          <img className="lp2-art-float lp2-art-b" src={`${IMG}/3d-play.png`} alt="" />
          <img className="lp2-art-float lp2-art-c" src={`${IMG}/3d-verified.png`} alt="" />
          <span className="lp2-art-chip lp2-chip-a"><BadgeCheck size={16} /> Task approved</span>
          <span className="lp2-art-chip lp2-chip-b"><Banknote size={16} /> Withdrawn to bKash</span>
        </div>
      </section>

      {/* Milestones */}
      <section className="lp2-stats">
        {statCards.map((s) => (
          <article key={s.label} className="lp2-stat">
            <span className="lp2-stat-ico"><s.icon size={22} /></span>
            <strong>{s.value}</strong>
            <small>{s.label}</small>
          </article>
        ))}
      </section>

      {/* Recent activity */}
      <section className="lp2-section" id="activity">
        <div className="lp2-section-head">
          <span className="lp2-kicker">Withdraw History</span>
          <h2>Recent activity</h2>
          <p>Real members, real payments — names are masked for privacy.</p>
        </div>
        {proofsError ? (
          <div className="lp2-empty">Withdrawal history could not be loaded right now. Please refresh the page.</div>
        ) : proofs.length === 0 ? (
          <div className="lp2-empty">No withdrawals paid out yet — create your free account and be the first name on this list.</div>
        ) : (
          <div className="lp2-activity">
            {proofs.map((p) => (
              <div key={p.id} className="lp2-activity-row">
                <span className="lp2-avatar">{(p.user_name || 'U').trim().charAt(0).toUpperCase()}</span>
                <span className="lp2-activity-main">
                  <span className="lp2-activity-name">{p.user_name} <VerifiedBadge size={15} /></span>
                  <span className="lp2-activity-sub">withdrew via {p.method} · {formatDate(p.paid_at)}</span>
                </span>
                <span className="lp2-activity-amount">+{formatTaka(p.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Services */}
      <section className="lp2-section lp2-section-pale" id="services">
        <div className="lp2-section-head">
          <span className="lp2-kicker">What you can do</span>
          <h2>One platform, three ways to grow</h2>
          <p>Work, promote, and get paid — switch between Worker and Publisher anytime.</p>
        </div>
        <div className="lp2-services">
          {SERVICES.map((s) => (
            <article key={s.title} className="lp2-service">
              <img src={s.img} alt="" loading="lazy" />
              <h3><s.icon size={19} /> {s.title}</h3>
              <p>{s.body}</p>
              <ul>
                {s.points.map((pt) => <li key={pt}><Check size={15} /> {pt}</li>)}
              </ul>
              <Link className="lp2-btn lp2-btn-green" to="/register">{s.cta} <ArrowRight size={16} /></Link>
            </article>
          ))}
        </div>
      </section>

      {/* Level Up — live from Admin levels */}
      <section className="lp2-section lp2-levels-section" id="levels">
        <div className="lp2-section-head">
          <span className="lp2-kicker">Level Up &amp; Bonus</span>
          <h2>Earn more, level up, get bonus Taka</h2>
          <p>Every level has an earning target. When your total earning reaches that target, the level bonus is added to your Earning balance automatically — one bonus for every level you complete.</p>
        </div>
        <div className="lp2-levels">
          {levels.map((lv, i) => (
            <article key={lv.id} className="lp2-level">
              <span className="lp2-level-step">{i + 1}</span>
              <span className="lp2-level-ico"><LevelIcon value={lv.emoji} size={54} /></span>
              <h3>{lv.name}</h3>
              <p className="lp2-level-target">
                {lv.threshold > 0
                  ? <>Earn <strong>{formatTaka(lv.threshold)}</strong> total</>
                  : <>Your starting level</>}
              </p>
              {lv.reward > 0 ? (
                <span className="lp2-level-bonus"><Gift size={15} /> +{formatTaka(lv.reward)} bonus</span>
              ) : (
                <span className="lp2-level-bonus lp2-level-bonus-soft"><BadgeCheck size={15} /> Level badge</span>
              )}
            </article>
          ))}
        </div>
        <p className="lp2-levels-note">
          <Check size={16} /> Bonus is paid once per level, straight into your Earning balance — the more you earn, the higher you climb.
        </p>
        <div className="lp2-levels-cta">
          <Link className="lp2-btn lp2-btn-green lp2-btn-lg" to="/register">Start earning <ArrowRight size={18} /></Link>
        </div>
      </section>

      {/* Referral */}
      <section className="lp2-band lp2-band-referral" id="referral">
        <img src={`${IMG}/3d-gift-coins.png`} alt="" loading="lazy" />
        <div>
          <span className="lp2-kicker lp2-kicker-light">Referral program</span>
          <h2>Invite friends, earn together</h2>
          <p>Share your referral link and earn a bonus on your friends&apos; verified deposits — paid by TazUp, never taken from them.</p>
        </div>
        <Link className="lp2-btn lp2-btn-gold lp2-btn-lg" to="/register">Get my link <ArrowRight size={18} /></Link>
      </section>

      {/* App download */}
      <section className="lp2-band lp2-band-app">
        <img src={`${IMG}/tazup-icon.png`} alt="TazUp app icon" loading="lazy" />
        <div>
          <span className="lp2-kicker">Android app</span>
          <h2>Take TazUp with you</h2>
          <p>The free Android app opens straight to your account — tasks, videos and wallet, one tap away.</p>
        </div>
        <a className="lp2-btn lp2-btn-green lp2-btn-lg" href={apkUrl}><Smartphone size={18} /> Download App</a>
      </section>

      {/* Final CTA */}
      <section className="lp2-cta">
        <img src={`${IMG}/3d-avatar.png`} alt="" loading="lazy" />
        <h2>Your first Taka is one task away</h2>
        <p>Join free today. Complete your first job, watch your balance grow, and withdraw to your own bKash or Nagad number.</p>
        <span className="lp2-cta-actions">
          <Link className="lp2-btn lp2-btn-gold lp2-btn-lg" to="/register">Create free account</Link>
          <Link className="lp2-btn lp2-btn-white lp2-btn-lg" to="/login">I already have an account</Link>
        </span>
      </section>

      <div className="lp2-social">
        <span>Follow TazUp</span>
        <a href="#top" aria-label="Facebook"><ThumbsUp size={18} /></a>
        <a href="#top" aria-label="YouTube"><Play size={18} /></a>
        <a href="#top" aria-label="Telegram"><Send size={18} /></a>
        <a href="#top" aria-label="Messenger"><MessageCircle size={18} /></a>
      </div>

      <footer className="lp2-footer">
        <div className="lp2-footer-grid">
          <div>
            <span className="lp2-logo lp2-logo-light">
              <img src={`${IMG}/tazup-icon.png`} alt="TazUp logo" />
              <span>Taz<em>Up</em></span>
            </span>
            <p>Small tasks, real Taka. Work, promote and withdraw with public proof of every payout.</p>
          </div>
          <nav>
            <h4>Platform</h4>
            <a href="#services">Services</a>
            <a href="#activity">Withdraw History</a>
            <a href="#levels">Level Up</a>
            <a href="#referral">Referral</a>
            <Link to="/how-it-works">How It Works</Link>
          </nav>
          <nav>
            <h4>Account</h4>
            <Link to="/register">Register</Link>
            <Link to="/login">Login</Link>
            <a href={apkUrl}>Download App</a>
            <Link to="/support">Live Support</Link>
          </nav>
          <nav>
            <h4>Company</h4>
            <Link to="/about">About</Link>
            <Link to="/privacy">Privacy Policy</Link>
            <Link to="/terms">Terms of Service</Link>
            <Link to="/support">Contact</Link>
          </nav>
        </div>
        <small>© {new Date().getFullYear()} TazUp. Earn real Taka, withdraw with proof.</small>
      </footer>
      <AppDownloadPopup />
    </div>
  )
}
