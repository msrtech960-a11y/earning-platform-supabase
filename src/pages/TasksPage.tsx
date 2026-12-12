// ---------------------------------------------------------------------------
// TasksPage — unified feed of active tasks + active boosts, with watch &
// earn boosts, plus My tasks / My boosts / My submissions.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ListChecks, Zap } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Boost, BoostClaim, Task, TaskSubmission } from '../lib/types'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  formatDate,
  formatTaka,
  Icon3D,
  Notice,
  PageHead,
  Spinner,
  statusBadge,
} from '../components/ui'
import { TASK_TYPES } from './CreateTaskPage'

type Tab = 'all' | 'tasks' | 'boosts' | 'submissions'
type FeedItem =
  | { kind: 'task'; created_at: string; task: Task }
  | { kind: 'boost'; created_at: string; boost: Boost }

const TASK_LABELS: Record<string, string> = Object.fromEntries(
  TASK_TYPES.map((t) => [t.value, t.label]),
)

export function TasksPage() {
  const { user, mode } = useAuth()
  const publisher = mode === 'publisher'
  const [tab, setTab] = useState<Tab>('all')
  const [tasks, setTasks] = useState<Task[]>([])
  const [boosts, setBoosts] = useState<Boost[]>([])
  const [myTasks, setMyTasks] = useState<Task[]>([])
  const [myBoosts, setMyBoosts] = useState<Boost[]>([])
  const [mySubs, setMySubs] = useState<TaskSubmission[]>([])
  const [subTaskTitles, setSubTaskTitles] = useState<Record<string, string>>({})
  const [claimedBoosts, setClaimedBoosts] = useState<Set<string>>(new Set())
  const [watching, setWatching] = useState<{ boostId: string; secondsLeft: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState('')
  const [taskSubs, setTaskSubs] = useState<Record<string, { total: number; approved: number }>>({})

  const load = async () => {
    if (!user) return
    const [tRes, bRes, mtRes, mbRes, sRes, cRes] = await Promise.all([
      supabase.from('tasks').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      supabase.from('boosts').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      supabase.from('tasks').select('*').eq('created_by', user.id).order('created_at', { ascending: false }),
      supabase.from('boosts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('task_submissions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('boost_claims').select('boost_id').eq('user_id', user.id),
    ])
    setTasks((tRes.data ?? []) as Task[])
    setBoosts((bRes.data ?? []) as Boost[])
    const mine = (mtRes.data ?? []) as Task[]
    setMyTasks(mine)
    if (mine.length > 0) {
      const { data: subRows } = await supabase
        .from('task_submissions')
        .select('task_id, status')
        .in('task_id', mine.map((t) => t.id))
      const counts: Record<string, { total: number; approved: number }> = {}
      for (const r of (subRows ?? []) as { task_id: string; status: string }[]) {
        const c = counts[r.task_id] ?? { total: 0, approved: 0 }
        c.total += 1
        if (r.status === 'approved') c.approved += 1
        counts[r.task_id] = c
      }
      setTaskSubs(counts)
    }
    setMyBoosts((mbRes.data ?? []) as Boost[])
    const subs = (sRes.data ?? []) as TaskSubmission[]
    setMySubs(subs)
    setClaimedBoosts(new Set(((cRes.data ?? []) as BoostClaim[]).map((c) => c.boost_id)))
    if (subs.length > 0) {
      const ids = [...new Set(subs.map((s) => s.task_id))]
      const { data } = await supabase.from('tasks').select('id, title').in('id', ids)
      const map: Record<string, string> = {}
      for (const t of (data ?? []) as { id: string; title: string }[]) map[t.id] = t.title
      setSubTaskTitles(map)
    }
    setLoading(false)
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  useEffect(() => {
    if (!watching) return
    if (watching.secondsLeft <= 0) return
    const timer = window.setInterval(() => {
      setWatching((w) =>
        w && w.secondsLeft > 1 ? { ...w, secondsLeft: w.secondsLeft - 1 } : w ? { ...w, secondsLeft: 0 } : w,
      )
    }, 1000)
    return () => window.clearInterval(timer)
  }, [watching?.boostId, watching !== null])

  if (loading) return <Spinner />

  const feed: FeedItem[] = [
    ...tasks.map((t): FeedItem => ({ kind: 'task', created_at: t.created_at, task: t })),
    ...boosts.map((b): FeedItem => ({ kind: 'boost', created_at: b.created_at, boost: b })),
  ]
    .filter((item) => tab === 'all' || (tab === 'tasks' && item.kind === 'task') || (tab === 'boosts' && item.kind === 'boost'))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  const shareBoost = async (b: Boost) => {
    const text = `${b.title} — earn ${formatTaka(b.reward_per_view)} per view: ${b.link}`
    try {
      if (navigator.share) {
        await navigator.share({ title: b.title, text, url: b.link })
        return
      }
      await navigator.clipboard.writeText(text)
      setMsg('Link copied to clipboard.')
    } catch {
      // User cancelled the share sheet — not an error.
    }
  }

  const watchBoost = (b: Boost) => {
    window.open(b.link, '_blank', 'noopener,noreferrer')
    setWatching({ boostId: b.id, secondsLeft: Number(b.required_watch_seconds) })
  }

  const claimBoost = async (b: Boost) => {
    if (!user) return
    setError('')
    setMsg('')
    setBusyId(b.id)
    const { error: e } = await supabase.from('boost_claims').insert({
      id: `claim-${b.id}-${user.id}`,
      boost_id: b.id,
      user_id: user.id,
      reward: Number(b.reward_per_view),
      status: 'pending',
    })
    setBusyId('')
    if (e) {
      if (e.code === '23505') setError('You have already claimed this boost.')
      else setError(e.message)
      return
    }
    setClaimedBoosts((prev) => new Set(prev).add(b.id))
    setWatching(null)
    setMsg('Claim submitted. The admin will review it — approved claims are paid to your wallet.')
  }

  const publishTask = async (t: Task) => {
    setError('')
    setBusyId(t.id)
    const { error: e } = await supabase.from('tasks').update({ status: 'active' }).eq('id', t.id)
    setBusyId('')
    if (e) {
      setError(e.message)
      return
    }
    setMyTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, status: 'active' } : x)))
    setTasks((prev) => [...prev, { ...t, status: 'active' }])
    setMsg('Task published.')
  }

  const cancelBoost = async (b: Boost) => {
    setError('')
    setBusyId(b.id)
    const { error: e } = await supabase.from('boosts').delete().eq('id', b.id).eq('status', 'pending')
    setBusyId('')
    if (e) {
      setError(e.message)
      return
    }
    setMyBoosts((prev) => prev.filter((x) => x.id !== b.id))
    setMsg('Boost cancelled.')
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'all', label: 'All links' },
    { key: 'tasks', label: 'Tasks' },
    { key: 'boosts', label: 'Boosts' },
    { key: 'submissions', label: 'My submissions' },
  ]

  return (
    <div className="page">
      <PageHead title="Tasks & boosts" sub={publisher ? 'Create tasks, boost links, see completions.' : 'Complete tasks, watch boosted links, earn Taka.'} />

      <div className="hero-strip">
        <span className="png-tile png-tile-md">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-trophy.png" alt="Gold trophy" />
        </span>
        <div className="hero-strip-info">
          <h2>{publisher ? '📢 Publish & boost' : '🎯 Earn Taka with tasks'}</h2>
          <p>{publisher ? 'Workers complete your tasks and watch your links 🚀' : 'Complete tasks and watch boosted links — rewards go straight to your wallet 🏆'}</p>
        </div>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      {publisher ? (
        <Link to="/create-task">
          <Button tone="gold" block>
            + Create a task or boost a link
          </Button>
        </Link>
      ) : null}

      {!publisher ? (
      <div className="tabs mt">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`tab${tab === t.key ? ' active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      ) : null}

      {!publisher ? (
        tab === 'submissions' ? (
        <Card>
          <h3>📬 My submissions</h3>
          {mySubs.length === 0 ? (
            <EmptyState title="📭 No submissions yet" body="Start a task and submit your proof — it will appear here." />
          ) : (
            mySubs.map((s) => (
              <div key={s.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">{subTaskTitles[s.task_id] ?? 'Task'}</div>
                  <div className="list-row-sub">{formatDate(s.created_at)}</div>
                </div>
                {statusBadge(s.status)}
              </div>
            ))
          )}
        </Card>
      ) : feed.length === 0 ? (
        <Card>
          <EmptyState
            title="🌵 Nothing here yet"
            body="No active tasks or boosts right now. Check back soon, or create one yourself."
          />
        </Card>
      ) : (
        feed.map((item) =>
          item.kind === 'task' ? (
            <Card key={`task-${item.task.id}`} className="mt">
              <div className="list-row">
                <span className="list-row-ico">
                  <Icon3D icon={ListChecks} tone="navy" size="sm" />
                </span>
                <div className="list-row-main">
                  <div className="list-row-title">{item.task.title}</div>
                  <div className="list-row-sub">
                    {TASK_LABELS[item.task.type ?? ''] ?? item.task.type ?? 'Task'}
                    {item.task.country ? ` · ${item.task.country}` : ''}
                  </div>
                  <div className="list-row-sub">
                    {item.task.proxy ? <Badge tone="gold">Proxy allowed</Badge> : null}
                  </div>
                </div>
                <span className="list-row-amount">{formatTaka(item.task.reward)}</span>
              </div>
              <div className="row-actions mt">
                <Link to={`/tasks/${item.task.id}`}>
                  <Button tone="navy" className="btn-sm">
                    View task
                  </Button>
                </Link>
              </div>
            </Card>
          ) : (
            <Card key={`boost-${item.boost.id}`} className="mt">
              <div className="list-row">
                <span className="list-row-ico">
                  <Icon3D icon={Zap} tone="gold" size="sm" />
                </span>
                <div className="list-row-main">
                  <div className="list-row-title">{item.boost.title}</div>
                  <div className="list-row-sub">
                    {item.boost.platform} · {formatTaka(item.boost.reward_per_view)} per view ·{' '}
                    {Math.max(0, Number(item.boost.total_views) - Number(item.boost.completed_views))} views left · watch{' '}
                    {Number(item.boost.required_watch_seconds)}s
                  </div>
                </div>
                <Badge tone="blue">Boost</Badge>
              </div>
              <div className="row-actions mt">
                <Button tone="ghost" className="btn-sm" onClick={() => void shareBoost(item.boost)}>
                  Share
                </Button>
                {item.boost.user_id === user?.id ? (
                  <Badge tone="grey">Your boost</Badge>
                ) : claimedBoosts.has(item.boost.id) ? (
                  <Badge tone="gold">Claimed — pending review</Badge>
                ) : watching?.boostId === item.boost.id && watching.secondsLeft > 0 ? (
                  <Button tone="navy" className="btn-sm" disabled>
                    Watch… {watching.secondsLeft}s left
                  </Button>
                ) : watching?.boostId === item.boost.id ? (
                  <Button
                    tone="green"
                    className="btn-sm"
                    disabled={busyId === item.boost.id}
                    onClick={() => void claimBoost(item.boost)}
                  >
                    Claim {formatTaka(item.boost.reward_per_view)}
                  </Button>
                ) : (
                  <Button tone="gold" className="btn-sm" onClick={() => watchBoost(item.boost)}>
                    Watch &amp; earn
                  </Button>
                )}
              </div>
            </Card>
          ),
        )
        )
      ) : null}

      {publisher ? (
      <Card className="mt">
        <h3>📋 My tasks</h3>
        {myTasks.length === 0 ? (
          <EmptyState title="📝 You have not created any tasks" body="Create one from the button above." />
        ) : (
          myTasks.map((t) => (
            <div key={t.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">{t.title}</div>
                <div className="list-row-sub">
                  {formatTaka(t.reward)} per completion · {formatDate(t.created_at)}
                </div>
                <div className="list-row-sub">
                  ✅ {taskSubs[t.id]?.approved ?? 0} completed · 📬 {taskSubs[t.id]?.total ?? 0} submissions
                </div>
              </div>
              {statusBadge(t.status)}
              {t.status === 'draft' ? (
                <Button
                  tone="green"
                  className="btn-sm"
                  disabled={busyId === t.id}
                  onClick={() => void publishTask(t)}
                >
                  Publish
                </Button>
              ) : (
                <Link to={`/tasks/${t.id}`}>
                  <Button tone="ghost" className="btn-sm">
                    View
                  </Button>
                </Link>
              )}
            </div>
          ))
        )}
      </Card>
      ) : null}

      {publisher ? (
      <Card className="mt">
        <h3>🚀 My boosts</h3>
        {myBoosts.length === 0 ? (
          <EmptyState title="🚀 You have not created any boosts" body="Boosts are created from the create-task page." />
        ) : (
          myBoosts.map((b) => (
            <div key={b.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">{b.title}</div>
                <div className="list-row-sub">
                  {b.platform} · {formatTaka(b.reward_per_view)}/view · {Number(b.completed_views)}/
                  {Number(b.total_views)} views · {Math.max(0, Number(b.total_views) - Number(b.completed_views))} left
                </div>
                <div className="list-row-sub">
                  💸 Spent {formatTaka(b.spent)} of {formatTaka(b.total_cost)} · {formatDate(b.created_at)}
                </div>
              </div>
              {statusBadge(b.status)}
              {b.status === 'pending' ? (
                <Button
                  tone="danger"
                  className="btn-sm"
                  disabled={busyId === b.id}
                  onClick={() => void cancelBoost(b)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ))
        )}
      </Card>
      ) : null}

      {!publisher && tab !== 'submissions' ? (
        <Card className="mt">
          <h3>📬 My submissions</h3>
          {mySubs.length === 0 ? (
            <EmptyState title="📭 No submissions yet" body="Start a task and submit your proof — it will appear here." />
          ) : (
            mySubs.map((s) => (
              <div key={s.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">{subTaskTitles[s.task_id] ?? 'Task'}</div>
                  <div className="list-row-sub">{formatDate(s.created_at)}</div>
                </div>
                {statusBadge(s.status)}
              </div>
            ))
          )}
        </Card>
      ) : null}
    </div>
  )
}
