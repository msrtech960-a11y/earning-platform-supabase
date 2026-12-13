// ---------------------------------------------------------------------------
// VideoCampaigns — Publisher video campaigns v2 (migration 0010).
//
// ONE combined task: publisher selects ONE platform, clicks any of
// View / Like / Comment / Share, and the worker does ALL selected actions
// together in a single task. ONE reward per task, ONE quantity. Proof
// images: publisher types 1-5; the worker must upload
// exactly that many or cannot submit.
//
// The proof charge is a hidden platform fee included in the total cost
// server-side. It is NEVER shown here — users see reward per task,
// quantity and TOTAL cost only. The live total comes from the
// preview_video_campaign_total RPC (returns the total and nothing else);
// create_video_campaign recomputes and deducts upfront.
//
// On approval the proof images are DELETED from storage immediately
// (delete objects first, then approve RPC clears proof_urls), so storage
// stays small however many tasks complete.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveTick } from '../lib/liveSync'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { showInterstitialAd } from '../services/admob.service'
import { Check, Clapperboard, Eye, Globe, ImagePlus, Megaphone, MessageCircle, Minus, Play, Plus, ReceiptText, Rocket, Share2, Target, ThumbsUp, Trash2, TriangleAlert, Wallet, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ProofThumbs } from './ProofImageViewer'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import type {
  VideoCampaign,
  VideoCampaignActionType,
  VideoCampaignPlatform,
  VideoCampaignSubmission,
} from '../lib/types'
import {
  Button,
  Card,
  Icon3D,
  EmptyState,
  Field,
  Notice,
  Spinner,
  TextInput,
  formatDate,
  formatTaka,
  statusBadge,
} from './ui'

export const CAMPAIGN_PLATFORMS: { name: VideoCampaignPlatform }[] = [
  { name: 'YouTube' }, { name: 'Facebook' }, { name: 'TikTok' }, { name: 'Instagram' },
  { name: 'X (Twitter)' }, { name: 'Telegram' }, { name: 'WhatsApp' }, { name: 'Snapchat' },
  { name: 'LinkedIn' }, { name: 'Pinterest' }, { name: 'Website' }, { name: 'Other' },
]

export const CAMPAIGN_ACTIONS: { type: VideoCampaignActionType; label: string; icon: LucideIcon; tone: 'violet' | 'rose' | 'teal' | 'amber'; hint: string }[] = [
  { type: 'view', label: 'View', icon: Eye, tone: 'violet', hint: 'Watch the video' },
  { type: 'like', label: 'Like', icon: ThumbsUp, tone: 'rose', hint: 'Like the video' },
  { type: 'comment', label: 'Comment', icon: MessageCircle, tone: 'teal', hint: 'Write a comment' },
  { type: 'share', label: 'Share', icon: Share2, tone: 'amber', hint: 'Share the video' },
]

function actionMeta(type: string) {
  return CAMPAIGN_ACTIONS.find((a) => a.type === type) ?? CAMPAIGN_ACTIONS[0]
}


const PLATFORM_SLUGS: Record<string, string> = {
  YouTube: 'youtube',
  Facebook: 'facebook',
  TikTok: 'tiktok',
  Instagram: 'instagram',
  'X (Twitter)': 'x',
  Telegram: 'telegram',
  WhatsApp: 'whatsapp',
  Snapchat: 'snapchat',
  LinkedIn: 'linkedin',
  Pinterest: 'pinterest',
  Website: 'website',
  Other: 'other',
}

export function platformSlug(name: string): string {
  return PLATFORM_SLUGS[name] ?? 'other'
}

const PLATFORM_IMG_BASE =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/platforms'

