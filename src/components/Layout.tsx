// ---------------------------------------------------------------------------
// Layouts — UserLayout (480px mobile column + bottom nav) and AdminLayout
// (desktop sidebar). Admins are bounced from user routes by App guards.
// ---------------------------------------------------------------------------
import { useEffect } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Banknote, Briefcase, CreditCard, Gift, Home, LayoutDashboard, LifeBuoy, ListChecks, Megaphone,
  Trophy, ChevronRight, Play, Radio, Receipt, Rocket, ScrollText, Search, Settings, SlidersHorizontal, Smartphone, Ticket, UserRound, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { Avatar, Button, Icon3D, isVerifiedProfile, VerifiedBadge } from './ui'
import type { IconTone } from './ui'
import { AppDownloadBanner } from './AppDownloadPrompt'
import { LevelRewardWatcher } from './LevelRewardWatcher'

const NAV: { to: string; label: string; icon: LucideIcon; feature?: 'videos' | 'tasks' }[] = [
  { to: '/home', label: 'Home', icon: Home },
  { to: '/tasks', label: 'Tasks', icon: ListChecks, feature: 'tasks' },
  { to: '/videos', label: 'Videos', icon: Play, feature: 'videos' },
  { to: '/wallet', label: 'Wallet', icon: Wallet },
  { to: '/account', label: 'Account', icon: UserRound },
]

/**
 * Keyboard guard (William, 2026-12-12): in the app, opening the
 * keyboard pushed the bottom-nav buttons up above it. The nav must
 * stay at the very bottom — so while the keyboard is open it slides
 * down out of sight (behind the keyboard) and returns when the
 * keyboard closes. Detection: an editable field is focused AND the
 * visual viewport has shrunk significantly (keyboard height).
 * Desktop website is unaffected (no viewport shrink); rotation
 * resets the baseline so no layout jump.
 */
function useKeyboardGuard() {
  useEffect(() => {
    const vv = window.visualViewport
    let baseline = vv ? vv.height : window.innerHeight
    let baseWidth = window.innerWidth
    const isEditable = (el: Element | null) =>
      !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable)
    const update = () => {
      if (window.innerWidth !== baseWidth) {
        // Rotation / window resize: re-baseline, nav visible.
        baseWidth = window.innerWidth
        baseline = vv ? vv.height : window.innerHeight
        document.body.classList.remove('keyboard-open')
        return
      }
      const h = vv ? vv.height : window.innerHeight
      if (!isEditable(document.activeElement)) {
        baseline = Math.max(baseline, h)
        document.body.classList.remove('keyboard-open')
        return
      }
      const shrunk = baseline - h > 120
      document.body.classList.toggle('keyboard-open', shrunk)
    }
    const onFocusOut = () => {
      // Small delay: focus may move to another field.
      window.setTimeout(update, 60)
    }
    vv?.addEventListener('resize', update)
    window.addEventListener('resize', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      vv?.removeEventListener('resize', update)
      window.removeEventListener('resize', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', onFocusOut)
      document.body.classList.remove('keyboard-open')
    }
  }, [])
}

// Desktop dashboard menu — mode rules (William, 2026-12-15):
// NO "Post New Job" in either mode. Worker: Find Jobs + Video Jobs +
// Task Jobs + My Work (never My Jobs). Publisher: NO Find Jobs —
// Video Job Create + Task Job Create + My Jobs (never My Work).
// Mobile bottom nav unchanged.
type DeskNavItem = { to?: string; label: string; icon: LucideIcon; soon?: boolean }
const DESK_COMMON_TAIL: DeskNavItem[] = [
  { to: '/deposit', label: 'Deposit', icon: ArrowDownToLine },
  { to: '/withdraw', label: 'Withdraw', icon: ArrowUpFromLine },
  { to: '/share-earn', label: 'Share & Earn', icon: Gift },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/support', label: 'Ticket', icon: Ticket },
  { to: '/account', label: 'Account', icon: UserRound },
]
const DESK_NAV_WORKER: DeskNavItem[] = [
  { to: '/home', label: 'Dashboard', icon: Home },
  { to: '/find-jobs', label: 'Find Jobs', icon: Search },
  { to: '/videos', label: 'Video Jobs', icon: Play },
  { to: '/task-jobs', label: 'Task Jobs', icon: ListChecks },
  { to: '/my-work', label: 'My Work', icon: Briefcase },
  ...DESK_COMMON_TAIL,
]
const DESK_NAV_PUBLISHER: DeskNavItem[] = [
  { to: '/home', label: 'Dashboard', icon: Home },
  { to: '/videos', label: 'Video Job Create', icon: Play },
  { to: '/task-jobs', label: 'Task Job Create', icon: ListChecks },
  { to: '/my-jobs', label: 'My Jobs', icon: Megaphone },
  { to: '/advertisement', label: 'Advertisement', icon: Rocket },
  ...DESK_COMMON_TAIL,
]

