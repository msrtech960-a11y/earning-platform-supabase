// ---------------------------------------------------------------------------
// HomePage — user dashboard (/home): balance, stats, recent transactions,
// referral card, notifications.
// ---------------------------------------------------------------------------
import { VerifyBadgeButton } from '../components/VerifyCard'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ChevronRight, Clock, TrendingUp } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchMyNotifications, fetchWallet } from '../lib/data'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import { isNativeApp, showRewardedAd } from '../services/admob.service'
import type { Boost, Notification, Task, UserVideo, Wallet, WalletTransaction } from '../lib/types'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  formatDate,
  formatTaka,
  Icon3D,
  isVerifiedProfile,
  LevelChip,
  memberLevel,
  Spinner,
  StatCard,
  statusBadge,
} from '../components/ui'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee', 'verification_fee'])

export function HomePage() {
  const { user, profile, mode } = useAuth()
  const appConfig = useAppConfig()
  const [adBusy, setAdBusy] = useState(false)
  const [adThanks, setAdThanks] = useState(false)
  const publisher = mode === 'publisher'
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [txns, setTxns] = useState<WalletTransaction[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [tasksDone, setTasksDone] = useState(0)
  const [pendingWithdrawals, setPendingWithdrawals] = useState(0)
  const [loading, setLoading] = useState(true)
  const [pub, setPub] = useState<{
    deposited: number
    tasks: Task[]
    boosts: Boost[]
    videos: UserVideo[]
    taskDone: Record<string, number>
  } | null>(null)

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [w, notes, txRes, subRes, wdRes] = await Promise.all([
        fetchWallet(user.id),
        fetchMyNotifications(user.id),
        supabase
          .from('wallet_transactions')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('task_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('status', 'approved'),
        supabase
          .from('withdrawals')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('status', 'pending'),
      ])
      if (cancelled) return
      setWallet(w)
      setNotifications(notes)
      setTxns((txRes.data ?? []) as WalletTransaction[])
      setTasksDone(subRes.count ?? 0)
      setPendingWithdrawals(wdRes.count ?? 0)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, profile?.id, liveTick])

  useEffect(() => {
    if (!user || !publisher) return
    let cancelled = false
    ;(async () => {
      const [depRes, taskRes, boostRes, vidRes] = await Promise.all([
        supabase.from('deposits').select('amount').eq('user_id', user.id).eq('status', 'approved'),
        supabase.from('tasks').select('*').eq('created_by', user.id).order('created_at', { ascending: false }),
        supabase.from('boosts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('user_videos').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      ])
      if (cancelled) return
      const tasks = (taskRes.data ?? []) as Task[]
      const taskDone: Record<string, number> = {}
      if (tasks.length > 0) {
        const { data: subRows } = await supabase
          .from('task_submissions')
          .select('task_id, status')
          .in('task_id', tasks.map((t) => t.id))
          .eq('status', 'approved')
        for (const r of (subRows ?? []) as { task_id: string }[]) {
          taskDone[r.task_id] = (taskDone[r.task_id] ?? 0) + 1
        }
      }
      if (cancelled) return
      setPub({
        deposited: ((depRes.data ?? []) as { amount: number }[]).reduce(
          (sum, d) => sum + Number(d.amount ?? 0),
          0,
        ),
        tasks,
        boosts: (boostRes.data ?? []) as Boost[],
        videos: (vidRes.data ?? []) as UserVideo[],
        taskDone,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, publisher, liveTick])

  const markRead = async (n: Notification) => {
    if (n.read) return
    setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
    await supabase.from('notifications').update({ read: true }).eq('id', n.id)
  }

  if (loading) return <Spinner />

  const workerBalance = Number(wallet?.balance ?? 0)
  const publisherBalance = Number(wallet?.publisher_balance ?? 0)
  const balance = publisher ? publisherBalance : workerBalance
  const totalEarned = Number(wallet?.total_earned ?? 0)
  const totalWithdrawn = Number(wallet?.total_withdrawn ?? 0)
  const verified = isVerifiedProfile(profile)
  const avatarImage =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null
  const level = memberLevel(totalEarned)
  const pubViews = (pub?.boosts ?? []).reduce((n, b) => n + Number(b.completed_views ?? 0), 0)
  const pubSpent = (pub?.boosts ?? []).reduce((n, b) => n + Number(b.spent ?? 0), 0)
  const pubTaskDone = Object.values(pub?.taskDone ?? {}).reduce((n, c) => n + c, 0)
  const pubPublished = (pub?.tasks.length ?? 0) + (pub?.boosts.length ?? 0) + (pub?.videos.length ?? 0)

  return (
    <div className="page">
      {/* ---- Profile header ---- */}
      <Link to="/account" className="profile-button" aria-label="Open your profile">
        <span className="profile-button-avatar">
          <Avatar name={profile?.name} imageUrl={avatarImage} size="lg" verified={verified} />
        </span>
        <span className="profile-button-info">
          <span className="profile-header-welcome">Welcome back 👋</span>
          <span className="profile-header-name">
            {profile?.name ?? 'User'}
            <VerifyBadgeButton />
          </span>
          <span className="profile-button-meta">
            <LevelChip totalEarned={totalEarned} />
            <span className="profile-button-mode">{publisher ? '📣 Publisher' : '🛠️ Worker'}</span>
          </span>
        </span>
        <ChevronRight size={22} className="profile-button-chevron" />
      </Link>


      <div className="balance-card">
        <div className="balance-head">
          <div>
            <div className="balance-label">{publisher ? '📣 Publisher balance' : '💰 Worker balance'}</div>
            <div className="balance-value">{formatTaka(balance)}</div>
          </div>
          <span className="png-tile png-tile-md">
            <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-wallet.png" alt="Wallet with gold coins" />
          </span>
        </div>
        <div className="balance-sub">
          {publisher
            ? `Deposit balance for campaigns · Worker balance ${formatTaka(workerBalance)}`
            : `Earned ${formatTaka(totalEarned)} · Withdrawn ${formatTaka(totalWithdrawn)}`}
        </div>
      </div>

      {/* ---- Level progress ---- */}
      <Card>
        <div className="level-progress-head">
          <span className="png-tile png-tile-sm">
            <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-trophy.png" alt="Gold trophy" />
          </span>
          <div>
            <h3>
              {level.emoji} {level.name} member
            </h3>
            <p className="small muted">
              {level.next
                ? `Earn ${formatTaka(Math.max(0, level.next.min - totalEarned))} more to reach ${level.next.emoji} ${level.next.name}`
                : '👑 You reached the highest level — Legend!'}
            </p>
          </div>
        </div>
        <div
          className="level-progress"
          role="progressbar"
          aria-valuenow={Math.round(level.progress * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progress to next level"
        >
          <div className="level-progress-bar" style={{ width: `${Math.round(level.progress * 100)}%` }} />
        </div>
      </Card>

      {!publisher && appConfig.admob.enabled && appConfig.admob.rewardedEnabled ? (
        <Card className="mt">
          <h3>🎁 Watch ad</h3>
          <p className="small muted">
            Watch a short ad to support TazUp. Thank you!
          </p>
          {adThanks ? <p className="small">✅ Thanks for watching!</p> : null}
          <Button
            tone="gold"
            block
            disabled={adBusy || !isNativeApp()}
            onClick={() => {
              setAdBusy(true)
              setAdThanks(false)
              void showRewardedAd()
                .then((watched) => setAdThanks(watched))
                .finally(() => setAdBusy(false))
            }}
          >
            {adBusy ? 'Loading ad…' : '🎁 Watch ad'}
          </Button>
          {!isNativeApp() ? (
            <p className="small muted">Ads are available in the TazUp app.</p>
          ) : null}
        </Card>
      ) : null}

      {publisher ? (
        <>
          <div className="quick-actions mt">
            <Link to="/wallet?tab=deposit">
              <Button tone="gold" block>
                <ArrowDownToLine size={18} /> Deposit for boosting
              </Button>
            </Link>
            <Link to="/create-task">
              <Button tone="navy" block>
                + Create task / boost
              </Button>
            </Link>
          </div>

          <Card className="mt">
            <h3>📊 Publisher analytics</h3>
            <div className="stat-grid">
              <StatCard label="💳 Total deposited" value={formatTaka(pub?.deposited ?? 0)} />
              <StatCard label="📢 Published" value={String(pubPublished)} sub="tasks + boosts + videos" />
              <StatCard label="✅ Completions" value={String(pubTaskDone + pubViews)} sub="tasks done + boost views" />
              <StatCard label="👀 Boost views" value={String(pubViews)} />
              <StatCard label="💸 Spent on boosts" value={formatTaka(pubSpent)} />
              <StatCard label="📣 Publisher balance" value={formatTaka(publisherBalance)} />
            </div>
          </Card>

          <Card className="mt">
            <h3>🚀 My published items</h3>
            {pubPublished === 0 ? (
              <EmptyState
                title="📭 Nothing published yet"
                body="Create a task, boost a link, or post a video — its results will show here."
              />
            ) : (
              <>
                {(pub?.boosts ?? []).map((b) => (
                  <div key={`boost-${b.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title">🚀 {b.title}</div>
                      <div className="list-row-sub">
                        Boost · 👀 {Number(b.completed_views)}/{Number(b.total_views)} views · 💸 spent{' '}
                        {formatTaka(b.spent)}
                      </div>
                    </div>
                    {statusBadge(b.status)}
                  </div>
                ))}
                {(pub?.tasks ?? []).map((t) => (
                  <div key={`task-${t.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title">🎯 {t.title}</div>
                      <div className="list-row-sub">
                        Task · ✅ {pub?.taskDone[t.id] ?? 0} completed · {formatTaka(t.reward)} each
                      </div>
                    </div>
                    {statusBadge(t.status)}
                  </div>
                ))}
                {(pub?.videos ?? []).map((v) => (
                  <div key={`video-${v.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title">🎬 {v.title}</div>
                      <div className="list-row-sub">
                        Video · fee {formatTaka(v.fee)} · {formatDate(v.created_at)}
                      </div>
                    </div>
                    {statusBadge(v.status)}
                  </div>
                ))}
              </>
            )}
          </Card>
        </>
      ) : (
        <>
      <div className="quick-actions mt">
        <Link to="/wallet?tab=withdraw">
          <Button tone="gold" block>
            <ArrowUpFromLine size={18} /> Withdraw
          </Button>
        </Link>
      </div>

      <div className="stat-grid">
        <StatCard label="💰 Total earned" value={formatTaka(totalEarned)} icon={<Icon3D icon={TrendingUp} tone="green" size="sm" />} />
        <StatCard label="✅ Tasks completed" value={String(tasksDone)} icon={<Icon3D icon={CheckCircle2} tone="blue" size="sm" />} />
        <StatCard label="⏳ Pending withdrawals" value={String(pendingWithdrawals)} icon={<Icon3D icon={Clock} tone="gold" size="sm" />} />
      </div>


      <Card className="mt">
        <h3>🧾 Recent transactions</h3>
        {txns.length === 0 ? (
          <EmptyState title="📭 No transactions yet" body="Complete a task or video to earn your first Taka." />
        ) : (
          txns.map((t) => {
            const neg = NEGATIVE_TYPES.has(t.type)
            const amt = Number(t.amount)
            return (
              <div key={t.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">{t.type.replace(/_/g, ' ')}</div>
                  <div className="list-row-sub">{formatDate(t.created_at)}</div>
                </div>
                <span className={`list-row-amount ${neg ? 'amount-neg' : 'amount-pos'}`}>
                  {neg ? '−' : '+'}
                  {formatTaka(amt)}
                </span>
              </div>
            )
          })
        )}
        <p className="small mt">
          <Link to="/transactions">View all transactions →</Link>
        </p>
      </Card>

      <Card className="mt">
        <h3>🔔 Notifications</h3>
        {notifications.length === 0 ? (
          <EmptyState title="🔕 No notifications" body="Updates about your tasks, deposits and withdrawals will appear here." />
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className="list-row"
              onClick={() => void markRead(n)}
              style={{ cursor: n.read ? 'default' : 'pointer' }}
            >
              <div className="list-row-main">
                <div className="list-row-title">
                  {n.title} {!n.read ? '•' : ''}
                </div>
                <div className="list-row-sub">{n.body}</div>
                <div className="list-row-sub">{formatDate(n.created_at)}</div>
              </div>
            </div>
          ))
        )}
      </Card>
        </>
      )}
    </div>
  )
}
