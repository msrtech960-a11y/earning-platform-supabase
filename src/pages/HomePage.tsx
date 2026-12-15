// ---------------------------------------------------------------------------
// HomePage — user dashboard (/home).
// Worker: admin banner slider + live message + Watch ad.
// Publisher (William 2026-12-15): NO banner/live message and NO
// Deposit/Create buttons — Home is a full advertiser analytics dashboard
// (spend, balance, completions, pending review, remaining budget, breakdown
// by type, last-7-days activity and every published item's results).
// ---------------------------------------------------------------------------
import { HomeBannerSlider, LiveMessageBar } from '../components/HomeBanner'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart3,
  CheckCircle2,
  Clapperboard,
  Clock,
  CreditCard,
  Eye,
  Gamepad2,
  Gift,
  Layers,
  ListChecks,
  Megaphone,
  Percent,
  Rocket,
  Share2,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  Wallet,
  XCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useAppConfig } from '../lib/appConfig'
import { useLiveTick } from '../lib/liveSync'
import { fetchPendingBalance, fetchWallet } from '../lib/data'
import { fetchClaimedLevelIds, fetchLevels, type LevelRow } from '../lib/levels'
import { LevelIcon } from '../components/LevelIcon'
import { isNativeApp, showRewardedAd } from '../services/admob.service'
import type {
  Boost,
  Task,
  TaskSubmission,
  UserVideo,
  VideoCampaign,
  VideoCampaignSubmission,
} from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  formatDate,
  formatTaka,
  StatCard,
  statusBadge,
  Icon3D,
  memberLevel,
} from '../components/ui'

interface PublisherData {
  deposited: number
  depositBalance: number
  tasks: Task[]
  boosts: Boost[]
  videos: UserVideo[]
  campaigns: VideoCampaign[]
  taskSubs: TaskSubmission[]
  videoSubs: VideoCampaignSubmission[]
}

