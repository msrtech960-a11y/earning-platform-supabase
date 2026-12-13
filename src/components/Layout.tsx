// ---------------------------------------------------------------------------
// Layouts — UserLayout (480px mobile column + bottom nav) and AdminLayout
// (desktop sidebar). Admins are bounced from user routes by App guards.
// ---------------------------------------------------------------------------
import { useEffect } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, Banknote, CreditCard, Gift, Home, LayoutDashboard, LifeBuoy, ListChecks, Play, Radio, Receipt, Rocket, ScrollText, Settings, Smartphone, UserRound, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { Button, Icon3D } from './ui'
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

export function UserLayout() {
  // Feature flags from GitHub app-config.json can hide nav tabs live.
  const { features } = useAppConfig()
  useKeyboardGuard()
  const nav = NAV.filter((n) => !n.feature || features[n.feature])
  return (
    <div className="app-shell user-shell">
      <aside className="desktop-sidebar" aria-label="Main navigation">
        <div className="desktop-brand">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png" alt="TazUp logo" />
          <span>TazUp</span>
        </div>
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <n.icon size={19} />
            {n.label}
          </NavLink>
        ))}
        <div className="desktop-sidebar-foot">Earn Taka · Worker &amp; Publisher</div>
      </aside>
      <main className="page-main">
        <AppDownloadBanner />
        <Outlet />
      </main>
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