export function UserLayout() {
  // Feature flags from GitHub app-config.json can hide nav tabs live.
  const { features } = useAppConfig()
  const { profile, mode } = useAuth()
  useKeyboardGuard()
  const nav = NAV.filter((n) => !n.feature || features[n.feature])
  // Top bar: profile only (William 2026-12-13) — balances live in Wallet.
  const avatarImage = profile?.avatar_url ?? null
  return (
    <div className="app-shell user-shell">
      <LevelRewardWatcher />
      <aside className="desktop-sidebar" aria-label="Main navigation">
        <div className="desktop-brand">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />
          <span>TazUp</span>
        </div>
        {(mode === 'publisher' ? DESK_NAV_PUBLISHER : DESK_NAV_WORKER).filter((n) => n.to !== '/support' || mode === 'publisher').map((n) =>
          n.soon || !n.to ? (
            <span key={n.label} className="desk-nav-soon" aria-disabled="true">
              <n.icon size={18} />
              {n.label}
              <em>Soon</em>
            </span>
          ) : (
            <NavLink key={n.label} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
              <n.icon size={18} />
              {n.label}
            </NavLink>
          ),
        )}
        <div className="desktop-sidebar-foot">
          {mode === 'publisher' ? 'Publisher mode' : 'Worker mode'} · Earn Taka
        </div>
      </aside>
      <div className="dash-content">
        <header className="dash-topbar">
          <NavLink to="/account" className="dash-topbar-user" aria-label="Open your profile">
            <Avatar name={profile?.name} imageUrl={avatarImage} size="sm" verified={isVerifiedProfile(profile)} />
            <span className="dash-user-name">
              {(profile?.name || 'TazUp user').toUpperCase()}
              {isVerifiedProfile(profile) ? <VerifiedBadge size={16} /> : null}
            </span>
          </NavLink>
        </header>
        <main className="page-main">
          <AppDownloadBanner />
          <Outlet />
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Main navigation">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
            {({ isActive }) => (
              <>
                <span className="nav-ico">
                  <Icon3D icon={n.icon} tone={isActive ? 'gold' : 'navy'} size="sm" />
                </span>
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

const ADMIN_NAV: { to: string; label: string; end?: boolean; icon: LucideIcon; tone: IconTone }[] = [
  { to: '/admin', label: 'Overview', tone: 'gold', end: true, icon: LayoutDashboard },
  { to: '/admin/users', label: 'Users', tone: 'blue', icon: Users },
  { to: '/admin/videos', label: 'Videos', tone: 'red', icon: Play },
  { to: '/admin/tasks', label: 'Tasks', tone: 'teal', icon: ListChecks },
  { to: '/admin/advertisement', label: 'Advertisement', tone: 'rose', icon: Rocket },
  { to: '/admin/referrals', label: 'Refer', tone: 'violet', icon: Gift },
  { to: '/admin/deposits', label: 'Deposits', tone: 'green', icon: ArrowDownToLine },
  { to: '/admin/withdrawals', label: 'Withdrawals', tone: 'amber', icon: ArrowUpFromLine },
  { to: '/admin/gateway', label: 'Reader Gateway', tone: 'blue', icon: Radio },
  { to: '/admin/reader-payments', label: 'Reader Payment', tone: 'teal', icon: Smartphone },
  { to: '/admin/payment-gateway', label: 'Payment Gateway', tone: 'violet', icon: CreditCard },
  { to: '/admin/withdrawal-gateway', label: 'Withdrawal Gateway', tone: 'amber', icon: Banknote },
  { to: '/admin/transactions', label: 'Transactions', tone: 'navy', icon: Receipt },
  { to: '/admin/tickets', label: 'Support Tickets', tone: 'rose', icon: LifeBuoy },
  { to: '/admin/banners', label: 'Banners & Live Message', tone: 'gold', icon: Megaphone },
  { to: '/admin/levels', label: 'Levels', tone: 'amber', icon: Trophy },
  { to: '/admin/app-control', label: 'App Control', tone: 'blue', icon: SlidersHorizontal },
  { to: '/admin/settings', label: 'Settings', tone: 'grey', icon: Settings },
  { to: '/admin/audit-logs', label: 'Audit Logs', tone: 'navy', icon: ScrollText },
  { to: '/admin/policies', label: 'Policies', tone: 'green', icon: ScrollText },
]

export function AdminLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="admin-body">
      <aside className="admin-sidebar">
        <div className="brand-name brand-with-logo"><img className="brand-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" /> TazUp</div>
        <div className="admin-sub">Admin Panel · {profile?.email ?? ''}</div>
        <nav className="admin-nav-scroll">
        {ADMIN_NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'admin-nav-item active' : 'admin-nav-item')}>
            {({ isActive }) => (
              <>
                <Icon3D icon={n.icon} tone={isActive ? 'gold' : n.tone} size="sm" className="admin-nav-tile" />
                <span className="admin-nav-label">{n.label}</span>
                <ChevronRight size={15} className="admin-nav-chev" aria-hidden="true" />
              </>
            )}
          </NavLink>
        ))}
        </nav>
        <div className="admin-logout">
          <Button
            tone="ghost"
            block
            onClick={() => {
              void signOut().then(() => navigate('/login'))
            }}
          >
            Log out
          </Button>
        </div>
      </aside>
      <main className="admin-main">
        <Outlet />
      </main>
    </div>
  )
}