export function HomePage() {
  const { user, profile, mode } = useAuth()
  const navigate = useNavigate()
  const appConfig = useAppConfig()
  const [adBusy, setAdBusy] = useState(false)
  const [adThanks, setAdThanks] = useState(false)
  const publisher = mode === 'publisher'
  const [pub, setPub] = useState<PublisherData | null>(null)
  const [worker, setWorker] = useState<{ balance: number; totalEarned: number; pending: number; today: number; levels: LevelRow[]; claimed: string[] } | null>(null)

  const liveTick = useLiveTick()

  useEffect(() => {
    if (!user || !publisher) return
    let cancelled = false
    ;(async () => {
      const [depRes, taskRes, boostRes, vidRes, campRes, wallet] = await Promise.all([
        supabase.from('deposits').select('amount').eq('user_id', user.id).eq('status', 'approved'),
        supabase.from('tasks').select('*').eq('created_by', user.id).order('created_at', { ascending: false }),
        supabase.from('boosts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('user_videos').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('video_campaigns').select('*').eq('publisher_id', user.id).order('created_at', { ascending: false }),
        fetchWallet(user.id),
      ])
      if (cancelled) return
      const tasks = ((taskRes.data ?? []) as Task[]).filter((t) => t.status !== 'deleted')
      const campaigns = ((campRes.data ?? []) as VideoCampaign[]).filter((c) => c.status !== 'cancelled')
      const [taskSubRes, videoSubRes] = await Promise.all([
        tasks.length
          ? supabase.from('task_submissions').select('*').in('task_id', tasks.map((t) => t.id))
          : Promise.resolve({ data: [] as TaskSubmission[] }),
        campaigns.length
          ? supabase.from('video_campaign_submissions').select('*').in('campaign_id', campaigns.map((c) => c.id))
          : Promise.resolve({ data: [] as VideoCampaignSubmission[] }),
      ])
      if (cancelled) return
      setPub({
        deposited: ((depRes.data ?? []) as { amount: number }[]).reduce(
          (sum, d) => sum + Number(d.amount ?? 0),
          0,
        ),
        depositBalance: Number(wallet?.publisher_balance ?? 0),
        tasks,
        boosts: (boostRes.data ?? []) as Boost[],
        videos: (vidRes.data ?? []) as UserVideo[],
        campaigns,
        taskSubs: (taskSubRes.data ?? []) as TaskSubmission[],
        videoSubs: (videoSubRes.data ?? []) as VideoCampaignSubmission[],
      })
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, publisher, liveTick])

  useEffect(() => {
    if (!user || publisher) return
    let cancelled = false
    ;(async () => {
      const day = new Date(); day.setHours(0, 0, 0, 0)
      const [wallet, pending, levels, claimed, txRes] = await Promise.all([
        fetchWallet(user.id),
        fetchPendingBalance(user.id),
        fetchLevels(),
        fetchClaimedLevelIds(user.id),
        supabase.from('wallet_transactions').select('type, amount, created_at').eq('user_id', user.id).gte('created_at', day.toISOString()),
      ])
      if (cancelled) return
      const today = ((txRes.data ?? []) as { type: string; amount: number }[])
        .filter((t) => ['earn', 'referral_commission', 'boost_claim'].includes(t.type) && Number(t.amount) > 0)
        .reduce((n, t) => n + Number(t.amount), 0)
      setWorker({ balance: Number(wallet?.balance ?? 0), totalEarned: Number(wallet?.total_earned ?? 0), pending, today, levels, claimed })
    })()
    return () => { cancelled = true }
  }, [user?.id, publisher, liveTick])

  const workerLevel = memberLevel(worker?.totalEarned ?? 0, worker?.levels ?? [], worker?.claimed ?? [])

  // ---- Publisher analytics (real data only) -------------------------------
  const tasks = pub?.tasks ?? []
  const campaigns = pub?.campaigns ?? []
  const boosts = pub?.boosts ?? []
  const legacyVideos = pub?.videos ?? []
  const taskSubs = pub?.taskSubs ?? []
  const videoSubs = pub?.videoSubs ?? []

  const countBy = (subs: { status: string }[], status: string) =>
    subs.filter((s) => s.status === status).length
  const approvedById = (subs: { status: string }[], key: 'task_id' | 'campaign_id') => {
    const map: Record<string, number> = {}
    for (const s of subs as Record<string, string>[]) {
      if (s.status === 'approved') map[s[key]] = (map[s[key]] ?? 0) + 1
    }
    return map
  }
  const taskApproved = approvedById(taskSubs, 'task_id')
  const campaignApproved = approvedById(videoSubs, 'campaign_id')

  const taskDone = countBy(taskSubs, 'approved')
  const videoDone = countBy(videoSubs, 'approved')
  const boostViews = boosts.reduce((n, b) => n + Number(b.completed_views ?? 0), 0)
  const completions = taskDone + videoDone + boostViews
  const pendingReview = countBy(taskSubs, 'pending') + countBy(videoSubs, 'pending')
  const rejected = countBy(taskSubs, 'rejected') + countBy(videoSubs, 'rejected')
  const reviewed = taskDone + videoDone + rejected
  const approvalRate = reviewed > 0 ? Math.round(((taskDone + videoDone) / reviewed) * 100) : 0

  // Actual spend so far: approved link-task rewards + the consumed share of
  // each video campaign's prepaid budget + boost spend + legacy video fees.
  const taskSpend = tasks.reduce((n, t) => n + (taskApproved[t.id] ?? 0) * Number(t.reward ?? 0), 0)
  const campaignUnit = (c: VideoCampaign) =>
    Number(c.quantity ?? 0) > 0 ? Number(c.total_cost ?? 0) / Number(c.quantity) : 0
  const campaignSpend = campaigns.reduce(
    (n, c) => n + campaignUnit(c) * (campaignApproved[c.id] ?? Number(c.completed_count ?? 0)),
    0,
  )
  const boostSpend = boosts.reduce((n, b) => n + Number(b.spent ?? 0), 0)
  const legacySpend = legacyVideos.reduce((n, v) => n + Number(v.fee ?? 0), 0)
  const totalSpend = taskSpend + campaignSpend + boostSpend + legacySpend
  const avgCost = completions > 0 ? totalSpend / completions : 0

  const taskSlotsLeft = tasks.reduce(
    (n, t) => n + Math.max(0, Number(t.quantity ?? 0) - (taskApproved[t.id] ?? Number(t.completed_count ?? 0))),
    0,
  )
  const campaignSlotsLeft = campaigns.reduce(
    (n, c) => n + Math.max(0, Number(c.quantity ?? 0) - (campaignApproved[c.id] ?? Number(c.completed_count ?? 0))),
    0,
  )
  const remainingBudget =
    tasks.reduce(
      (n, t) =>
        n + Math.max(0, Number(t.quantity ?? 0) - (taskApproved[t.id] ?? Number(t.completed_count ?? 0))) * Number(t.reward ?? 0),
      0,
    ) +
    campaigns.reduce(
      (n, c) =>
        n + Math.max(0, Number(c.quantity ?? 0) - (campaignApproved[c.id] ?? Number(c.completed_count ?? 0))) * campaignUnit(c),
      0,
    )

  const published = tasks.length + campaigns.length + boosts.length + legacyVideos.length
  const activeItems =
    tasks.filter((t) => t.status === 'active').length +
    campaigns.filter((c) => c.status === 'active').length +
    boosts.filter((b) => b.status === 'active').length

  // Approved submissions per day, last 7 days (oldest → today).
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    day.setDate(day.getDate() - (6 - i))
    const next = new Date(day)
    next.setDate(next.getDate() + 1)
    const inDay = (iso: string | null | undefined) => {
      if (!iso) return false
      const t = +new Date(iso)
      return t >= +day && t < +next
    }
    const count =
      taskSubs.filter((s) => s.status === 'approved' && inDay(s.reviewed_at ?? s.created_at)).length +
      videoSubs.filter((s) => s.status === 'approved' && inDay(s.reviewed_at ?? s.created_at)).length
    return { label: day.toLocaleDateString('en-US', { weekday: 'short' }), count }
  })
  const weekMax = Math.max(1, ...week.map((d) => d.count))

  const breakdown = [
    { label: 'Video campaigns', icon: Clapperboard, tone: 'rose' as const, items: campaigns.length, done: videoDone, spend: campaignSpend },
    { label: 'Link tasks', icon: Target, tone: 'teal' as const, items: tasks.length, done: taskDone, spend: taskSpend },
    { label: 'Boosts', icon: Rocket, tone: 'violet' as const, items: boosts.length, done: boostViews, spend: boostSpend },
  ]

  const publishedItems = [
    ...campaigns.map((c) => ({
      key: `campaign-${c.id}`,
      icon: Clapperboard,
      tone: 'rose' as const,
      title: c.title,
      sub: `${c.platform} video · ${campaignApproved[c.id] ?? Number(c.completed_count ?? 0)} OF ${Number(c.quantity ?? 0)} completed · spent ${formatTaka(campaignUnit(c) * (campaignApproved[c.id] ?? Number(c.completed_count ?? 0)))} of ${formatTaka(c.total_cost)}`,
      status: c.status,
      date: c.created_at,
    })),
    ...tasks.map((t) => ({
      key: `task-${t.id}`,
      icon: Target,
      tone: 'teal' as const,
      title: t.title,
      sub: `${t.platform} task · ${taskApproved[t.id] ?? Number(t.completed_count ?? 0)} OF ${Number(t.quantity ?? 0)} completed · spent ${formatTaka((taskApproved[t.id] ?? 0) * Number(t.reward ?? 0))} · ${formatTaka(t.reward)} each`,
      status: t.status,
      date: t.created_at,
    })),
    ...boosts.map((b) => ({
      key: `boost-${b.id}`,
      icon: Rocket,
      tone: 'violet' as const,
      title: b.title,
      sub: `Boost · ${Number(b.completed_views)}/${Number(b.total_views)} views · spent ${formatTaka(b.spent)}`,
      status: b.status,
      date: b.created_at,
    })),
    ...legacyVideos.map((v) => ({
      key: `video-${v.id}`,
      icon: Clapperboard,
      tone: 'amber' as const,
      title: v.title,
      sub: `Video post · fee ${formatTaka(v.fee)} · ${formatDate(v.created_at)}`,
      status: v.status,
      date: v.created_at,
    })),
  ].sort((a, b) => +new Date(b.date) - +new Date(a.date))

  return (
    <div className="page">
      {!publisher ? (
        <>
          <HomeBannerSlider />
          <LiveMessageBar />
        </>
      ) : null}

      {!publisher ? (
        <>
          <div className="worker-hero mt">
            <div className="worker-hero-top">
              <div>
                <span className="worker-hero-hello">Hello, {profile?.name ?? 'Friend'}</span>
                <span className="worker-hero-label">Main Balance</span>
                <span className="worker-hero-value">{formatTaka(worker?.balance ?? 0)}</span>
              </div>
              <span className="worker-hero-badge"><Sparkles size={15} /> Worker</span>
            </div>
            <div className="worker-hero-stats">
              <div><span>Today's earning</span><strong>{formatTaka(worker?.today ?? 0)}</strong></div>
              <div><span>Pending balance</span><strong>{formatTaka(worker?.pending ?? 0)}</strong></div>
              <div><span>Total earned</span><strong>{formatTaka(worker?.totalEarned ?? 0)}</strong></div>
            </div>
          </div>

          <button type="button" className="worker-level mt" onClick={() => navigate('/account')}>
            <span className="level-icon-tile"><LevelIcon value={workerLevel.target?.emoji ?? workerLevel.emoji} size={46} /></span>
            <span className="worker-level-main">
              <span className="worker-level-title">
                {workerLevel.allDone ? `${workerLevel.name} member` : `Level ${workerLevel.targetIndex + 1} · ${workerLevel.target?.name ?? workerLevel.name}`}
              </span>
              <span className="worker-level-sub">
                {workerLevel.allDone
                  ? 'You reached the highest level!'
                  : workerLevel.remaining > 0
                    ? `Earn ${formatTaka(workerLevel.remaining)} more${workerLevel.nextReward > 0 ? ` · Reward ${formatTaka(workerLevel.nextReward)}` : ''}`
                    : 'Level complete — reward on the way!'}
              </span>
              <span className="level-progress"><span className="level-progress-fill" style={{ width: `${Math.round(workerLevel.progress * 100)}%` }} /></span>
            </span>
            <Trophy size={20} className="worker-level-trophy" />
          </button>

          <button type="button" className="game-home-btn mt" onClick={() => navigate('/game')}>
            <Icon3D icon={Gamepad2} tone="rose" size="lg" />
            <span className="game-home-main"><b>Spin &amp; Win Stars</b><small>Spin the wheel · collect stars · hit the JACKPOT</small></span>
            <span className="game-home-play">PLAY</span>
          </button>

          <div className="worker-shortcuts mt">
            {[
              { label: 'Videos', sub: 'Watch & earn', icon: Clapperboard, tone: 'rose' as const, to: '/videos' },
              { label: 'Tasks', sub: 'Link tasks', icon: ListChecks, tone: 'teal' as const, to: '/tasks' },
              { label: 'Wallet', sub: 'Withdraw', icon: Wallet, tone: 'gold' as const, to: '/wallet' },
              { label: 'Share & Earn', sub: 'Refer friends', icon: Share2, tone: 'violet' as const, to: '/share-earn' },
            ].map((item) => (
              <button key={item.to} type="button" className="worker-shortcut" onClick={() => navigate(item.to)}>
                <Icon3D icon={item.icon} tone={item.tone} size="md" />
                <span><b>{item.label}</b><small>{item.sub}</small></span>
              </button>
            ))}
          </div>
        </>
      ) : null}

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
          <div className="publisher-hero">
            <div className="publisher-hero-main">
              <span className="publisher-hero-label">Total ad spend</span>
              <span className="publisher-hero-value">{formatTaka(totalSpend)}</span>
              <span className="publisher-hero-sub">
                {completions} completions · {formatTaka(avgCost)} avg. per completion
              </span>
            </div>
            <div className="publisher-hero-side">
              <div>
                <span>Deposit balance</span>
                <strong>{formatTaka(pub?.depositBalance ?? 0)}</strong>
              </div>
              <div>
                <span>Remaining budget</span>
                <strong>{formatTaka(remainingBudget)}</strong>
              </div>
            </div>
          </div>

          <Card className="mt">
            <h3 className="h-ico"><Icon3D icon={BarChart3} tone="violet" size="sm" /> Publisher analytics</h3>
            <div className="stat-grid">
              <StatCard icon={<Icon3D icon={CreditCard} tone="blue" size="sm" />} label="Total deposited" value={formatTaka(pub?.deposited ?? 0)} />
              <StatCard icon={<Icon3D icon={Wallet} tone="amber" size="sm" />} label="Total spend" value={formatTaka(totalSpend)} sub="tasks + videos + boosts" />
              <StatCard icon={<Icon3D icon={Layers} tone="teal" size="sm" />} label="Remaining budget" value={formatTaka(remainingBudget)} sub={`${taskSlotsLeft + campaignSlotsLeft} slots left`} />
              <StatCard icon={<Icon3D icon={Megaphone} tone="violet" size="sm" />} label="Published" value={String(published)} sub={`${activeItems} active now`} />
              <StatCard icon={<Icon3D icon={CheckCircle2} tone="green" size="sm" />} label="Completions" value={String(completions)} sub="approved work" />
              <StatCard icon={<Icon3D icon={Clock} tone="amber" size="sm" />} label="Pending review" value={String(pendingReview)} sub="waiting for you" />
              <StatCard icon={<Icon3D icon={XCircle} tone="rose" size="sm" />} label="Rejected" value={String(rejected)} />
              <StatCard icon={<Icon3D icon={Percent} tone="blue" size="sm" />} label="Approval rate" value={`${approvalRate}%`} sub="of reviewed work" />
              <StatCard icon={<Icon3D icon={Eye} tone="teal" size="sm" />} label="Boost views" value={String(boostViews)} />
            </div>

            <h4 className="publisher-subhead"><Icon3D icon={TrendingUp} tone="green" size="sm" /> Spend by type</h4>
            {breakdown.map((row) => (
              <div key={row.label} className="publisher-breakdown">
                <div className="publisher-breakdown-head">
                  <span className="h-ico"><Icon3D icon={row.icon} tone={row.tone} size="sm" /> {row.label}</span>
                  <strong>{formatTaka(row.spend)}</strong>
                </div>
                <div className="publisher-bar">
                  <span style={{ width: `${totalSpend > 0 ? Math.max(2, (row.spend / totalSpend) * 100) : 0}%` }} />
                </div>
                <div className="publisher-breakdown-sub">
                  {row.items} published · {row.done} completions
                </div>
              </div>
            ))}

            <h4 className="publisher-subhead"><Icon3D icon={ListChecks} tone="violet" size="sm" /> Approved submissions · last 7 days</h4>
            <div className="publisher-week" role="img" aria-label={`Approved submissions last 7 days: ${week.map((d) => `${d.label} ${d.count}`).join(', ')}`}>
              {week.map((d, i) => (
                <div key={`${d.label}-${i}`} className="publisher-week-day">
                  <span className="publisher-week-count">{d.count}</span>
                  <span className="publisher-week-bar" style={{ height: `${Math.max(8, (d.count / weekMax) * 64)}px` }} />
                  <span className="publisher-week-label">{d.label}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="mt">
            <h3 className="h-ico"><Icon3D icon={Rocket} tone="amber" size="sm" /> My published items</h3>
            {published === 0 ? (
              <EmptyState
                title="Nothing published yet"
                body="Your published tasks and campaigns will appear here with their results."
              />
            ) : (
              publishedItems.map((item) => (
                <div key={item.key} className="list-row">
                  <div className="list-row-main">
                    <div className="list-row-title h-ico"><Icon3D icon={item.icon} tone={item.tone} size="sm" /> {item.title}</div>
                    <div className="list-row-sub">{item.sub}</div>
                  </div>
                  {statusBadge(item.status)}
                </div>
              ))
            )}
          </Card>
        </>
      ) : null}
    </div>
  )
}
