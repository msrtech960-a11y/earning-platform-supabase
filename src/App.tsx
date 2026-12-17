// ---------------------------------------------------------------------------
// App — routes and auth guards (Supabase version).
// HashRouter so the built site works on any static host (Cloudflare Pages)
// with no server rewrites. Admins get ONLY the admin panel; an admin who
// lands on a user route is bounced to /admin.
// ---------------------------------------------------------------------------
import type { ReactNode } from 'react'
import { ArrowDownToLine, Rocket, } from 'lucide-react'
import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { App as CapacitorApp } from '@capacitor/app'
import { initAds, setAdsSuppressedForPublisher, updateAdsForRoute, isNativeApp, watchConfigForAds } from './services/admob.service'
import { isVersionMismatch, loadAppConfig, refreshAppConfig, useAppConfig } from './lib/appConfig'
import { AuthProvider, useAuth } from './lib/auth'
import { AdminLayout, UserLayout } from './components/Layout'
import { LandingPage } from './pages/LandingPage'
import { AboutPage } from './pages/AboutPage'
import { HowItWorksPage } from './pages/HowItWorksPage'
import { TermsPage } from './pages/TermsPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { PolicyPage } from './pages/PolicyPage'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { HomePage } from './pages/HomePage'
import { TasksPage } from './pages/TasksPage'
import { FindJobsPage } from './pages/FindJobsPage'
import { MyJobsPage, MyWorkPage } from './pages/MyJobsWorkPage'
import { TaskDetailPage } from './pages/TaskDetailPage'
import { CreateTaskPage } from './pages/CreateTaskPage'
import { VideoCampaignDetailPage } from './pages/VideoCampaignDetailPage'
import { VideosPage } from './pages/VideosPage'
import { WalletPage } from './pages/WalletPage'
import { DepositPage } from './pages/DepositPage'
import { LivePaymentPage } from './pages/LivePaymentPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { AccountPage } from './pages/AccountPage'
import { SupportPage } from './pages/SupportPage'
import { ShareEarnPage } from './pages/ShareEarnPage'
import { GamePage } from './pages/GamePage'
import { AdvertisementPage } from './pages/AdvertisementPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { AdminOverview } from './admin/AdminOverview'
import { AdminUsers } from './admin/AdminUsers'
import { AdminTasks } from './admin/AdminTasks'
import { AdminBoosts } from './admin/AdminBoosts'
import { AdminVideos } from './admin/AdminVideos'
import { AdminDeposits } from './admin/AdminDeposits'
import { AdminReaderPayments } from './admin/AdminReaderPayments'
import { AdminWithdrawals } from './admin/AdminWithdrawals'
import { AdminTransactions } from './admin/AdminTransactions'
import { AdminGateway } from './admin/AdminGateway'
import { AdminPaymentGateway } from './admin/AdminPaymentGateway'
import { AdminWithdrawalGateway } from './admin/AdminWithdrawalGateway'
import { AdminReferrals } from './admin/AdminReferrals'
import { AdminTickets } from './admin/AdminTickets'
import { AdminSettings } from './admin/AdminSettings'
import { AdminBanners } from './admin/AdminBanners'
import { AdminAdvertisement } from './admin/AdminAdvertisement'
import { AdminLevels } from './admin/AdminLevels'
import { AdminPolicies } from './admin/AdminPolicies'
import { AdminAppControl } from './admin/AdminAppControl'
import { AdminAuditLogs } from './admin/AdminAuditLogs'
import { Button, Card, EmptyState, Spinner } from './components/ui'
import { isAutoApkUrl, useApkUrl } from './components/AppDownloadPrompt'
import { OfflineOverlay } from './components/OfflineOverlay'


/** Suspended/banned = ban (William 2026-12-13): blocked everywhere in the
 *  app with a banned screen + sign-out. Server RLS (0018) also blocks new
 *  money/task writes. Unsuspending in Admin restores access. */
function BannedScreen() {
  const { signOut } = useAuth()
  return (
    <div className="page">
      <Card>
        <EmptyState
          title="Account suspended"
          body="Your account has been suspended. You cannot use TazUp with this account. Contact support if you think this is a mistake."
          action={<Button onClick={() => void signOut()}>Sign out</Button>}
        />
      </Card>
    </div>
  )
}

function useBlocked(): boolean {
  const { profile, isAdmin } = useAuth()
  return !isAdmin && (profile?.status === 'suspended' || profile?.status === 'banned')
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const blocked = useBlocked()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  if (blocked) return <BannedScreen />
  return <>{children}</>
}

