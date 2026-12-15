// ---------------------------------------------------------------------------
// TasksPage — clean task tiles. Worker: task feed + My history
// (mobile: no Tasks tab, My history tool button like Videos).
// Publisher: create task entry + My tasks with completions.
// (Boost sections removed from this page at the owner's request,
// 2026-12-12 — boost data still exists for Home analytics.)
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { useLiveTick } from '../lib/liveSync'
import { Link } from 'react-router-dom'
import { ArrowDownNarrowWide, ArrowUpNarrowWide, Check, ChevronDown, ClipboardList, Clock3, Globe, History, Inbox, ListChecks, Pencil, Rocket, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import type { Task, TaskSubmission } from '../lib/types'
import { ActionBadges, PlatformIcon, VpnBadge } from '../components/VideoCampaigns'
import { ProofThumbs } from '../components/ProofImageViewer'
import {
  Button,
  Card,
  ConfirmSheet,
  EmptyState,
  formatDate,
  formatTaka,
  Field,
  Icon3D,
  Notice,
  SelectInput,
  TextArea,
  TextInput,
  Spinner,
  statusBadge,
} from '../components/ui'
import { COUNTRIES, CreateTaskForm, TASK_TYPES } from './CreateTaskPage'
import { CampaignImagePicker } from '../components/CampaignImagePicker'
import type { CampaignImageState } from '../components/CampaignImagePicker'
import { deleteCampaignImage, uploadCampaignImage } from '../lib/campaignImage'

type Tab = 'tasks' | 'submissions'

const TASK_LABELS: Record<string, string> = Object.fromEntries(
  TASK_TYPES.map((t) => [t.value, t.label]),
)

const KNOWN_PLATFORMS = [
  'YouTube',
  'Facebook',
  'TikTok',
  'Instagram',
  'X (Twitter)',
  'Telegram',
  'WhatsApp',
  'Snapchat',
  'LinkedIn',
  'Pinterest',
  'Reddit',
  'Threads',
  'Discord',
  'Twitch',
  'Bluesky',
  'Website',
  'Other',
]

function matchPlatform(raw: string | null | undefined): string | null {
  if (!raw) return null
  const lower = raw.trim().toLowerCase()
  return (
    KNOWN_PLATFORMS.find(
      (p) => p.toLowerCase() === lower || p.toLowerCase().startsWith(lower),
    ) ?? null
  )
}

export function TasksPage() {
  const { user, mode } = useAuth()
  const { features } = useAppConfig()
  const publisher = mode === 'publisher' && features.publisherMode
  const [tab, setTab] = useState<Tab>('tasks')
  const [tasks, setTasks] = useState<Task[]>([])
  const [myTasks, setMyTasks] = useState<Task[]>([])
  const [mySubs, setMySubs] = useState<TaskSubmission[]>([])
  const [subTaskTitles, setSubTaskTitles] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busyId, setBusyId] = useState('')
  const [editingId, setEditingId] = useState('')
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [taskSubs, setTaskSubs] = useState<Record<string, { total: number; approved: number }>>({})
  const [reviewSubs, setReviewSubs] = useState<TaskSubmission[]>([])
  const [feedSubs, setFeedSubs] = useState<Record<string, { total: number; approved: number }>>({})
  const [historyOpen, setHistoryOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [platformPickerOpen, setPlatformPickerOpen] = useState(false)
  const [history, setHistory] = useState<{ id: string; title: string; platform: string; reward: number; status: string; created_at: string }[]>([])
  const [category, setCategory] = useState('All')
  const [sort, setSort] = useState<'old' | 'new' | 'reward-high' | 'reward-low'>('old')

  const load = async () => {
    if (!user) return
    const [tRes, mtRes, sRes] = await Promise.all([
      supabase.from('tasks').select('*').eq('status', 'active').order('created_at', { ascending: false }),
      supabase.from('tasks').select('*').eq('created_by', user.id).order('created_at', { ascending: false }),
      supabase.from('task_submissions').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
    ])
    // Own tasks never show as earnable tasks to self.
    const feed = ((tRes.data ?? []) as Task[]).filter((t) => t.created_by !== user.id)
    setTasks(feed)
    if (feed.length > 0) {
      const { data: feedRows } = await supabase
        .from('task_submissions')
        .select('task_id, status')
        .in('task_id', feed.map((t) => t.id))
      const counts: Record<string, { total: number; approved: number }> = {}
      for (const r of (feedRows ?? []) as { task_id: string; status: string }[]) {
        const c = counts[r.task_id] ?? { total: 0, approved: 0 }
        c.total += 1
        if (r.status === 'approved') c.approved += 1
        counts[r.task_id] = c
      }
      setFeedSubs(counts)
    }
    // Deleted tasks are gone from My tasks (row stays server-side
    // only for transaction history).
    const mine = ((mtRes.data ?? []) as Task[]).filter((t) => t.status !== 'deleted')
    setMyTasks(mine)
    if (mine.length > 0) {
      const { data: subRows } = await supabase
        .from('task_submissions')
        .select('*')
        .in('task_id', mine.map((t) => t.id))
        .order('created_at', { ascending: false })
      setReviewSubs((subRows ?? []) as TaskSubmission[])
      const counts: Record<string, { total: number; approved: number }> = {}
      for (const r of (subRows ?? []) as { task_id: string; status: string }[]) {
        const c = counts[r.task_id] ?? { total: 0, approved: 0 }
        c.total += 1
        if (r.status === 'approved') c.approved += 1
        counts[r.task_id] = c
      }
      setTaskSubs(counts)
    }
    const subs = (sRes.data ?? []) as TaskSubmission[]
    setMySubs(subs)
    // My history (William 2026-12-15): ONLY general task history here —
    // video task history stays on the Videos page.
    const taskIds = [...new Set(subs.map((x) => x.task_id))]
    const taskTitleRes = taskIds.length
      ? await supabase.from('tasks').select('id, title, platform, reward').in('id', taskIds)
      : { data: [] as { id: string; title: string; platform: string; reward: number }[] }
    const taskMap = new Map(((taskTitleRes.data ?? []) as { id: string; title: string; platform: string; reward: number }[]).map((t) => [t.id, t]))
    const map: Record<string, string> = {}
    for (const t of taskMap.values()) map[t.id] = t.title
    setSubTaskTitles(map)
    setHistory(subs.map((x) => ({
      id: `t-${x.id}`, title: taskMap.get(x.task_id)?.title ?? 'Task',
      platform: taskMap.get(x.task_id)?.platform ?? 'Task',
      reward: Number(taskMap.get(x.task_id)?.reward ?? 0), status: x.status, created_at: x.created_at,
    })).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)))
    setLoading(false)
  }

  useEffect(() => {
    if (!historyOpen && !platformPickerOpen && !sortOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setHistoryOpen(false); setPlatformPickerOpen(false); setSortOpen(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [historyOpen, platformPickerOpen, sortOpen])

  const liveTick = useLiveTick()
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, liveTick])

  // Feature flag from GitHub app-config.json.
  if (!features.tasks) {
    return (
      <div className="page">
        <Card>
          <EmptyState
            title="Coming soon"
            body="Tasks are not available right now. Please check back later."
          />
        </Card>
      </div>
    )
  }

  if (loading) return <Spinner />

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
    setMsg('Task published.')
  }

  const reviewSubmission = async (sub: TaskSubmission, approve: boolean) => {
    setError(''); setMsg(''); setBusyId(sub.id)
    if (approve) {
      const paths = [...(sub.proof_urls ?? []), ...(sub.proof_url ? [sub.proof_url] : [])]
        .map((u) => {
          const marker = '/proof-images/'
          const i = u.indexOf(marker)
          return i < 0 ? null : decodeURIComponent(u.slice(i + marker.length).split('?')[0])
        })
        .filter((x): x is string => Boolean(x))
      if (paths.length > 0) await supabase.storage.from('proof-images').remove(paths)
    }
    const { data, error: e } = await supabase.rpc(
      approve ? 'approve_task_submission' : 'reject_task_submission',
      { p_submission_id: sub.id },
    )
    setBusyId('')
    const res = data as { ok?: boolean; reason?: string } | null
    if (e || !res?.ok) {
      setError(
        res?.reason === 'insufficient_deposit_balance'
          ? 'Not enough Deposit balance to approve. Deposit first, then approve.'
          : res?.reason === 'task_full'
            ? 'This task is already full — this submission cannot be approved.'
          : e?.message?.includes('approve_task_submission') || e?.message?.includes('reject_task_submission')
            ? 'Task approval is not active yet — migration 0034 must be run first.'
            : e?.message ?? 'Could not review this submission.',
      )
      return
    }
    setMsg(approve ? 'Approved — reward paid to the worker.' : 'Submission rejected.')
    void load()
  }

  const deleteTask = async () => {
    if (!deleting) return
    setError(''); setMsg(''); setDeleteBusy(true)
    const { data, error: e } = await supabase.rpc('delete_task', { p_task_id: deleting.id })
    setDeleteBusy(false)
    const res = data as { ok?: boolean; reason?: string; pending_count?: number } | null
    if (e || !res?.ok) {
      setDeleting(null)
      setError(
        res?.reason === 'pending_submissions'
          ? `This task has ${res.pending_count ?? 0} pending submission(s). Approve or reject them first, then delete.`
          : e?.message?.includes('delete_task') || e?.message?.includes('schema cache')
            ? 'Delete is not active yet — migrations 0040 + 0041 must be run first.'
            : e?.message ?? 'Could not delete this task.',
      )
      return
    }
    if (deleting.image_url) void deleteCampaignImage(deleting.image_url)
    setDeleting(null)
    setMsg('Task deleted.')
    void load()
  }

  const categories = ['All', ...new Set(tasks.map((t) => matchPlatform(t.platform) ?? t.platform).filter(Boolean) as string[])]
  const visibleTasks = tasks
    .filter((t) => category === 'All' || (matchPlatform(t.platform) ?? t.platform) === category)
    .slice()
    .sort((a, b) => {
      const olderFirst = +new Date(a.created_at) - +new Date(b.created_at)
      if (sort === 'reward-high') return (Number(b.reward) - Number(a.reward)) || olderFirst
      if (sort === 'reward-low') return (Number(a.reward) - Number(b.reward)) || olderFirst
      if (sort === 'old') return olderFirst
      return +new Date(b.created_at) - +new Date(a.created_at)
    })

  const submissionsCard = (
    <Card className="mt tasks-submissions-card">
      <h3 className="h-ico"><Icon3D icon={History} tone="violet" size="sm" /> My history ({mySubs.length})</h3>
      {mySubs.length === 0 ? (
        <EmptyState title="No submissions yet" body="Start a task and submit your proof — it will appear here." />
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
  )

  return (
    <div className="page tasks-page">


      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      {publisher ? (
        <>
          <CreateTaskForm onCreated={() => void load()} />

          <Card className="mt">
            <h3 className="h-ico"><Icon3D icon={ClipboardList} tone="violet" size="sm" /> My tasks ({myTasks.length})</h3>
            {myTasks.length === 0 ? (
              <EmptyState title="You have not created any tasks" body="Create your first task above." />
            ) : (
              myTasks.map((t) => {
                const platform = matchPlatform(t.platform)
                return (
                  <div key={t.id} className="campaign-card task-tile">
                    <div className="campaign-card-head">
                      {platform ? (
                        <span className="vc-tile-platform">
                          <PlatformIcon platform={platform} size="lg" />
                        </span>
                      ) : (
                        <span className="list-row-ico">
                          <Icon3D icon={ListChecks} tone="navy" size="sm" />
                        </span>
                      )}
                      <div className="list-row-main">
                        <div className="list-row-title">{t.title}</div>
                        <div className="list-row-sub">
                          {TASK_LABELS[t.type ?? ''] ?? t.type ?? 'Task'} · {formatTaka(t.reward)} per
                          completion · {formatDate(t.created_at)}
                        </div>
                        <div className="list-row-sub">
                           {taskSubs[t.id]?.approved ?? 0}{t.quantity ? ` OF ${t.quantity}` : ''} completed ·  {taskSubs[t.id]?.total ?? 0}{' '}
                          submissions{t.proof_images ? ` · ${t.proof_images} proof image${t.proof_images === 1 ? '' : 's'}` : ''}
                        </div>
                        <div className="vc-job-chips">
                          <VpnBadge required={t.vpn_required} note={t.vpn_note} />
                          <ActionBadges actions={t.required_actions} />
                        </div>
                      </div>
                      {statusBadge(t.status)}
                    </div>
                    <div className="row-actions">
                      <Button tone="ghost" className="btn-sm" onClick={() => setEditingId(editingId === t.id ? '' : t.id)}>
                        <Pencil size={14} className="inline-ico" /> {editingId === t.id ? 'Close edit' : 'Edit & republish'}
                      </Button>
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
                      <Button tone="danger" className="btn-sm" onClick={() => setDeleting(t)}>
                        <Trash2 size={14} className="inline-ico" /> Delete
                      </Button>
                    </div>
                    {editingId === t.id ? (
                      <TaskEditPanel task={t}
                        onDone={(message, updated) => {
                          setEditingId('')
                          setMsg(message)
                          setMyTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...updated } : x)))
                        }}
                        onError={setError} />
                    ) : null}
                  </div>
                )
              })
            )}
          </Card>

          <Card className="mt">
            <h3 className="h-ico"><Icon3D icon={Inbox} tone="blue" size="sm" /> Review submissions ({reviewSubs.filter((x) => x.status === 'pending').length} pending)</h3>
            {reviewSubs.length === 0 ? (
              <EmptyState title="No submissions yet" body="Worker proof for your tasks will appear here. Workers are paid only after you approve." />
            ) : (
              reviewSubs.map((sub) => (
                <div key={sub.id} className="list-row">
                  <div className="list-row-main">
                    <div className="list-row-title">{myTasks.find((t) => t.id === sub.task_id)?.title ?? 'Task'}</div>
                    <div className="list-row-sub">
                      {formatDate(sub.created_at)}
                      {sub.proof_url && !(sub.proof_urls?.length) ? <> · <a href={sub.proof_url} target="_blank" rel="noreferrer">View proof</a></> : null}
                    </div>
                    {sub.proof_urls?.length ? <ProofThumbs urls={sub.proof_urls} /> : null}
                  </div>
                  {sub.status === 'pending' ? (
                    <div className="row-actions">
                      <Button tone="green" className="btn-sm" disabled={busyId === sub.id} onClick={() => void reviewSubmission(sub, true)}>Approve &amp; pay</Button>
                      <Button tone="danger" className="btn-sm" disabled={busyId === sub.id} onClick={() => void reviewSubmission(sub, false)}>Reject</Button>
                    </div>
                  ) : statusBadge(sub.status)}
                </div>
              ))
            )}
          </Card>
        </>
      ) : (
        <>
          {/* Mobile: All platforms popup like Videos (Website included,
              William 2026-12-15) + My history beside it (general tasks
              only). Desktop keeps tabs + category select unchanged. */}
          <div className="tasks-mobile-tools mt">
            <button
              type="button"
              className="vc-platform-picker-btn tasks-platform-picker-btn"
              onClick={() => setPlatformPickerOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={platformPickerOpen}
              aria-label={`Platform: ${category === 'All' ? 'All platforms' : category}. Tap to choose a platform`}
            >
              <span className="vc-platform-picker-icon">
                {category === 'All'
                  ? <Globe size={20} strokeWidth={2.4} />
                  : <PlatformIcon platform={category} size="md" />}
              </span>
              <span className="vc-platform-picker-text">
                <b>{category === 'All' ? 'All platforms' : category}</b>
                <small>{visibleTasks.length} {visibleTasks.length === 1 ? 'task' : 'tasks'}</small>
              </span>
              <ChevronDown size={20} strokeWidth={2.6} className="vc-platform-picker-chev" />
            </button>
            <div className="tasks-sort-history-tools">
              <button type="button" className="vc-tool-btn" onClick={() => setSortOpen(true)} aria-haspopup="dialog" aria-expanded={sortOpen}>
                <span className="vc-tool-icon vc-tool-icon-sort">{sort === 'reward-low' ? <ArrowUpNarrowWide size={17} strokeWidth={2.5} /> : sort === 'new' ? <Clock3 size={17} strokeWidth={2.5} /> : <ArrowDownNarrowWide size={17} strokeWidth={2.5} />}</span>
                <span className="vc-tool-text"><b>{sort === 'reward-high' ? 'High to low' : sort === 'reward-low' ? 'Low to high' : sort === 'new' ? 'Newest first' : 'Sort'}</b><small>{sort === 'old' ? 'Reward' : 'Sort'}</small></span>
                <ChevronDown size={16} strokeWidth={2.6} className="vc-tool-chev" />
              </button>
              <button type="button" className="vc-tool-btn" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog" aria-expanded={historyOpen}>
                <span className="vc-tool-icon vc-tool-icon-history"><History size={17} strokeWidth={2.5} /></span>
                <span className="vc-tool-text"><b>My history</b><small>{history.filter((h) => h.status === 'pending').length} pending · {history.filter((h) => h.status === 'approved').length} paid</small></span>
                <ChevronDown size={16} strokeWidth={2.6} className="vc-tool-chev" />
              </button>
            </div>
          </div>
          <div className="tabs mt tasks-tabs-desktop">
            <button
              type="button"
              className={`tab${tab === 'tasks' ? ' active' : ''}`}
              onClick={() => setTab('tasks')}
            >
               Tasks
            </button>
            <button
              type="button"
              className={`tab${tab === 'submissions' ? ' active' : ''}`}
              onClick={() => setTab('submissions')}
            >
               My history
            </button>
          </div>

          {tab === 'tasks' ? (
            <div className="job-toolbar tasks-toolbar">
              <label className="tasks-category-label">
                Category
                <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Select category">
                  {categories.map((c) => <option key={c} value={c}>{c === 'All' ? 'All categories' : c}</option>)}
                </select>
              </label>
              <label>
                Sort
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort jobs">
                  <option value="old" hidden>Sort</option>
                  <option value="new">Newest first</option>
                  <option value="reward-high">Reward: high to low</option>
                  <option value="reward-low">Reward: low to high</option>
                </select>
              </label>
            </div>
          ) : null}

          {tab === 'submissions' ? (
            submissionsCard
          ) : visibleTasks.length === 0 ? (
            <Card>
              <EmptyState
                title={category === 'All' ? 'No tasks right now' : `No ${category} tasks`}
                body={category === 'All'
                  ? 'No active tasks at the moment. Check back soon — new tasks arrive often.'
                  : 'No tasks on this platform right now — try All platforms.'}
              />
            </Card>
          ) : (
            visibleTasks.map((t) => {
              const platform = matchPlatform(t.platform)
              const mine = mySubs.find((s) => s.task_id === t.id)
              return (
                <Card key={t.id} className="mt task-tile-card job-row">
                  <div className="campaign-card-head">
                    {platform ? (
                      <span className="vc-tile-platform">
                        <PlatformIcon platform={platform} size="lg" />
                      </span>
                    ) : (
                      <span className="list-row-ico">
                        <Icon3D icon={ListChecks} tone="navy" size="sm" />
                      </span>
                    )}
                    <div className="list-row-main">
                      <div className="list-row-title">
                        {t.title}
                      </div>
                      <div className="list-row-sub">
                        {TASK_LABELS[t.type ?? ''] ?? t.type ?? 'Task'}
                        {platform ? ` · ${platform}` : t.platform ? ` · ${t.platform}` : ''}
                        {t.country ? ` · ${t.country}` : ''}
                      </div>
                      <div className="vc-job-chips">
                        <VpnBadge required={t.vpn_required ?? t.proxy} note={t.vpn_note} />
                        <ActionBadges actions={t.required_actions} />
                      </div>
                    </div>
                    <span className="list-row-amount task-reward">{formatTaka(t.reward)}</span>
                  </div>
                  <div className="job-progress">
                    <span>{feedSubs[t.id]?.approved ?? 0}{t.quantity ? ` OF ${t.quantity}` : ''} completed{t.quantity ? ` · ${Math.max(0, t.quantity - (feedSubs[t.id]?.approved ?? 0))} slots left` : ''}</span>
                    <div className="job-progress-bar">
                      <div
                        className="job-progress-fill"
                        style={{ width: `${feedSubs[t.id]?.total ? Math.round(((feedSubs[t.id]?.approved ?? 0) / (feedSubs[t.id]?.total ?? 1)) * 100) : 0}%` }}
                      />
                    </div>
                  </div>
                  <div className="row-actions mt">
                    {mine ? (
                      <span className="small vc-my-status">
                        Your submission: {statusBadge(mine.status)}
                      </span>
                    ) : null}
                    <Link to={`/tasks/${t.id}`}>
                      <Button tone="navy" className="btn-sm">
                        View task
                      </Button>
                    </Link>
                  </div>
                </Card>
              )
            })
          )}

        </>
      )}

      {platformPickerOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setPlatformPickerOpen(false)}>
          <div className="sheet vc-platform-sheet" role="dialog" aria-modal="true" aria-label="Select platform" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>Select platform</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setPlatformPickerOpen(false)}><X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="vc-platform-grid">
              <button type="button" className={`vc-platform-tile${category === 'All' ? ' selected' : ''}`} onClick={() => { setCategory('All'); setPlatformPickerOpen(false) }}>
                <span className="vc-platform-tile-icon vc-platform-tile-all"><Globe size={24} strokeWidth={2.3} /></span>
                <span className="vc-platform-tile-name">All platforms</span>
                <span className="vc-platform-tile-count">{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
                {category === 'All' ? <span className="vc-platform-tile-check"><Check size={13} strokeWidth={3.2} /></span> : null}
              </button>
              {KNOWN_PLATFORMS.map((name) => {
                const count = tasks.filter((t) => (matchPlatform(t.platform) ?? t.platform) === name).length
                const selected = category === name
                return (
                  <button key={name} type="button" className={`vc-platform-tile${selected ? ' selected' : ''}`} onClick={() => { setCategory(name); setPlatformPickerOpen(false) }}>
                    <span className="vc-platform-tile-icon"><PlatformIcon platform={name} size="lg" /></span>
                    <span className="vc-platform-tile-name">{name}</span>
                    <span className="vc-platform-tile-count">{count} {count === 1 ? 'task' : 'tasks'}</span>
                    {selected ? <span className="vc-platform-tile-check"><Check size={13} strokeWidth={3.2} /></span> : null}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}

      {sortOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setSortOpen(false)}>
          <div className="sheet vc-platform-sheet vc-sort-sheet" role="dialog" aria-modal="true" aria-label="Sort tasks" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>Sort tasks</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setSortOpen(false)}><X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="vc-sort-list">
              {([
                { value: 'reward-high', label: 'Reward: high to low', hint: 'Biggest reward first', icon: ArrowDownNarrowWide, tone: 'green' },
                { value: 'reward-low', label: 'Reward: low to high', hint: 'Smallest reward first', icon: ArrowUpNarrowWide, tone: 'amber' },
                { value: 'new', label: 'Newest first', hint: 'Latest tasks on top', icon: Clock3, tone: 'blue' },
              ] as const).map((o) => (
                <button key={o.value} type="button" aria-pressed={sort === o.value}
                  className={`vc-sort-option${sort === o.value ? ' selected' : ''}`}
                  onClick={() => { setSort(o.value); setSortOpen(false) }}>
                  <Icon3D icon={o.icon} tone={o.tone} size="md" />
                  <span className="vc-sort-option-text"><b>{o.label}</b><small>{o.hint}</small></span>
                  {sort === o.value ? <span className="vc-platform-tile-check vc-sort-check"><Check size={13} strokeWidth={3.2} /></span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {historyOpen ? (
        <div className="sheet-overlay vc-platform-overlay" role="presentation" onClick={() => setHistoryOpen(false)}>
          <div className="sheet vc-platform-sheet vc-history-sheet" role="dialog" aria-modal="true" aria-label="My task history" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><h3>My history</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setHistoryOpen(false)}><X size={17} strokeWidth={2.6} /></button>
            </div>
            <div className="vc-history-summary">
              <span className="vc-history-chip paid"><Check size={13} strokeWidth={3} /> Paid {formatTaka(history.filter((h) => h.status === 'approved').reduce((a, h) => a + h.reward, 0))}</span>
              <span className="vc-history-chip pending"><Clock3 size={13} strokeWidth={2.8} /> Pending {formatTaka(history.filter((h) => h.status === 'pending').reduce((a, h) => a + h.reward, 0))}</span>
              <span className="vc-history-chip"><History size={13} strokeWidth={2.8} /> {history.length} tasks</span>
            </div>
            {history.length === 0 ? (
              <EmptyState title="No history yet" body="Complete a task and it will show here — paid and pending." />
            ) : (
              <div className="vc-history-list">
                {history.map((h) => (
                  <div key={h.id} className="vc-history-row">
                    <span className="vc-history-logo"><PlatformIcon platform={matchPlatform(h.platform) ?? 'Other'} size="md" /></span>
                    <span className="vc-history-main">
                      <b>{h.title}</b>
                      <small>{h.platform} · {formatDate(h.created_at)}</small>
                    </span>
                    <span className="vc-history-side">
                      <b className={h.status === 'approved' ? 'vc-history-paid' : ''}>{h.status === 'approved' ? '+' : ''}{formatTaka(h.reward)}</b>
                      {statusBadge(h.status === 'approved' ? 'paid' : h.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {deleting ? (
        <ConfirmSheet
          title="Delete this task?"
          confirmLabel="Delete task"
          busy={deleteBusy}
          onClose={() => setDeleting(null)}
          onConfirm={() => void deleteTask()}
          body={(
            <>
              <p><strong>{deleting.title}</strong> will be removed for workers. This cannot be undone.</p>
              <p>
                {taskSubs[deleting.id]?.approved ?? 0} completed · {taskSubs[deleting.id]?.total ?? 0} submissions
                {reviewSubs.some((s) => s.task_id === deleting.id && s.status === 'pending')
                  ? ' — pending submissions must be approved or rejected first.'
                  : '.'}
              </p>
            </>
          )}
        />
      ) : null}
    </div>
  )
}


function platformForTaskType(type: string): string {
  if (type.startsWith('youtube_')) return 'YouTube'
  if (type.startsWith('facebook_')) return 'Facebook'
  if (type.startsWith('tiktok_')) return 'TikTok'
  if (type.startsWith('instagram_')) return 'Instagram'
  if (type.startsWith('telegram_')) return 'Telegram'
  if (type.startsWith('website_')) return 'Website'
  return 'General'
}

function TaskEditPanel({ task, onDone, onError }: {
  task: Task
  onDone: (message: string, updated: Partial<Task>) => void
  onError: (message: string) => void
}) {
  const [title, setTitle] = useState(task.title)
  const [description, setDescription] = useState(task.description ?? '')
  const [type, setType] = useState(task.type ?? 'other')
  const [link, setLink] = useState(task.url ?? '')
  const [reward, setReward] = useState(String(task.reward ?? ''))
  const [country, setCountry] = useState(task.country ?? 'Any country')
  const [proxy, setProxy] = useState(!!task.proxy)
  const [proofImages, setProofImages] = useState(task.proof_images ?? 1)
  const [quantity, setQuantity] = useState(task.quantity ? String(task.quantity) : '')
  const [vpnRequired, setVpnRequired] = useState(!!task.vpn_required)
  const [vpnNote, setVpnNote] = useState(task.vpn_note ?? '')
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })
  const [busy, setBusy] = useState(false)
  const { user } = useAuth()

  const save = async () => {
    const rewardNum = Number(reward)
    if (!title.trim()) return onError('Enter a title.')
    if (!Number.isFinite(rewardNum) || rewardNum <= 0 || rewardNum > 100000) return onError('Reward must be more than 0 and at most 100,000 Tk.')
    if (link.trim() && !link.trim().startsWith('http')) return onError('Link must start with http:// or https://')
    setBusy(true)
    let newImageUrl: string | null = null
    if (imageState.file && user) {
      try {
        newImageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (e) {
        setBusy(false)
        return onError(e instanceof Error ? e.message : 'Image upload failed.')
      }
    }
    const { data, error } = await supabase.rpc('update_own_task', {
      p_task_id: task.id,
      p_title: title.trim(),
      p_description: description.trim(),
      p_type: type,
      p_platform: platformForTaskType(type),
      p_url: link.trim(),
      p_reward: rewardNum,
      p_country: country === 'Any country' ? '' : country,
      p_proxy: proxy,
      p_publish: true,
      p_image_url: newImageUrl ?? (imageState.removed ? '' : null),
      p_actions: task.required_actions ?? [],
      p_proof_images: Math.min(5, Math.max(1, proofImages || 1)),
      p_quantity: Math.floor(Number(quantity) || 0) >= 1 ? Math.floor(Number(quantity)) : null,
      p_vpn_required: vpnRequired,
      p_vpn_note: vpnRequired ? vpnNote.trim() : '',
    })
    setBusy(false)
    if (error) {
      if (newImageUrl) await deleteCampaignImage(newImageUrl)
      return onError(/p_image_url/i.test(error.message)
        ? 'Task image is not active yet — migration 0028 must be run first.'
        : /update_own_task|schema cache|function/i.test(error.message)
          ? 'Edit is not active yet — migration 0027 must be run first.' : error.message)
    }
    const result = data as { ok?: boolean; reason?: string } | null
    if (!result?.ok) {
      if (newImageUrl) await deleteCampaignImage(newImageUrl)
      return onError(`Could not save (${result?.reason ?? 'unknown error'}).`)
    }
    if ((newImageUrl || imageState.removed) && task.image_url) {
      await deleteCampaignImage(task.image_url)
    }
    onDone('Task updated and republished — workers see the new version now.', {
      title: title.trim(), description: description.trim(), type,
      platform: platformForTaskType(type), url: link.trim() || null,
      reward: rewardNum, country: country === 'Any country' ? null : country,
      proxy, status: 'active',
      proof_images: Math.min(5, Math.max(1, proofImages || 1)),
      quantity: Math.floor(Number(quantity) || 0) >= 1 ? Math.floor(Number(quantity)) : task.quantity ?? null,
      vpn_required: vpnRequired, vpn_note: vpnRequired ? vpnNote.trim() : '',
      image_url: newImageUrl ?? (imageState.removed ? null : task.image_url ?? null),
    })
  }

  return (
    <div className="vc-edit-panel">
      <Field label="Title"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></Field>
      <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} /></Field>
      <CampaignImagePicker currentUrl={task.image_url} state={imageState} onChange={setImageState} label="Task image (optional)" />
      <Field label="Task type">
        <SelectInput value={type} onChange={(e) => setType(e.target.value)}>
          {TASK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </SelectInput>
      </Field>
      <Field label="Link (optional)"><TextInput type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" /></Field>
      <Field label="Reward (Tk)"><TextInput type="number" inputMode="decimal" min="0.01" step="0.01" value={reward} onChange={(e) => setReward(e.target.value)} /></Field>
      <Field label="Country">
        <SelectInput value={country} onChange={(e) => setCountry(e.target.value)}>
          {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </SelectInput>
      </Field>
      <div className="campaign-action-inputs">
        <Field label="Proof images (1-5)"><TextInput type="number" inputMode="numeric" min="1" max="5" step="1" value={proofImages} onChange={(e) => setProofImages(Math.min(5, Math.max(0, Math.floor(Number(e.target.value) || 0))))} /></Field>
        <Field label="How many tasks?"><TextInput type="number" inputMode="numeric" min="1" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="100" /></Field>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={vpnRequired} onChange={(e) => setVpnRequired(e.target.checked)} /> VPN required
      </label>
      {vpnRequired ? (
        <Field label="VPN country / note"><TextInput value={vpnNote} onChange={(e) => setVpnNote(e.target.value)} placeholder="e.g. USA VPN" maxLength={200} /></Field>
      ) : null}
      <label className="check-row">
        <input type="checkbox" checked={proxy} onChange={(e) => setProxy(e.target.checked)} /> Proxy / VPN allowed
      </label>
      <Button tone="gold" block disabled={busy} onClick={() => void save()}>
        <Rocket size={16} className="inline-ico" /> {busy ? 'Saving…' : 'Save & republish'}
      </Button>
    </div>
  )
}