/** Platform PNG logo with gradient-tile fallback if the image fails to load. */
export function PlatformIcon({
  platform,
  size = 'md',
}: {
  platform: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className={`platform-icon platform-icon-${size} platform-icon-fallback`} aria-hidden="true">
        <Globe size={size === 'lg' ? 26 : size === 'md' ? 20 : 16} strokeWidth={2.2} />
      </span>
    )
  }
  return (
    <img
      className={`platform-icon platform-icon-${size}`}
      src={`${PLATFORM_IMG_BASE}/${platformSlug(platform)}.png`}
      alt={platform}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

interface RpcResult {
  ok: boolean
  reason?: string
  [key: string]: unknown
}

/** Storage object path inside the proof-images bucket, from a public URL. */
function proofPathFromUrl(url: string): string | null {
  const marker = '/proof-images/'
  const idx = url.indexOf(marker)
  if (idx < 0) return null
  const path = url.slice(idx + marker.length).split('?')[0]
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function ActionBadges({ actions }: { actions: string[] | null | undefined }) {
  if (!actions || actions.length === 0) return null
  return (
    <span className="vc-action-badges">
      {actions.map((t) => {
        const meta = actionMeta(t)
        return (
          <span key={t} className={`vc-action-badge vc-action-badge-${t}`}>
            <meta.icon size={14} strokeWidth={2.4} /> {meta.label}
          </span>
        )
      })}
    </span>
  )
}

export function VideoCampaigns({ publisher }: { publisher: boolean }) {
  return publisher ? <PublisherCampaigns /> : <WorkerCampaigns />
}

// ===========================================================================
// Publisher: create form + my campaigns + submission review
// ===========================================================================
function PublisherCampaigns() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [balance, setBalance] = useState(0)
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])
  const [submissions, setSubmissions] = useState<VideoCampaignSubmission[]>([])
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')

  // Form state
  const [platform, setPlatform] = useState<VideoCampaignPlatform>('YouTube')
  const [selected, setSelected] = useState<Record<VideoCampaignActionType, boolean>>({
    view: true,
    like: false,
    comment: false,
    share: false,
  })
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [reward, setReward] = useState('')
  const [quantity, setQuantity] = useState('')
  const [proofImages, setProofImages] = useState(1)

  // Live total from the server (total only — proof fee stays hidden).
  const [totalCost, setTotalCost] = useState<number | null>(null)
  const [totalLoading, setTotalLoading] = useState(false)
  const previewSeq = useRef(0)

  const rewardNum = Math.round((Number(reward) || 0) * 100) / 100
  const quantityNum = Math.floor(Number(quantity) || 0)
  const selectedActions = useMemo(
    () => CAMPAIGN_ACTIONS.filter((a) => selected[a.type]).map((a) => a.type),
    [selected],
  )
  const insufficient = totalCost !== null && totalCost > 0 && totalCost > balance

  const load = async () => {
    if (!user) return
    const [wallet, campRes] = await Promise.all([
      fetchWallet(user.id),
      supabase
        .from('video_campaigns')
        .select('*')
        .eq('publisher_id', user.id)
        .order('created_at', { ascending: false }),
    ])
    setBalance(Number(wallet?.publisher_balance ?? wallet?.balance ?? 0))
    if (campRes.error) {
      setError(campRes.error.message)
      setLoading(false)
      return
    }
    const camps = (campRes.data ?? []) as VideoCampaign[]
    setCampaigns(camps)
    if (camps.length > 0) {
      const { data: subData } = await supabase
        .from('video_campaign_submissions')
        .select('*')
        .in(
          'campaign_id',
          camps.map((c) => c.id),
        )
        .order('created_at', { ascending: false })
      setSubmissions((subData ?? []) as VideoCampaignSubmission[])
    } else {
      setSubmissions([])
    }
    setLoading(false)
  }

  const liveTick = useLiveTick()
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, liveTick])

  // Debounced live total preview (server returns total only).
  useEffect(() => {
    if (!(rewardNum > 0) || quantityNum < 1 || proofImages < 1 || proofImages > 5) {
      setTotalCost(null)
      setTotalLoading(false)
      return
    }
    const seq = ++previewSeq.current
    setTotalLoading(true)
    const timer = window.setTimeout(() => {
      void (async () => {
        const { data, error: rpcErr } = await supabase.rpc('preview_video_campaign_total', {
          p_reward: rewardNum,
          p_quantity: quantityNum,
          p_proof_images: proofImages,
        })
        if (previewSeq.current !== seq) return
        setTotalLoading(false)
        const result = data as RpcResult | null
        if (rpcErr || !result?.ok) {
          setTotalCost(null)
          return
        }
        setTotalCost(Number(result.total_cost ?? 0))
      })()
    }, 400)
    return () => window.clearTimeout(timer)
  }, [rewardNum, quantityNum, proofImages])

  const createCampaign = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setMsg('')
    if (selectedActions.length === 0) {
      return setError('Select at least one action (View, Like, Comment or Share).')
    }
    if (!title.trim()) return setError('Enter the video title.')
    if (!link.trim().startsWith('http')) {
      return setError('Video link must start with http:// or https://')
    }
    if (!(rewardNum > 0)) return setError('Enter the reward per task (Tk).')
    if (quantityNum < 1) return setError('Enter how many tasks you want.')
    if (proofImages < 1 || proofImages > 5) return setError('Proof images must be between 1 and 5.')
    if (totalCost === null) {
      return setError('Total cost is still calculating — wait a moment and try again.')
    }
    if (insufficient) {
      return setError(
        `Insufficient balance: this campaign costs ${formatTaka(totalCost)} but your balance is ${formatTaka(balance)}. Deposit first, then create the campaign.`,
      )
    }
    setBusy(true)
    const { data, error: rpcErr } = await supabase.rpc('create_video_campaign', {
      p_platform: platform,
      p_title: title.trim(),
      p_link: link.trim(),
      p_actions: selectedActions,
      p_reward: rewardNum,
      p_quantity: quantityNum,
      p_proof_images: proofImages,
    })
    setBusy(false)
    if (rpcErr) return setError(rpcErr.message)
    const result = data as RpcResult | null
    if (!result?.ok) {
      if (result?.reason === 'insufficient_balance') {
        return setError(
          `Insufficient balance: this campaign costs ${formatTaka(Number(result.total_cost ?? totalCost))} but your balance is ${formatTaka(Number(result.balance ?? balance))}. Deposit first, then create the campaign.`,
        )
      }
      return setError(`Could not create the campaign (${result?.reason ?? 'unknown error'}).`)
    }
    setMsg(
      `Campaign created and live for workers! ${formatTaka(Number(result.total_cost ?? totalCost))} was deducted from your balance.`,
    )
    setTitle('')
    setLink('')
    setReward('')
    setQuantity('')
    await load()
  }

  const review = async (sub: VideoCampaignSubmission, approve: boolean) => {
    setError('')
    setMsg('')
    setBusyId(sub.id)
    let deleteNote = ''
    if (approve) {
      // Delete the proof images from storage FIRST (the delete policy
      // matches pending submissions), then approve — approval clears
      // proof_urls. If deletion fails we still approve and say so.
      const paths = (sub.proof_urls ?? [])
        .map(proofPathFromUrl)
        .filter((p): p is string => Boolean(p))
      if (paths.length > 0) {
        const { error: delErr } = await supabase.storage.from('proof-images').remove(paths)
        deleteNote = delErr
          ? ' (Proof images could not be deleted from storage — please tell the admin.)'
          : 'Proof images deleted from storage'
      }
    }
    const { data, error: rpcErr } = await supabase.rpc(
      approve ? 'approve_video_submission' : 'reject_video_submission',
      { p_submission_id: sub.id },
    )
    setBusyId('')
    if (rpcErr) return setError(rpcErr.message)
    const result = data as RpcResult | null
    if (!result?.ok) {
      return setError(
        result?.reason === 'campaign_full'
          ? 'This campaign is already full — this submission cannot be approved.'
          : `Could not ${approve ? 'approve' : 'reject'} (${result?.reason ?? 'unknown error'}).`,
      )
    }
    setMsg(
      approve
        ? `Approved — ${formatTaka(Number(result.reward ?? sub.reward))} paid to the worker.${deleteNote}`
        : 'Submission rejected. The slot is free for another worker.',
    )
    await load()
  }

  if (loading) return <Spinner small />

  const pendingSubs = submissions.filter((s) => s.status === 'pending')
  const reviewedSubs = submissions.filter((s) => s.status !== 'pending')
  const campaignById = new Map(campaigns.map((c) => [c.id, c]))

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card className="mt vc-create-card">
        <form onSubmit={createCampaign}>
          <div className="vc-step">
            <span className="vc-step-num">1</span>
            <span className="vc-step-title">Platform</span>
            <span className="vc-step-hint">select one</span>
          </div>
          <div className="chip-row" role="radiogroup" aria-label="Platform">
            {CAMPAIGN_PLATFORMS.map((p) => (
              <button
                key={p.name}
                type="button"
                role="radio"
                aria-checked={platform === p.name}
                className={`chip vc-platform-chip${platform === p.name ? ' chip-active' : ''}`}
                onClick={() => setPlatform(p.name)}
              >
                <PlatformIcon platform={p.name} size="sm" /> {p.name}
              </button>
            ))}
          </div>

          <div className="vc-step">
            <span className="vc-step-num">2</span>
            <span className="vc-step-title">Actions</span>
            <span className="vc-step-hint">one or all — done together in one task</span>
          </div>
          <div className="vc-action-grid">
            {CAMPAIGN_ACTIONS.map((a) => (
              <button
                key={a.type}
                type="button"
                aria-pressed={selected[a.type]}
                className={`vc-action-card vc-action-${a.type}${selected[a.type] ? ' vc-action-card-active' : ''}`}
                onClick={() => setSelected((prev) => ({ ...prev, [a.type]: !prev[a.type] }))}
              >
                <Icon3D icon={a.icon} tone={a.tone} size="md" className="vc-action-icon-tile" />
                <span className="vc-action-card-label">{a.label}</span>
                <span className="vc-action-card-hint">{a.hint}</span>
                {selected[a.type] ? <span className="vc-action-card-check" aria-hidden="true"><Check size={14} strokeWidth={3.2} /></span> : null}
              </button>
            ))}
          </div>

          <div className="vc-step">
            <span className="vc-step-num">3</span>
            <span className="vc-step-title">Video</span>
          </div>
          <Field label="Video title">
            <TextInput
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Video title"
              maxLength={200}
            />
          </Field>
          <Field label="Video link">
            <TextInput
              type="url"
              required
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://…"
            />
          </Field>

          <div className="vc-step">
            <span className="vc-step-num">4</span>
            <span className="vc-step-title">Reward &amp; quantity</span>
          </div>
          <div className="campaign-action-inputs">
            <Field label="Reward per task (Tk)">
              <TextInput
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={reward}
                onChange={(e) => setReward(e.target.value)}
                placeholder="0.10"
              />
            </Field>
            <Field label="How many tasks?">
              <TextInput
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="100"
              />
            </Field>
          </div>

          <div className="vc-step">
            <span className="vc-step-num">5</span>
            <span className="vc-step-title">Proof images</span>
            <span className="vc-step-hint">type 1–5</span>
          </div>
          <div className="vc-proof-picker">
            <div className="vc-proof-top">
              <div className="vc-proof-label">
                <span className="vc-proof-label-icon"><ImagePlus size={20} strokeWidth={2.4} /></span>
                <span className="vc-proof-label-text">
                  <strong>{proofImages || 0} proof {proofImages === 1 ? 'image' : 'images'}</strong>
                  <small>Worker uploads exactly {proofImages || 0}</small>
                </span>
              </div>
              <div className="vc-proof-stepper">
                <button type="button" aria-label="One less proof image" disabled={proofImages <= 1}
                  onClick={() => setProofImages((n) => Math.max(1, n - 1))}><Minus size={18} strokeWidth={3} /></button>
                <input
                  type="number" inputMode="numeric" min="1" max="5" step="1"
                  aria-label="How many proof images"
                  value={proofImages}
                  onChange={(e) => {
                    const n = Math.floor(Number(e.target.value) || 0)
                    setProofImages(Math.min(5, Math.max(0, n)))
                  }}
                  onBlur={() => setProofImages((n) => Math.min(5, Math.max(1, n || 1)))}
                />
                <button type="button" aria-label="One more proof image" disabled={proofImages >= 5}
                  onClick={() => setProofImages((n) => Math.min(5, n + 1))}><Plus size={18} strokeWidth={3} /></button>
              </div>
            </div>
            <div className="vc-proof-quick" role="radiogroup" aria-label="Proof images quick select">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={proofImages === n}
                  className={proofImages === n ? 'vc-proof-quick-active' : ''}
                  onClick={() => setProofImages(n)}>{n}</button>
              ))}
            </div>
            <div className="vc-proof-slots" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={n <= proofImages ? 'vc-proof-slot-visual vc-proof-slot-on' : 'vc-proof-slot-visual'}>
                  <ImagePlus size={14} strokeWidth={2.4} />
                </span>
              ))}
              <span className="vc-proof-slots-note">{proofImages || 0} screenshot{proofImages === 1 ? '' : 's'} required</span>
            </div>
          </div>

          <div className="vc-summary">
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={Target} tone="violet" size="sm" /> Reward per task</span>
              <span>{rewardNum > 0 ? formatTaka(rewardNum) : '—'}</span>
            </div>
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={ReceiptText} tone="blue" size="sm" /> Number of tasks</span>
              <span>{quantityNum >= 1 ? quantityNum : '—'}</span>
            </div>
            <div className="vc-summary-row">
              <span className="vc-sum-label"><Icon3D icon={ImagePlus} tone="teal" size="sm" /> Proof images</span>
              <span>{proofImages >= 1 && proofImages <= 5 ? proofImages : '1–5'}</span>
            </div>
            <div className="vc-summary-row vc-summary-total">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="gold" size="sm" /> Total cost</span>
              <span>
                {totalLoading
                  ? 'Calculating…'
                  : totalCost !== null
                    ? formatTaka(totalCost)
                    : 'Enter reward & quantity'}
              </span>
            </div>
            <div className="vc-summary-row vc-summary-balance">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="green" size="sm" /> Your balance</span>
              <span>{formatTaka(balance)}</span>
            </div>
          </div>

          {insufficient && totalCost !== null ? (
            <Notice tone="warn">
              <TriangleAlert size={16} className="inline-ico" /> Insufficient balance — you need {formatTaka(totalCost - balance)} more.{' '}
              <Link to="/wallet">Deposit from Wallet →</Link>
            </Notice>
          ) : null}

          <Button
            tone="gold"
            block
            type="submit"
            disabled={busy || insufficient || totalCost === null || totalLoading}
          >
            <Rocket size={18} className="inline-ico" />{' '}
            {busy
              ? 'Creating…'
              : totalCost !== null
                ? `Create campaign (${formatTaka(totalCost)})`
                : 'Create campaign'}
          </Button>
        </form>
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={Megaphone} tone="violet" size="sm" /> My video campaigns ({campaigns.length})</h3>
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns yet" body="Create your first video campaign above." />
        ) : (
          campaigns.map((c) => {
            const qty = c.quantity ?? 0
            const done = c.completed_count ?? 0
            const pct = qty > 0 ? Math.min(100, Math.round((done / qty) * 100)) : 0
            return (
              <div key={c.id} className="campaign-card">
                <div className="campaign-card-top">
                  <div className="list-row-title">{c.title}</div>
                  {statusBadge(c.status)}
                </div>
                <div className="list-row-sub campaign-meta">
                  {formatDate(c.created_at)} · Total {formatTaka(c.total_cost)} · {c.proof_images}{' '}
                  proof {c.proof_images === 1 ? 'image' : 'images'}
                  {c.reward_per_task !== null && c.reward_per_task !== undefined
                    ? ` · ${formatTaka(c.reward_per_task)} per task`
                    : ''}
                </div>
                <div className="campaign-chips">
                  <span className="vc-platform-tag">
                    <PlatformIcon platform={c.platform} size="sm" /> {c.platform}
                  </span>
                  <ActionBadges actions={c.required_actions} />
                </div>
                {qty > 0 ? (
                  <div className="campaign-progress">
                    <div className="campaign-progress-label">
                      <span className="vc-sum-label"><Check size={15} strokeWidth={3} className="inline-ico" /> Tasks completed</span>
                      <span>
                        {done}/{qty} done
                      </span>
                    </div>
                    <div className="campaign-progress-bar">
                      <div className="campaign-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={ReceiptText} tone="teal" size="sm" /> Proof submissions to review ({pendingSubs.length})</h3>
        {pendingSubs.length === 0 ? (
          <EmptyState title="Nothing to review" body="Worker proof submissions will appear here." />
        ) : (
          pendingSubs.map((s) => (
            <SubmissionRow
              key={s.id}
              sub={s}
              campaign={campaignById.get(s.campaign_id)}
              busy={busyId === s.id}
              onReview={review}
            />
          ))
        )}
        {reviewedSubs.length > 0 ? (
          <>
            <h4 className="mt">Reviewed ({reviewedSubs.length})</h4>
            {reviewedSubs.slice(0, 20).map((s) => (
              <SubmissionRow key={s.id} sub={s} campaign={campaignById.get(s.campaign_id)} />
            ))}
          </>
        ) : null}
      </Card>
    </>
  )
}

function SubmissionRow({
  sub,
  campaign,
  busy,
  onReview,
}: {
  sub: VideoCampaignSubmission
  campaign?: VideoCampaign
  busy?: boolean
  onReview?: (sub: VideoCampaignSubmission, approve: boolean) => Promise<void>
}) {
  const urls = sub.proof_urls ?? []
  return (
    <div className="campaign-card">
      <div className="campaign-card-head">
        <div className="list-row-main">
          <div className="list-row-title">{campaign?.title ?? 'Campaign'}</div>
          <div className="list-row-sub">
            {sub.worker_email ?? `Worker …${sub.worker_id.slice(-4)}`} · {formatDate(sub.created_at)} ·
            Reward {formatTaka(sub.reward)}
          </div>
          <ActionBadges actions={campaign?.required_actions} />
        </div>
        {statusBadge(sub.status)}
      </div>
      {urls.length > 0 ? (
        <ProofThumbs urls={urls} />
      ) : sub.status === 'approved' ? (
        <p className="small muted vc-proof-deleted"><Trash2 size={14} className="inline-ico" /> Proof deleted after approval</p>
      ) : null}
      {onReview && sub.status === 'pending' ? (
        <div className="row-actions">
          <Button tone="green" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, true)}>
            {busy ? 'Working…' : <><Check size={15} className="inline-ico" /> Approve &amp; pay {formatTaka(sub.reward)}</>}
          </Button>
          <Button tone="danger" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, false)}>
            <X size={15} className="inline-ico" /> Reject
          </Button>
        </div>
      ) : null}
    </div>
  )
}