function RequireUserOnly({ children }: { children: ReactNode }) {
  const { user, isAdmin, loading } = useAuth()
  const blocked = useBlocked()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  if (blocked) return <BannedScreen />
  if (isAdmin) return <Navigate to="/admin" replace />
  return <>{children}</>
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, isAdmin, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  if (!isAdmin) {
    return (
      <div className="page">
        <Card>
          <EmptyState
            title="Admin only"
            body="This section is for admins. Log in with an admin account to continue."
            action={
              <Button onClick={() => (window.location.hash = '#/login')}>Go to login</Button>
            }
          />
        </Card>
      </div>
    )
  }
  return <>{children}</>
}

/**
 * Route "/" — website visitors get the landing page exactly as before.
 * Inside the native app there is NO landing page: open straight on
 * Login (logged out) or Home/Admin (logged in), and stay on Login
 * until the user signs in.
 */
function RootRoute() {
  const { user, isAdmin, loading } = useAuth()
  if (!isNativeApp()) return <LandingPage />
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to={isAdmin ? '/admin' : '/home'} replace />
}

/** Catch-all: beautiful animated 404 (William 2026-12-13). */
function NotFound() {
  return <NotFoundPage />
}

/**
 * AdMob banners (Android app only — does nothing on the website).
 * Initialises AdMob once, then switches the banner (bottom above the
 * bottom nav on every app page incl. Home, none on Login/Register/
 * landing) whenever the route changes.
 */
