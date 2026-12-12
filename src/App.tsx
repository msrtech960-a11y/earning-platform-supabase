// ---------------------------------------------------------------------------
// App — routes and auth guards (Supabase version).
// HashRouter so the built site works on any static host (Cloudflare Pages)
// with no server rewrites. Admins get ONLY the admin panel; an admin who
// lands on a user route is bounced to /admin.
// ---------------------------------------------------------------------------
import type { ReactNode } from 'react'
import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { initAds, updateAdsForRoute } from './services/admob.service'
import { AuthProvider, useAuth } from './lib/auth'
import { AdminLayout, UserLayout } from './components/Layout'
import { LandingPage } from './pages/LandingPage'
import { AboutPage } from './pages/AboutPage'
import { HowItWorksPage } from './pages/HowItWorksPage'
import { TermsPage } from './pages/TermsPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { HomePage } from './pages/HomePage'
import { TasksPage } from './pages/TasksPage'
import { TaskDetailPage } from './pages/TaskDetailPage'
import { CreateTaskPage } from './pages/CreateTaskPage'
import { VideosPage } from './pages/VideosPage'
import { WalletPage } from './pages/WalletPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { WithdrawPage } from './pages/WithdrawPage'
import { DepositPage } from './pages/DepositPage'
import { AccountPage } from './pages/AccountPage'
import { SupportPage } from './pages/SupportPage'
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
import { AdminAuditLogs } from './admin/AdminAuditLogs'
import { Button, Card, EmptyState, Spinner } from './components/ui'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function RequireUserOnly({ children }: { children: ReactNode }) {
  const { user, isAdmin, loading } = useAuth()
  if (loading) return <Spinner />
  if (!user) return <Navigate to="/login" replace />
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

function NotFound() {
  return (
    <div className="page">
      <Card>
        <EmptyState
          title="Page not found"
          body="This page does not exist."
          action={<Button onClick={() => (window.location.hash = '#/')}>Back to Home</Button>}
        />
      </Card>
    </div>
  )
}

/**
 * AdMob banners (Android app only — does nothing on the website).
 * Initialises AdMob once, then switches the banner (top on Home, bottom
 * elsewhere, none on Login/Register/landing) whenever the route changes.
 */
function AdBannerManager() {
  const { pathname } = useLocation()
  useEffect(() => {
    void initAds(pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    void updateAdsForRoute(pathname)
  }, [pathname])
  return null
}

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <AdBannerManager />
        <Routes>
          {/* Public pages */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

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
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/tasks/:id" element={<TaskDetailPage />} />
            <Route path="/create-task" element={<CreateTaskPage />} />
            <Route path="/videos" element={<VideosPage />} />
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/withdraw" element={<WithdrawPage />} />
            <Route path="/deposit" element={<DepositPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/support" element={<SupportPage />} />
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
            <Route path="audit-logs" element={<AdminAuditLogs />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  )
}
