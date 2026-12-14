// ---------------------------------------------------------------------------
// HomePage — user dashboard (/home). William 2026-12-13: profile card,
// balance, withdraw button and total-earning/tasks/pending stats removed;
// top is now the admin banner slider + live message bar.
// ---------------------------------------------------------------------------
import { HomeBannerSlider, LiveMessageBar } from '../components/HomeBanner'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownToLine, BarChart3, CheckCircle2, Clapperboard, CreditCard, Eye, Gift, Megaphone, Rocket, Target, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import { isNativeApp, showRewardedAd } from '../services/admob.service'
import type { Boost, Task, UserVideo } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  formatDate,
  formatTaka,
  StatCard,
  statusBadge, Icon3D } from '../components/ui'

export function HomePage() {
  const { user, mode } = useAuth()
  const appConfig = useAppConfig()
  const [adBusy, setAdBusy] = useState(false)
  const [adThanks, setAdThanks] = useState(false)
  const publisher = mode === 'publisher'
  const [pub, setPub] = useState<{
    deposited: number
    tasks: Task[]
    boosts: Boost[]
    videos: UserVideo[]
    taskDone: Record<string, number>
  } | null>(null)

  const liveTick = useLiveTick()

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
      const tasks = ((taskRes.data ?? []) as Task[]).filter((t) => t.status !== 'deleted')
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

  const pubViews = (pub?.boosts ?? []).reduce((n, b) => n + Number(b.completed_views ?? 0), 0)
  const pubSpent = (pub?.boosts ?? []).reduce((n, b) => n + Number(b.spent ?? 0), 0)
  const pubTaskDone = Object.values(pub?.taskDone ?? {}).reduce((n, c) => n + c, 0)
  const pubPublished = (pub?.tasks.length ?? 0) + (pub?.boosts.length ?? 0) + (pub?.videos.length ?? 0)

  return (
    <div className="page">
      <HomeBannerSlider />
      <LiveMessageBar />

      {!publisher && ((appConfig.adNetwork === 'unity' && appConfig.unity.enabled && appConfig.unity.rewardedEnabled) || (appConfig.adNetwork !== 'unity' && appConfig.admob.enabled && appConfig.admob.rewardedEnabled)) ? (
        <Card className="mt">
          <h3 className="h-ico"><Icon3D icon={Gift} tone="rose" size="sm" /> Watch ad</h3>
          <p className="small muted">
            Watch a short ad to support TazUp. Thank you!
          </p>
          {adThanks ? <p className="small"><CheckCircle2 size={15} className="inline-ico" /> Thanks for watching!</p> : null}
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
            {adBusy ? 'Loading ad…' : <><Gift size={16} className="inline-ico" /> Watch ad</>}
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
            <h3 className="h-ico"><Icon3D icon={BarChart3} tone="violet" size="sm" /> Publisher analytics</h3>
            <div className="stat-grid">
              <StatCard icon={<Icon3D icon={CreditCard} tone="blue" size="sm" />} label="Total deposited" value={formatTaka(pub?.deposited ?? 0)} />
              <StatCard icon={<Icon3D icon={Megaphone} tone="violet" size="sm" />} label="Published" value={String(pubPublished)} sub="tasks + boosts + videos" />
              <StatCard icon={<Icon3D icon={CheckCircle2} tone="green" size="sm" />} label="Completions" value={String(pubTaskDone + pubViews)} sub="tasks done + boost views" />
              <StatCard icon={<Icon3D icon={Eye} tone="teal" size="sm" />} label="Boost views" value={String(pubViews)} />
              <StatCard icon={<Icon3D icon={Wallet} tone="amber" size="sm" />} label="Spent on boosts" value={formatTaka(pubSpent)} />
            </div>
          </Card>

          <Card className="mt">
            <h3 className="h-ico"><Icon3D icon={Rocket} tone="amber" size="sm" /> My published items</h3>
            {pubPublished === 0 ? (
              <EmptyState
                title="Nothing published yet"
                body="Create a task, boost a link, or post a video — its results will show here."
              />
            ) : (
              <>
                {(pub?.boosts ?? []).map((b) => (
                  <div key={`boost-${b.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title h-ico"><Icon3D icon={Rocket} tone="violet" size="sm" /> {b.title}</div>
                      <div className="list-row-sub">
                        Boost ·  {Number(b.completed_views)}/{Number(b.total_views)} views ·  spent{' '}
                        {formatTaka(b.spent)}
                      </div>
                    </div>
                    {statusBadge(b.status)}
                  </div>
                ))}
                {(pub?.tasks ?? []).map((t) => (
                  <div key={`task-${t.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title h-ico"><Icon3D icon={Target} tone="teal" size="sm" /> {t.title}</div>
                      <div className="list-row-sub">
                        Task ·  {pub?.taskDone[t.id] ?? 0} completed · {formatTaka(t.reward)} each
                      </div>
                    </div>
                    {statusBadge(t.status)}
                  </div>
                ))}
                {(pub?.videos ?? []).map((v) => (
                  <div key={`video-${v.id}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title h-ico"><Icon3D icon={Clapperboard} tone="rose" size="sm" /> {v.title}</div>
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
      ) : null}
    </div>
  )
}