function AdBannerManager() {
  const { pathname } = useLocation()
  const { user, mode, loading } = useAuth()
  // Publisher mode sees NO ads — banner, interstitial or rewarded
  // (William 2026-12-15). Wait for auth to resolve so a Publisher
  // never gets an ad flash; switching to Worker restores ads.
  useEffect(() => {
    if (loading) return
    setAdsSuppressedForPublisher(!!user && mode === 'publisher')
  }, [loading, user, mode])
  useEffect(() => {
    watchConfigForAds()
    void loadAppConfig()
    void initAds(pathname)
    // Pick up GitHub config edits (e.g. testMode flip) while app stays open.
    const timer = setInterval(() => void refreshAppConfig(), 5 * 60 * 1000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    void updateAdsForRoute(pathname)
  }, [pathname])
  return null
}

/**
 * Exact version lock (native app only, William 2026-12-14): installed
 * version (Capacitor App plugin) must EXACTLY match Admin App Control
 * appVersion (Latest version). Higher or lower = FORCED full-screen
 * block, no Later, no app functions — e.g. Admin 4.0.0 blocks 5.0.0
 * and 3.0.0/2.0.0/1.0.0 alike; only 4.0.0 runs.
 * Website never shows it; Admin updateMessage appears only inside this
 * popup. Download = Admin updateUrl, else APK download link (Admin
 * Settings / latest GitHub release).
 */
function UpdateGate() {
  const cfg = useAppConfig()
  const apkUrl = useApkUrl()
  const [nativeVersion, setNativeVersion] = useState<string | null>(null)
  useEffect(() => {
    if (!isNativeApp()) return
    // Old APKs (1.x and the first 2.0 build) were built WITHOUT the
    // @capacitor/app native plugin, so getInfo() rejects there. The
    // website-loaded code still runs in those APKs, so treat an
    // unknown installed version as 1.0.0: they get the update popup,
    // and once they install a build WITH the plugin (3.0+) the real
    // version is read and the popup stops. (William 2026-12-14)
    let done = false
    const fallback = window.setTimeout(() => {
      if (!done) setNativeVersion('1.0.0')
    }, 2500)
    CapacitorApp.getInfo()
      .then((info) => {
        done = true
        window.clearTimeout(fallback)
        setNativeVersion(info?.version || '1.0.0')
      })
      .catch(() => {
        done = true
        window.clearTimeout(fallback)
        setNativeVersion('1.0.0')
      })
    return () => window.clearTimeout(fallback)
  }, [])
  if (!isNativeApp() || !nativeVersion) return null
  const mismatch = isVersionMismatch(nativeVersion, cfg.appVersion)
  if (!mismatch) return null
  // A saved latest-release link (old app-debug.apk name) auto-resolves
  // to tazup.apk once that asset exists; a custom Admin link is kept.
  const downloadUrl =
    cfg.updateUrl && !isAutoApkUrl(cfg.updateUrl) ? cfg.updateUrl : apkUrl
  const download = () => {
    // Direct APK download in the same window — no external site page.
    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = 'tazup.apk'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
  return (
    <div className="update-overlay" role="alertdialog" aria-modal="true" aria-label="Update required">
      <div className="update-popup">
        <div className="update-popup-icon" aria-hidden="true">
          <Rocket size={34} strokeWidth={2.2} />
        </div>
        <h2>Update required</h2>
        <p>
          {cfg.updateMessage.trim() ||
            `Please download TazUp version ${cfg.appVersion} to continue. Only this version works now.`}
        </p>
        <div className="update-version-row" aria-hidden="true">
          <span className="update-version-chip">Your version v{nativeVersion}</span>
          <span className="update-version-arrow">→</span>
          <span className="update-version-chip is-new">Required v{cfg.appVersion}</span>
        </div>
        <Button
          tone="gold"
          block
          onClick={download}
        >
          <ArrowDownToLine size={18} /> Download v{cfg.appVersion}
        </Button>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <AdBannerManager />
        <UpdateGate />
        <OfflineOverlay />
        <Routes>
          {/* Public pages */}
          <Route path="/" element={<RootRoute />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          {/* Standalone payment page (William 2026-12-14): full-screen,
              NO dashboard / sidebar / bottom nav — only the method. */}
          <Route
            path="/pay/:methodId"
            element={
              <RequireAuth>
                <RequireUserOnly>
                  <DepositPage standalone />
                </RequireUserOnly>
              </RequireAuth>
            }
          />

          {/* Live Payment secure checkout (William 2026-12-17):
              standalone like /pay, method tap -> /pay/:methodId. */}
          <Route
            path="/live-payment"
            element={
              <RequireAuth>
                <RequireUserOnly>
                  <LivePaymentPage />
                </RequireUserOnly>
              </RequireAuth>
            }
          />

          {/* User pages (480px mobile column + bottom nav) */}
          <Route
            element={
              <RequireAuth>
                <RequireUserOnly>
                  <UserLayout />
                </RequireUserOnly>
              </RequireAuth>
            }
          >
            <Route path="/home" element={<HomePage />} />
            <Route path="/find-jobs" element={<FindJobsPage />} />
            <Route path="/task-jobs" element={<TasksPage />} />
            <Route path="/my-jobs" element={<MyJobsPage />} />
            <Route path="/my-work" element={<MyWorkPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/tasks/:id" element={<TaskDetailPage />} />
            <Route path="/create-task" element={<CreateTaskPage />} />
            <Route path="/videos" element={<VideosPage />} />
            <Route path="/videos/:id" element={<VideoCampaignDetailPage />} />
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/withdraw" element={<WalletPage section="withdraw" />} />
            <Route path="/deposit" element={<WalletPage section="deposit" />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/share-earn" element={<ShareEarnPage />} />
            <Route path="/game" element={<GamePage />} />
            <Route path="/advertisement" element={<AdvertisementPage />} />
            <Route path="/policy" element={<PolicyPage />} />
            <Route path="/policy/:kind" element={<PolicyPage />} />
          </Route>

          {/* Admin panel */}
          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <AdminLayout />
              </RequireAdmin>
            }
          >
            <Route index element={<AdminOverview />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="tasks" element={<AdminTasks />} />
            <Route path="boosts" element={<AdminBoosts />} />
            <Route path="videos" element={<AdminVideos />} />
            <Route path="deposits" element={<AdminDeposits />} />
            <Route path="reader-payments" element={<AdminReaderPayments />} />
            <Route path="withdrawals" element={<AdminWithdrawals />} />
            <Route path="withdrawal-gateway" element={<AdminWithdrawalGateway />} />
            <Route path="transactions" element={<AdminTransactions />} />
            <Route path="gateway" element={<AdminGateway />} />
            <Route path="payment-gateway" element={<AdminPaymentGateway />} />
            <Route path="referrals" element={<AdminReferrals />} />
            <Route path="tickets" element={<AdminTickets />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="banners" element={<AdminBanners />} />
            <Route path="advertisement" element={<AdminAdvertisement />} />
            <Route path="levels" element={<AdminLevels />} />
            <Route path="policies" element={<AdminPolicies />} />
            <Route path="app-control" element={<AdminAppControl />} />
            <Route path="audit-logs" element={<AdminAuditLogs />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
