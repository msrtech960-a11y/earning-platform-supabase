// ---------------------------------------------------------------------------
// HomePage — user dashboard (/home): balance, stats, recent transactions,
// referral card, notifications.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Clock, ListChecks, Play, TrendingUp, Wallet as WalletIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchMyNotifications, fetchWallet } from '../lib/data'
import type { Notification, Wallet, WalletTransaction } from '../lib/types'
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
  VerifiedBadge,
} from '../components/ui'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee'])

export function HomePage() {
  const { user, profile } = useAuth()
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [txns, setTxns] = useState<WalletTransaction[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [tasksDone, setTasksDone] = useState(0)
  const [pendingWithdrawals, setPendingWithdrawals] = useState(0)
  const [loading, setLoading] = useState(true)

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
  }, [user?.id, profile?.id])

  const markRead = async (n: Notification) => {
    if (n.read) return
    setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
    await supabase.from('notifications').update({ read: true }).eq('id', n.id)
  }

  if (loading) return <Spinner />

  const balance = Number(wallet?.balance ?? 0)
  const totalEarned = Number(wallet?.total_earned ?? 0)
  const totalWithdrawn = Number(wallet?.total_withdrawn ?? 0)
  const verified = isVerifiedProfile(profile)
  const avatarImage =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null
  const level = memberLevel(totalEarned)

  return (
    <div className="page">
      {/* ---- Profile header ---- */}
      <div className="profile-header">
        <Avatar name={profile?.name} imageUrl={avatarImage} size="lg" verified={verified} />
        <div className="profile-header-info">
          <div className="profile-header-welcome">Welcome back 👋</div>
          <h1 className="profile-header-name">
            {profile?.name ?? 'User'}
            {verified ? <VerifiedBadge size={20} /> : null}
          </h1>
          <LevelChip totalEarned={totalEarned} />
        </div>
      </div>

      <div className="balance-card">
        <div className="balance-head">
          <div>
            <div className="balance-label">💰 Available balance</div>
            <div className="balance-value">{formatTaka(balance)}</div>
          </div>
          <span className="png-tile png-tile-md">
            <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-wallet.png" alt="Wallet with gold coins" />
          </span>
        </div>
        <div className="balance-sub">
          Earned {formatTaka(totalEarned)} · Withdrawn {formatTaka(totalWithdrawn)}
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

      <div className="quick-actions mt">
        <Link to="/deposit">
          <Button tone="gold" block>
            <ArrowDownToLine size={18} /> Deposit
          </Button>
        </Link>
        <Link to="/withdraw">
          <Button tone="navy" block>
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

      <div className="quick-actions mt">
        <Link to="/tasks">
          <Button tone="navy" block>
            <ListChecks size={18} /> Tasks
          </Button>
        </Link>
        <Link to="/videos">
          <Button tone="navy" block>
            <Play size={18} /> Videos
          </Button>
        </Link>
        <Link to="/wallet">
          <Button tone="ghost" block>
            <WalletIcon size={18} /> Wallet
          </Button>
        </Link>
      </div>
    </div>
  )
}