// ===========================================================================
// Worker: active campaigns feed + proof submission
// ===========================================================================
function WorkerCampaigns() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])
  const [mySubs, setMySubs] = useState<VideoCampaignSubmission[]>([])
  const [openId, setOpenId] = useState('')
  const [platformFilter, setPlatformFilter] = useState<string>('All')
  const [sort, setSort] = useState<'new' | 'reward-high' | 'reward-low'>('new')
  const [files, setFiles] = useState<(File | null)[]>([])
  const [busy, setBusy] = useState(false)

  const load = async () => {
    if (!user) return
    const [campRes, subRes] = await Promise.all([
      supabase
        .from('video_campaigns')
        .select('*')
        .eq('status', 'active')
        .neq('publisher_id', user.id)
        .not('reward_per_task', 'is', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('video_campaign_submissions')
        .select('*')
        .eq('worker_id', user.id)
        .order('created_at', { ascending: false }),
    ])
    if (campRes.error) setError(campRes.error.message)
    setCampaigns((campRes.data ?? []) as VideoCampaign[])
    setMySubs((subRes.data ?? []) as VideoCampaignSubmission[])
    setLoading(false)
  }

  const liveTick = useLiveTick()
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, liveTick])

  const subFor = (campaignId: string) => mySubs.find((s) => s.campaign_id === campaignId)

  const openSubmit = (campaign: VideoCampaign) => {
    if (openId === campaign.id) {
      setOpenId('')
      setFiles([])
    } else {
      setOpenId(campaign.id)
      setFiles(Array.from({ length: campaign.proof_images }, () => null))
    }
    setError('')
    setMsg('')
  }


