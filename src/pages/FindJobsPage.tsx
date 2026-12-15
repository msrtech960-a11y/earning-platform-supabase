// ---------------------------------------------------------------------------
// FindJobsPage — desktop sidebar "Find Jobs" (William 2026-12-15):
// ALL jobs together in one feed — video campaigns + general tasks.
// Video Jobs (/videos) = only video, Task Jobs (/task-jobs) = only
// general tasks. Own items never show as earnable to self.
// Mobile bottom nav unchanged (Tasks / Videos as before).
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ListChecks, Play, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLiveTick } from '../lib/liveSync'
import type { Task, VideoCampaign } from '../lib/types'
import { ActionBadges, PlatformIcon, VpnBadge } from '../components/VideoCampaigns'
import { ConnectionBadge } from '../components/ConnectionMode'
import { DeviceBadge } from '../components/DeviceTarget'
import { taskCategory } from './CreateTaskPage'
import { Button, Card, EmptyState, formatTaka, Icon3D, Spinner } from '../components/ui'

type Job =
  | { kind: 'video'; created: string; reward: number; campaign: VideoCampaign }
  | { kind: 'task'; created: string; reward: number; task: Task }

export function FindJobsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const liveTick = useLiveTick()
  const [loading, setLoading] = useState(true)
  const [jobs, setJobs] = useState<Job[]>([])
  const [filter, setFilter] = useState<'all' | 'video' | 'task'>('all')
  const [sort, setSort] = useState<'old' | 'new' | 'reward-high' | 'reward-low'>('old')

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void (async () => {
      const [campRes, taskRes] = await Promise.all([
        supabase.from('video_campaigns').select('*').eq('status', 'active')
          .neq('publisher_id', user.id).not('reward_per_task', 'is', null),
        supabase.from('tasks').select('*').eq('status', 'active').neq('created_by', user.id),
      ])
      if (cancelled) return
      const merged: Job[] = [
        ...((campRes.data ?? []) as VideoCampaign[]).map((c): Job => ({
          kind: 'video', created: c.created_at, reward: Number(c.reward_per_task ?? 0), campaign: c,
        })),
        ...((taskRes.data ?? []) as Task[]).map((t): Job => ({
          kind: 'task', created: t.created_at, reward: Number(t.reward ?? 0), task: t,
        })),
      ]
      setJobs(merged)
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [user?.id, liveTick])

  if (loading) return <Spinner />

  const visible = jobs
    .filter((j) => filter === 'all' || j.kind === filter)
    .sort((a, b) => {
      if (sort === 'reward-high') return b.reward - a.reward || +new Date(a.created) - +new Date(b.created)
      if (sort === 'reward-low') return a.reward - b.reward || +new Date(a.created) - +new Date(b.created)
      if (sort === 'new') return +new Date(b.created) - +new Date(a.created)
      return +new Date(a.created) - +new Date(b.created) // default: oldest first
    })
  const videoCount = jobs.filter((j) => j.kind === 'video').length
  const taskCount = jobs.filter((j) => j.kind === 'task').length

  return (
    <div className="page">
      <div className="job-toolbar vc-toolbar-desktop">
        <span className="job-toolbar-hint">
          <Search size={15} className="inline-ico" /> All jobs · {videoCount} video · {taskCount} task
        </span>
        <span className="find-jobs-filters">
          {([['all', 'All jobs'], ['video', 'Video jobs'], ['task', 'Task jobs']] as const).map(([k, label]) => (
            <button key={k} type="button" className={`find-jobs-chip${filter === k ? ' selected' : ''}`} onClick={() => setFilter(k)}>
              {k === 'video' ? <Play size={14} /> : k === 'task' ? <ListChecks size={14} /> : <Search size={14} />} {label}
            </button>
          ))}
        </span>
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

      {visible.length === 0 ? (
        <Card>
          <EmptyState title="No jobs right now" body="Video campaigns and tasks from other publishers will appear here together." />
        </Card>
      ) : (
        visible.map((j, idx) => {
          if (j.kind === 'video') {
            const c = j.campaign
            const qty = c.quantity ?? 0
            const done = c.completed_count ?? 0
            const remaining = Math.max(0, qty - done)
            const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
            return (
              <button key={`v-${c.id}`} type="button" className="vc-job-card animated-job-card mt"
                style={{ '--job-i': Math.min(idx, 8) } as CSSProperties}
                onClick={() => navigate(`/videos/${c.id}`)} aria-label={`Open ${c.title}`}>
                <span className="vc-job-top">
                  <span className="vc-job-logo animated-job-logo"><PlatformIcon platform={c.platform} size="lg" /></span>
                  <span className="vc-job-main">
                    <span className="vc-job-title">{c.title}</span>
                    <span className="vc-job-reward">{formatTaka(c.reward_per_task ?? 0)}</span>
                    <span className="vc-job-meta">{c.platform} · Video job · {c.proof_images} proof {c.proof_images === 1 ? 'image' : 'images'}</span>
                  </span>
                  <span className="vc-job-side">
                    <span className="vc-platform-tag"><PlatformIcon platform={c.platform} size="sm" /> {c.platform}</span>
                    {remaining <= 0 ? <span className="small muted">Full</span> : null}
                  </span>
                </span>
                <span className="vc-job-chips">
                  <VpnBadge required={c.vpn_required} note={c.vpn_note} />
                  <DeviceBadge row={c} />
                  <ActionBadges actions={c.required_actions} />
                </span>
                <span className="vc-job-progress">
                  <span>{done} OF {qty} completed</span>
                  <span className="job-progress-bar"><span className="job-progress-fill" style={{ width: `${pct}%` }} /></span>
                  <span>{remaining} slots left</span>
                </span>
              </button>
            )
          }
          const t = j.task
          const cat = taskCategory(t.platform ?? t.type)
          const done = Number(t.completed_count ?? 0)
          return (
            <Card key={`t-${t.id}`} className="mt task-tile-card job-row worker-task-card animated-job-card" style={{ '--job-i': Math.min(idx, 8) } as CSSProperties}>
              <div className="campaign-card-head">
                <span className="vc-tile-platform worker-task-logo animated-job-logo">
                  <Icon3D icon={cat.icon} tone={cat.tone} size="md" />
                </span>
                <div className="list-row-main">
                  <div className="list-row-title">{t.title}</div>
                  <div className="list-row-sub">{cat.name} · Task job</div>
                  <div className="vc-job-chips">
                    <ConnectionBadge task={t} />
                    <DeviceBadge row={t} />
                    <ActionBadges actions={t.required_actions} />
                  </div>
                </div>
                <span className="list-row-amount task-reward">{formatTaka(t.reward)}</span>
              </div>
              <div className="job-progress">
                <span>{done}{t.quantity ? ` OF ${t.quantity}` : ''} completed{t.quantity ? ` · ${Math.max(0, t.quantity - done)} slots left` : ''}</span>
                <div className="job-progress-bar">
                  <div className="job-progress-fill" style={{ width: `${t.quantity ? Math.min(100, Math.round((done / t.quantity) * 100)) : 0}%` }} />
                </div>
              </div>
              <div className="row-actions mt worker-task-actions">
                <Link to={`/tasks/${t.id}`}>
                  <Button tone="navy" className="btn-sm">View task</Button>
                </Link>
              </div>
            </Card>
          )
        })
      )}
    </div>
  )
}
