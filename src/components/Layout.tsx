// ---------------------------------------------------------------------------
// Layouts — UserLayout (480px mobile column + bottom nav) and AdminLayout
// (desktop sidebar). Admins are bounced from user routes by App guards.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Banknote, Bell, Briefcase, CreditCard, Gift, Home, LayoutDashboard, LifeBuoy, ListChecks, Megaphone, Play, PlusCircle, Radio, Receipt, Rocket, ScrollText, Search, Settings, Smartphone, Star, Ticket, UserRound, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { Avatar, Button, formatTaka, Icon3D, isVerifiedProfile, VerifiedBadge } from './ui'
import { fetchWallet } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import type { Wallet as WalletType } from '../lib/types'
import { AppDownloadBanner } from './AppDownloadPrompt'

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

// Desktop dashboard menu (William, 2026-12-13 — screenshot type, original):
// Find Jobs / Post New Job / Premium / My Work / My Jobs / Notifications /
// Deposit / Share & Earn / Transactions / Advertisement / Ticket,
// mapped to real TazUp pages; unbuilt items show "Soon", never fake pages.
const DESK_NAV: { to?: string; label: string; icon: LucideIcon; soon?: boolean }[] = [
  { to: '/home', label: 'Dashboard', icon: Home },
  { to: '/tasks', label: 'Find Jobs', icon: Search },
  { to: '/videos', label: 'Video Jobs', icon: Play },
  { to: '/create-task', label: 'Post New Job', icon: PlusCircle },
  { label: 'Premium', icon: Star, soon: true },
  { to: '/tasks', label: 'My Work', icon: Briefcase },
  { to: '/videos', label: 'My Jobs', icon: Megaphone },
  { label: 'Notifications', icon: Bell, soon: true },
  { to: '/wallet?tab=deposit', label: 'Deposit', icon: ArrowDownToLine },
  { to: '/wallet?tab=withdraw', label: 'Withdraw', icon: ArrowUpFromLine },
  { to: '/account', label: 'Share & Earn', icon: Gift },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/videos', label: 'Advertisement', icon: Rocket },
  { to: '/support', label: 'Ticket', icon: Ticket },
  { to: '/wallet', label: 'Wallet', icon: Wallet },
  { to: '/account', label: 'Account', icon: UserRound },
]

export function UserLayout() {
  // Feature flags from GitHub app-config.json can hide nav tabs live.
  const { features } = useAppConfig()
  const { user, profile, mode } = useAuth()
  useKeyboardGuard()
  const nav = NAV.filter((n) => !n.feature || features[n.feature])
  // Both balances, both modes (William 2026-12-13): Earning (withdraw
  // only) + Deposit/Boosting (boost + verify, never withdraw).
  const [wallet, setWallet] = useState<WalletType | null>(null)
  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    void fetchWallet(user.id).then((w) => { if (!cancelled) setWallet(w) })
    return () => { cancelled = true }
  }, [user?.id, liveTick])
  const earning = Number(wallet?.balance ?? 0)
  const boosting = Number(wallet?.publisher_balance ?? 0)
  const avatarImage =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null
  const userIdLabel = profile?.referral_code || (user ? user.id.slice(0, 8).toUpperCase() : '')
  return (
    <div className="app-shell user-shell">
      <aside className="desktop-sidebar" aria-label="Main navigation">
        <div className="desktop-brand">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />
          <span>TazUp</span>
        </div>
        {DESK_NAV.map((n) =>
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
          {mode === 'publisher' ? '📣 Publisher mode' : '💰 Worker mode'} · Earn Taka
        </div>
      </aside>
      <div className="dash-content">
        <header className="dash-topbar">
          <div className="dash-topbar-balances">
            <span className="dash-pill dash-pill-earning" title="Earning balance — withdraw only, cannot boost">
              Earning: {formatTaka(earning)}
            </span>
            <span className="dash-pill dash-pill-boost" title="Deposit / Boosting balance — boost + verify, cannot withdraw">
              Deposit: {formatTaka(boosting)}
            </span>
          </div>
          <div className="dash-topbar-user">
            <Bell size={19} aria-hidden="true" />
            {userIdLabel ? <span className="dash-user-id">ID: {userIdLabel}</span> : null}
            <Avatar name={profile?.name} imageUrl={avatarImage} size="sm" verified={isVerifiedProfile(profile)} />
            <span className="dash-user-name">
              {(profile?.name || 'TazUp user').toUpperCase()}
              {isVerifiedProfile(profile) ? <VerifiedBadge size={16} /> : null}
            </span>
          </div>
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

const ADMIN_NAV: { to: string; label: string; end?: boolean; icon: LucideIcon }[] = [
  { to: '/admin', label: 'Overview', end: true, icon: LayoutDashboard },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/referrals', label: 'Refer', icon: Gift },
  { to: '/admin/tasks', label: 'Tasks', icon: ListChecks },
  { to: '/admin/boosts', label: 'Boosts', icon: Rocket },
  { to: '/admin/videos', label: 'Videos', icon: Play },
  { to: '/admin/deposits', label: 'Deposits', icon: ArrowDownToLine },
  { to: '/admin/reader-payments', label: 'Reader Payments', icon: Smartphone },
  { to: '/admin/withdrawals', label: 'Withdrawals', icon: ArrowUpFromLine },
  { to: '/admin/withdrawal-gateway', label: 'Withdrawal Gateway', icon: Banknote },
  { to: '/admin/transactions', label: 'Transactions', icon: Receipt },
  { to: '/admin/gateway', label: 'Reader Gateway', icon: Radio },
  { to: '/admin/payment-gateway', label: 'Payment Gateway', icon: CreditCard },
  { to: '/admin/tickets', label: 'Support Tickets', icon: LifeBuoy },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
  { to: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
]

export function AdminLayout() {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="admin-body">
      <aside className="admin-sidebar">
        <div className="brand-name brand-with-logo"><img className="brand-logo" src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />TazUp</div>
        <div className="admin-sub">Admin Panel · {profile?.email ?? ''}</div>
        {ADMIN_NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <n.icon size={17} />
            {n.label}
          </NavLink>
        ))}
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