/** Shrink proof screenshots before upload (max 1080px, JPEG ~0.72) so
 *  storage stays small even with many users. Falls back to original. */
async function compressProof(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1080 / Math.max(bmp.width, bmp.height))
    if (scale >= 1 && file.size < 350_000) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.72))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

  const submitProof = async (campaign: VideoCampaign) => {
    if (!user) return
    if (files.length !== campaign.proof_images || files.some((f) => !f)) {
      setError(
        `Upload exactly ${campaign.proof_images} proof ${campaign.proof_images === 1 ? 'image' : 'images'} to submit.`,
      )
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const urls: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = await compressProof(files[i] as File)
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
      const path = `${user.id}/${campaign.id}-${i + 1}-${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('proof-images').upload(path, file, {
        contentType: file.type || 'image/jpeg',
        upsert: false,
      })
      if (upErr) {
        setBusy(false)
        setError(`Proof image ${i + 1} upload failed: ${upErr.message}`)
        return
      }
      urls.push(supabase.storage.from('proof-images').getPublicUrl(path).data.publicUrl)
    }
    const { error: insErr } = await supabase.from('video_campaign_submissions').insert({
      campaign_id: campaign.id,
      worker_id: user.id,
      worker_email: user.email ?? null,
      action_type: 'all',
      reward: Number(campaign.reward_per_task ?? 0),
      proof_urls: urls,
      status: 'pending',
    })
    setBusy(false)
    if (insErr) {
      setError(
        insErr.message.includes('duplicate') || insErr.message.includes('unique')
          ? 'You already submitted proof for this campaign.'
          : insErr.message,
      )
      return
    }
    setOpenId('')
    setFiles([])
    setMsg('Proof submitted! The publisher will review it — you get paid on approval.')
    showInterstitialAd()
    await load()
  }

  if (loading) return <Spinner small />

  const filterPlatforms = CAMPAIGN_PLATFORMS.filter((p) =>
    campaigns.some((c) => c.platform === p.name),
  )
  const visibleCampaigns = (platformFilter === 'All'
    ? campaigns
    : campaigns.filter((c) => c.platform === platformFilter))
    .slice()
    .sort((a, b) =>
      sort === 'reward-high' ? Number(b.reward_per_task ?? 0) - Number(a.reward_per_task ?? 0)
      : sort === 'reward-low' ? Number(a.reward_per_task ?? 0) - Number(b.reward_per_task ?? 0)
      : +new Date(b.created_at) - +new Date(a.created_at))
  const topThreshold = campaigns.length > 2
    ? [...campaigns].map((c) => Number(c.reward_per_task ?? 0)).sort((a, b) => b - a)[Math.floor(campaigns.length / 4)]
    : Infinity

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}
      <Card className="mt">
        <div className="vc-hero vc-hero-worker">
          <Icon3D icon={Clapperboard} tone="violet" size="lg" />
          <div>
            <h3>Video campaigns — earn Taka</h3>
            <p>
              Open the video, do all the actions shown together, upload the proof
              screenshots and submit. The publisher reviews and pays you on approval.
            </p>
          </div>
        </div>
        {campaigns.length > 0 ? (
          <div className="chip-row vc-filter-row" role="tablist" aria-label="Filter by platform">
            <button
              type="button"
              role="tab"
              aria-selected={platformFilter === 'All'}
              className={`chip vc-platform-chip${platformFilter === 'All' ? ' chip-active' : ''}`}
              onClick={() => setPlatformFilter('All')}
            >
              <Globe size={15} className="inline-ico" /> All platforms
            </button>
            {filterPlatforms.map((p) => (
              <button
                key={p.name}
                type="button"
                role="tab"
                aria-selected={platformFilter === p.name}
                className={`chip vc-platform-chip${platformFilter === p.name ? ' chip-active' : ''}`}
                onClick={() => setPlatformFilter(p.name)}
              >
                <PlatformIcon platform={p.name} size="sm" /> {p.name}
              </button>
            ))}
          </div>
        ) : null}
        {campaigns.length > 0 ? (
          <div className="job-toolbar">
            <span className="job-toolbar-hint">Category: use platform filter above</span>
            <label>
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort jobs">
                <option value="new">Newest first</option>
                <option value="reward-high">Reward: high to low</option>
                <option value="reward-low">Reward: low to high</option>
              </select>
            </label>
          </div>
        ) : null}
        {campaigns.length === 0 ? (
          <EmptyState title="No campaigns right now" body="Publisher video campaigns will appear here." />
        ) : visibleCampaigns.length === 0 ? (
          <EmptyState
            title={`No ${platformFilter} campaigns`}
            body="No video tasks on this platform right now — try All platforms."
          />
        ) : (
          visibleCampaigns.map((c) => {
            const qty = c.quantity ?? 0
            const remaining = Math.max(0, qty - (c.completed_count ?? 0))
            const mine = subFor(c.id)
            const isOpen = openId === c.id
            const actions = c.required_actions ?? []
            return (
              <div key={c.id} className="campaign-card vc-worker-card job-row">
                <div className="campaign-card-head">
                  <span className="vc-tile-platform">
                    <PlatformIcon platform={c.platform} size="lg" />
                  </span>
                  <div className="list-row-main">
                    <div className="list-row-title">
                      {c.title}
                      {Number(c.reward_per_task ?? 0) >= topThreshold ? <span className="top-job-badge">TOP JOB</span> : null}
                    </div>
                    <div className="list-row-sub">
                      Upload {c.proof_images} proof {c.proof_images === 1 ? 'image' : 'images'} ·{' '}
                      {formatDate(c.created_at)}
                    </div>
                  </div>
                  <span className="vc-platform-tag">
                    <PlatformIcon platform={c.platform} size="sm" /> {c.platform}
                  </span>
                </div>

                <div className="job-progress">
                  <span>{c.completed_count ?? 0} OF {qty} completed</span>
                  <div className="job-progress-bar">
                    <div className="job-progress-fill" style={{ width: `${qty > 0 ? Math.min(100, Math.round(((c.completed_count ?? 0) / qty) * 100)) : 0}%` }} />
                  </div>
                  <span className="job-reward">{formatTaka(c.reward_per_task ?? 0)}</span>
                </div>

                <div className="vc-task-box">
                  <div className="vc-task-actions">
                    <span className="vc-task-label">Do together:</span>
                    <ActionBadges actions={actions} />
                  </div>
                  <div className="vc-task-reward">
                    Earn <strong>{formatTaka(c.reward_per_task ?? 0)}</strong>
                    <span className="small muted"> · {remaining} slots left</span>
                  </div>
                </div>

                <div className="row-actions">
                  <Button
                    tone="navy"
                    className="btn-sm"
                    onClick={() => window.open(c.link, '_blank', 'noopener,noreferrer')}
                  >
                    <Play size={15} className="inline-ico" /> Open video
                  </Button>
                  {mine ? (
                    <span className="small vc-my-status">
                      Your proof: {statusBadge(mine.status)}
                      {mine.status === 'pending' ? ' waiting for publisher review' : ''}
                      {mine.status === 'approved' ? ` — ${formatTaka(mine.reward)} paid` : ''}
                      {mine.status === 'rejected' ? ' — rejected by the publisher' : ''}
                    </span>
                  ) : remaining <= 0 ? (
                    <span className="small muted">Full — no slots left</span>
                  ) : (
                    <Button tone="gold" className="btn-sm" onClick={() => openSubmit(c)}>
                      {isOpen ? 'Close' : <><ImagePlus size={15} className="inline-ico" /> Submit proof</>}
                    </Button>
                  )}
                </div>

                {isOpen && !mine ? (
                  <div className="proof-upload-box">
                    <p className="small muted">
                      First do {actions.map((t) => actionMeta(t).label).join(' + ')} on the video,
                      then upload exactly {c.proof_images} proof{' '}
                      {c.proof_images === 1 ? 'image' : 'images'} (screenshot
                      {c.proof_images === 1 ? '' : 's'}). Submit unlocks when{' '}
                      {c.proof_images === 1 ? 'the image is' : 'all images are'} added.
                    </p>
                    <div className="proof-slots">
                      {files.map((file, i) => (
                        <label key={i} className="proof-slot vc-proof-slot">
                          {file ? (
                            <img src={URL.createObjectURL(file)} alt={`Proof ${i + 1} preview`} />
                          ) : (
                            <span className="proof-slot-empty">
                              <ImagePlus size={22} strokeWidth={2.2} />
                              Image {i + 1}
                            </span>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null
                              setFiles((prev) => prev.map((x, j) => (j === i ? f : x)))
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <Button
                      tone="green"
                      block
                      disabled={busy || files.some((f) => !f)}
                      onClick={() => void submitProof(c)}
                    >
                      {busy
                        ? 'Submitting…'
                        : files.some((f) => !f)
                          ? `Add ${files.filter((f) => !f).length} more image${files.filter((f) => !f).length === 1 ? '' : 's'}`
                          : `Submit proof & earn ${formatTaka(c.reward_per_task ?? 0)}`}
                    </Button>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </Card>
    </>
  )
}
