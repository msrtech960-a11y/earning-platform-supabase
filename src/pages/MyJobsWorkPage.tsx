// ---------------------------------------------------------------------------
// MyJobsWorkPage — desktop sidebar mode pages (William 2026-12-15):
// Publisher "My Jobs" = own video campaigns + own general tasks ALL
// together in one list. Worker "My Work" = own submissions (video +
// task) all together with pending / approved / rejected details.
// My Jobs is publisher-only, My Work is worker-only — never crossed.
// Mobile bottom nav unchanged.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, Check, Clock3, History, Megaphone, Play, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import type { Task, VideoCampaign } from '../lib/types'
import { PlatformIcon } from '../components/VideoCampaigns'
import { taskCategory } from './CreateTaskPage'
import { Button, Card, EmptyState, formatTaka, Icon3D, Spinner, statusBadge } from '../components/ui'

function fmtDate(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function ModeGate({ need }: { need: 'publisher' | 'worker' }) {
  return (
    <div className="page">
      <Card>
        <EmptyState
          title={need === 'publisher' ? 'Publisher mode only' : 'Worker mode only'}
          body={need === 'publisher'
            ? 'My Jobs is for Publishers. Switch to Publisher mode from Account to see your published jobs.'
            : 'My Work is for Workers. Switch to Worker mode from Account to see your completed work.'}
          action={<Link to="/account"><Button tone="navy" className="btn-sm">Go to Account</Button></Link>}
        />
      </Card>
    </div>
  )
}

type MyJob =
  | { kind: 'video'; created: string; campaign: VideoCampaign }
  | { kind: 'task'; created: string; task: Task }

export function MyJobsPage() {
  const { user, mode } = useAuth()
  const { features } = useAppConfig()
  const liveTick = useLiveTick()
  const [loading, setLoading] = useState(true)
  const [jobs, setJobs] = useState<MyJob[]>([])
  const publisher = mode === 'publisher' && features.publisherMode

  useEffect(() => {
    if (!user || !publisher) return
    let cancelled = false
    void (async () => {
      const [campRes, taskRes] = await Promise.all([
        supabase.from('video_campaigns').select('*').eq('publisher_id', user.id)
          .order('created_at', { ascending: false }),
        supabase.from('tasks').select('*').eq('created_by', user.id)
          .order('created_at', { ascending: false }),
      ])
      if (cancelled) return
      const merged: MyJob[] = [
        ...((campRes.data ?? []) as VideoCampaign[])
          .filter((c) => c.status !== 'cancelled')
          .map((c): MyJob => ({ kind: 'video', created: c.created_at, campaign: c })),
        ...((taskRes.data ?? []) as Task[])
          .filter((t) => t.status !== 'deleted')
          .map((t): MyJob => ({ kind: 'task', created: t.created_at, task: t })),
      ].sort((a, b) => +new Date(b.created) - +new Date(a.created))
      setJobs(merged)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [user?.id, publisher, liveTick])

  if (!publisher) return <ModeGate need="publisher" />
  if (loading) return <Spinner />

  const videoCount = jobs.filter((j) => j.kind === 'video').length
  const taskCount = jobs.filter((j) => j.kind === 'task').length

  return (
    <div className="page">
      <div className="job-toolbar find-jobs-toolbar">
        <span className="job-toolbar-hint">
          <Megaphone size={15} className="inline-ico" /> My Jobs · {videoCount} video · {taskCount} task
        </span>
        <span className="row-actions">
          <Link to="/videos"><Button tone="navy" className="btn-sm"><Play size={14} /> Video Job Create</Button></Link>
          <Link to="/task-jobs"><Button tone="gold" className="btn-sm">Task Job Create</Button></Link>
        </span>
      </div>

      {jobs.length === 0 ? (
        <Card>
          <EmptyState title="No jobs yet" body="Publish a video job or a task job — both will appear here together." />
        </Card>
      ) : (
        jobs.map((j) => {
          if (j.kind === 'video') {
            const c = j.campaign
            const qty = c.quantity ?? 0
            const done = c.completed_count ?? 0
            const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
            return (
              <Card key={`v-${c.id}`} className="mt task-tile-card job-row">
                <div className="campaign-card-head">
                  <span className="vc-tile-platform"><PlatformIcon platform={c.platform} size="lg" /></span>
                  <div className="list-row-main">
                    <div className="list-row-title">{c.title}</div>
                    <div className="list-row-sub">{c.platform} · Video job · {c.status} · {fmtDate(c.created_at)}</div>
                    <div className="job-progress">
                      <span>{done} OF {qty} completed · {Math.max(0, qty - done)} slots left</span>
                      <div className="job-progress-bar"><div className="job-progress-fill" style={{ width: `${pct}%` }} /></div>
                    </div>
                  </div>
                  <span className="list-row-amount task-reward">{formatTaka(c.reward_per_task ?? 0)}</span>
                </div>
                <div className="row-actions mt">
                  <Link to="/videos"><Button tone="navy" className="btn-sm">Manage / review</Button></Link>
                </div>
              </Card>
            )
          }
          const t = j.task
          const cat = taskCategory(t.platform ?? t.type)
          const done = Number(t.completed_count ?? 0)
          const qty = Number(t.quantity ?? 0)
          const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
          return (
            <Card key={`t-${t.id}`} className="mt task-tile-card job-row">
              <div className="campaign-card-head">
                <span className="vc-tile-platform"><Icon3D icon={cat.icon} tone={cat.tone} size="md" /></span>
                <div className="list-row-main">
                  <div className="list-row-title">{t.title}</div>
                  <div className="list-row-sub">{cat.name} · Task job · {t.status} · {fmtDate(t.created_at)}</div>
                  <div className="job-progress">
                    <span>{done}{qty ? ` OF ${qty}` : ''} completed{qty ? ` · ${Math.max(0, qty - done)} slots left` : ''}</span>
                    <div className="job-progress-bar"><div className="job-progress-fill" style={{ width: `${pct}%` }} /></div>
                  </div>
                </div>
                <span className="list-row-amount task-reward">{formatTaka(t.reward)}</span>
              </div>
              <div className="row-actions mt">
                <Link to="/task-jobs"><Button tone="navy" className="btn-sm">Manage / review</Button></Link>
              </div>
            </Card>
          )
        })
      )}
    </div>
  )
}

interface WorkRow {
  id: string
  kind: 'video' | 'task'
  title: string
  platform: string
  reward: number
  status: string
  created_at: string
}

export function MyWorkPage() {
  const { user, mode } = useAuth()
  const { features } = useAppConfig()
  const liveTick = useLiveTick()
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<WorkRow[]>([])
  const publisher = mode === 'publisher' && features.publisherMode

  useEffect(() => {
    if (!user || publisher) return
    let cancelled = false
    void (async () => {
      const [vSubRes, tSubRes] = await Promise.all([
        supabase.from('video_campaign_submissions').select('*').eq('worker_id', user.id)
          .order('created_at', { ascending: false }),
        supabase.from('task_submissions').select('*').eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ])
      const vSubs = (vSubRes.data ?? []) as { id: string; campaign_id: string; status: string; reward: number | null; created_at: string }[]
      const tSubs = (tSubRes.data ?? []) as { id: string; task_id: string; status: string; created_at: string }[]
      const campIds = [...new Set(vSubs.map((x) => x.campaign_id))]
      const taskIds = [...new Set(tSubs.map((x) => x.task_id))]
      const [campRes, taskRes] = await Promise.all([
        campIds.length
          ? supabase.from('video_campaigns').select('id,title,platform').in('id', campIds)
          : Promise.resolve({ data: [] as { id: string; title: string; platform: string }[] }),
        taskIds.length
          ? supabase.from('tasks').select('id,title,platform,reward').in('id', taskIds)
          : Promise.resolve({ data: [] as { id: string; title: string; platform: string; reward: number }[] }),
      ])
      if (cancelled) return
      const campMap = new Map(((campRes.data ?? []) as { id: string; title: string; platform: string }[]).map((c) => [c.id, c]))
      const taskMap = new Map(((taskRes.data ?? []) as { id: string; title: string; platform: string; reward: number }[]).map((t) => [t.id, t]))
      setRows([
        ...vSubs.map((x): WorkRow => ({
          id: `v-${x.id}`, kind: 'video',
          title: campMap.get(x.campaign_id)?.title ?? 'Video task',
          platform: campMap.get(x.campaign_id)?.platform ?? 'Video',
          reward: Number(x.reward ?? 0), status: x.status, created_at: x.created_at,
        })),
        ...tSubs.map((x): WorkRow => ({
          id: `t-${x.id}`, kind: 'task',
          title: taskMap.get(x.task_id)?.title ?? 'Task',
          platform: taskMap.get(x.task_id)?.platform ?? 'Task',
          reward: Number(taskMap.get(x.task_id)?.reward ?? 0), status: x.status, created_at: x.created_at,
        })),
      ].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)))
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [user?.id, publisher, liveTick])

  if (publisher) return <ModeGate need="worker" />
  if (loading) return <Spinner />

  const paid = rows.filter((r) => r.status === 'approved')
  const pending = rows.filter((r) => r.status === 'pending')
  const rejected = rows.filter((r) => r.status === 'rejected')

  return (
    <div className="page">
      <div className="job-toolbar find-jobs-toolbar">
        <span className="job-toolbar-hint">
          <Briefcase size={15} className="inline-ico" /> My Work · {rows.length} submissions
        </span>
      </div>
      <div className="vc-history-summary">
        <span className="vc-history-chip paid"><Check size={13} strokeWidth={3} /> Accepted {paid.length} · {formatTaka(paid.reduce((a, r) => a + r.reward, 0))}</span>
        <span className="vc-history-chip pending"><Clock3 size={13} strokeWidth={2.8} /> Pending {pending.length} · {formatTaka(pending.reduce((a, r) => a + r.reward, 0))}</span>
        <span className="vc-history-chip"><X size={13} strokeWidth={2.8} /> Rejected {rejected.length}</span>
        <span className="vc-history-chip"><History size={13} strokeWidth={2.8} /> {rows.length} total</span>
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState title="No work yet" body="Complete a video job or task job and submit proof — pending, accepted and rejected work will all appear here together." />
        </Card>
      ) : (
        rows.map((r) => (
          <Card key={r.id} className="mt task-tile-card job-row">
            <div className="campaign-card-head">
              <span className="vc-tile-platform">
                {r.kind === 'video'
                  ? <PlatformIcon platform={r.platform} size="lg" />
                  : (() => { const C = taskCategory(r.platform); return <Icon3D icon={C.icon} tone={C.tone} size="md" /> })()}
              </span>
              <div className="list-row-main">
                <div className="list-row-title">{r.title}</div>
                <div className="list-row-sub">
                  {r.kind === 'video' ? `${r.platform} · Video job` : `${taskCategory(r.platform).name} · Task job`}
                  {' · '}{fmtDate(r.created_at)}
                </div>
                <div className="vc-job-chips">
{statusBadge(r.status === 'approved' ? 'paid' : r.status)}
                </div>
              </div>
              <span className={`list-row-amount task-reward${r.status === 'approved' ? ' vc-history-paid' : ''}`}>
                {r.status === 'approved' ? '+' : ''}{formatTaka(r.reward)}
              </span>
            </div>
          </Card>
        ))
      )}
    </div>
  )
}
