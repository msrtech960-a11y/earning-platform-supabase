// ---------------------------------------------------------------------------
// VideoCampaigns — Publisher video campaigns (migration 0009).
// Publisher: pick ONE platform, one or more actions (view/like/comment/
// share) with reward + quantity each, proof-image count 1-5. Live total =
// sum(reward x quantity) + proof charge (admin-set per-image price x
// images x total quantity). The server (create_video_campaign RPC)
// recomputes and deducts upfront — the client total is display only.
// Worker: active campaigns, open the link, upload EXACTLY the required
// number of proof images, submit. Publisher approves/rejects; approval
// pays the worker via approve_video_submission RPC.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchSettings, fetchWallet, settingNum } from '../lib/data'
import type {
  VideoCampaign,
  VideoCampaignActionType,
  VideoCampaignPlatform,
  VideoCampaignSubmission,
} from '../lib/types'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  Spinner,
  TextInput,
  formatDate,
  formatTaka,
  statusBadge,
} from './ui'

export const CAMPAIGN_PLATFORMS: VideoCampaignPlatform[] = [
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
  'Website',
  'Other',
]

export const CAMPAIGN_ACTIONS: { type: VideoCampaignActionType; label: string; emoji: string }[] = [
  { type: 'view', label: 'View', emoji: '👁' },
  { type: 'like', label: 'Like', emoji: '👍' },
  { type: 'comment', label: 'Comment', emoji: '💬' },
  { type: 'share', label: 'Share', emoji: '🔗' },
]

function actionMeta(type: VideoCampaignActionType) {
  return CAMPAIGN_ACTIONS.find((a) => a.type === type) ?? CAMPAIGN_ACTIONS[0]
}

interface RpcResult {
  ok: boolean
  reason?: string
  [key: string]: unknown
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
  const [proofPrice, setProofPrice] = useState(0.5)
  const [balance, setBalance] = useState(0)
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])
  const [submissions, setSubmissions] = useState<VideoCampaignSubmission[]>([])
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState('')

  // Form state
  const [platform, setPlatform] = useState<VideoCampaignPlatform>('YouTube')
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [selected, setSelected] = useState<Record<VideoCampaignActionType, boolean>>({
    view: true,
    like: false,
    comment: false,
    share: false,
  })
  const [rewards, setRewards] = useState<Record<VideoCampaignActionType, string>>({
    view: '',
    like: '',
    comment: '',
    share: '',
  })
  const [quantities, setQuantities] = useState<Record<VideoCampaignActionType, string>>({
    view: '',
    like: '',
    comment: '',
    share: '',
  })
  const [proofImages, setProofImages] = useState(1)

  const load = async () => {
    if (!user) return
    const [settings, wallet, campRes] = await Promise.all([
      fetchSettings(),
      fetchWallet(user.id),
      supabase
        .from('video_campaigns')
        .select('*')
        .eq('publisher_id', user.id)
        .order('created_at', { ascending: false }),
    ])
    setProofPrice(settingNum(settings, 'proof_image_price', 0.5))
    setBalance(Number(wallet?.balance ?? 0))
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

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const lines = useMemo(
    () =>
      CAMPAIGN_ACTIONS.filter((a) => selected[a.type]).map((a) => {
        const reward = Number(rewards[a.type]) || 0
        const quantity = Math.floor(Number(quantities[a.type]) || 0)
        return { ...a, reward, quantity, cost: reward * quantity }
      }),
    [selected, rewards, quantities],
  )
  const totalQuantity = lines.reduce((s, l) => s + l.quantity, 0)
  const actionsCost = lines.reduce((s, l) => s + l.cost, 0)
  const proofCharge = proofPrice * proofImages * totalQuantity
  const grandTotal = actionsCost + proofCharge
  const insufficient = grandTotal > 0 && grandTotal > balance

  const createCampaign = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setMsg('')
    if (!title.trim()) return setError('Enter the video title.')
    if (!link.trim().startsWith('http')) return setError('Video link must start with http:// or https://')
    if (lines.length === 0) return setError('Select at least one action (View, Like, Comment or Share).')
    for (const l of lines) {
      if (!(l.reward > 0)) return setError(`Enter the reward per ${l.label.toLowerCase()} (Tk).`)
      if (!(l.quantity >= 1)) return setError(`Enter how many ${l.label.toLowerCase()}s you want.`)
    }
    if (insufficient) {
      return setError(
        `Insufficient balance: this campaign costs ${formatTaka(grandTotal)} but your balance is ${formatTaka(balance)}. Deposit first, then create the campaign.`,
      )
    }
    setBusy(true)
    const { data, error: rpcErr } = await supabase.rpc('create_video_campaign', {
      p_platform: platform,
      p_title: title.trim(),
      p_link: link.trim(),
      p_actions: lines.map((l) => ({ type: l.type, reward: l.reward, quantity: l.quantity })),
      p_proof_images: proofImages,
    })
    setBusy(false)
    if (rpcErr) return setError(rpcErr.message)
    const result = data as RpcResult | null
    if (!result?.ok) {
      if (result?.reason === 'insufficient_balance') {
        return setError(
          `Insufficient balance: this campaign costs ${formatTaka(Number(result.total_cost ?? grandTotal))} but your balance is ${formatTaka(Number(result.balance ?? balance))}. Deposit first, then create the campaign.`,
        )
      }
      return setError(`Could not create the campaign (${result?.reason ?? 'unknown error'}).`)
    }
    setMsg(
      `🎉 Campaign created and live for workers! ${formatTaka(Number(result.total_cost ?? grandTotal))} was deducted from your balance.`,
    )
    setTitle('')
    setLink('')
    setRewards({ view: '', like: '', comment: '', share: '' })
    setQuantities({ view: '', like: '', comment: '', share: '' })
    await load()
  }

  const review = async (sub: VideoCampaignSubmission, approve: boolean) => {
    setError('')
    setMsg('')
    setBusyId(sub.id)
    const { data, error: rpcErr } = await supabase.rpc(
      approve ? 'approve_video_submission' : 'reject_video_submission',
      { p_submission_id: sub.id },
    )
    setBusyId('')
    if (rpcErr) return setError(rpcErr.message)
    const result = data as RpcResult | null
    if (!result?.ok) {
      return setError(
        result?.reason === 'action_full'
          ? 'That action is already full — this submission cannot be approved.'
          : `Could not ${approve ? 'approve' : 'reject'} (${result?.reason ?? 'unknown error'}).`,
      )
    }
    setMsg(
      approve
        ? `✅ Approved — ${formatTaka(sub.reward)} paid to the worker.`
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

      <Card className="mt">
        <h3>🚀 Create a video campaign</h3>
        <p className="muted small">
          Pick a platform and what workers must do — view, like, comment, share (one or all).
          You pay upfront from your balance; workers are paid when you approve their proof.
        </p>
        <form onSubmit={createCampaign}>
          <Field label="1️⃣ Platform (select one)">
            <div className="chip-row" role="radiogroup" aria-label="Platform">
              {CAMPAIGN_PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={platform === p}
                  className={`chip${platform === p ? ' chip-active' : ''}`}
                  onClick={() => setPlatform(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </Field>

          <Field label="2️⃣ Actions (select one or all)">
            <div className="chip-row">
              {CAMPAIGN_ACTIONS.map((a) => (
                <button
                  key={a.type}
                  type="button"
                  aria-pressed={selected[a.type]}
                  className={`chip chip-action${selected[a.type] ? ' chip-active' : ''}`}
                  onClick={() => setSelected((prev) => ({ ...prev, [a.type]: !prev[a.type] }))}
                >
                  {a.emoji} {a.label} {selected[a.type] ? '✓' : ''}
                </button>
              ))}
            </div>
          </Field>

          {lines.map((l) => (
            <div key={l.type} className="campaign-action-box">
              <div className="campaign-action-head">
                {l.emoji} {l.label}
                {l.cost > 0 ? <span className="campaign-action-cost">{formatTaka(l.cost)}</span> : null}
              </div>
              <div className="campaign-action-inputs">
                <Field label={`Reward per ${l.label.toLowerCase()} (Tk)`}>
                  <TextInput
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={rewards[l.type]}
                    onChange={(e) => setRewards((prev) => ({ ...prev, [l.type]: e.target.value }))}
                    placeholder="2"
                  />
                </Field>
                <Field label={`How many ${l.label.toLowerCase()}s?`}>
                  <TextInput
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={quantities[l.type]}
                    onChange={(e) => setQuantities((prev) => ({ ...prev, [l.type]: e.target.value }))}
                    placeholder="100"
                  />
                </Field>
              </div>
            </div>
          ))}

          <Field label="3️⃣ Video title">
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

          <Field
            label="4️⃣ Proof images the worker must upload"
            hint={`Each proof image costs ${formatTaka(proofPrice)} per completion. The worker cannot submit without exactly this many images.`}
          >
            <div className="chip-row" role="radiogroup" aria-label="Proof images">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={proofImages === n}
                  className={`chip${proofImages === n ? ' chip-active' : ''}`}
                  onClick={() => setProofImages(n)}
                >
                  🖼 {n} {n === 1 ? 'image' : 'images'}
                </button>
              ))}
            </div>
          </Field>

          <div className="campaign-breakdown">
            {lines.map((l) => (
              <div key={l.type} className="campaign-breakdown-row">
                <span>
                  {l.emoji} {l.label}: {formatTaka(l.reward)} × {l.quantity}
                </span>
                <span>{formatTaka(l.cost)}</span>
              </div>
            ))}
            <div className="campaign-breakdown-row">
              <span>
                🖼 Proof charge: {formatTaka(proofPrice)} × {proofImages}{' '}
                {proofImages === 1 ? 'image' : 'images'} × {totalQuantity} completions
              </span>
              <span>{formatTaka(proofCharge)}</span>
            </div>
            <div className="campaign-breakdown-row campaign-breakdown-total">
              <span>💰 Total cost</span>
              <span>{formatTaka(grandTotal)}</span>
            </div>
            <div className="campaign-breakdown-row">
              <span>👛 Your balance</span>
              <span>{formatTaka(balance)}</span>
            </div>
          </div>

          {insufficient ? (
            <Notice tone="warn">
              ⚠️ Insufficient balance — you need {formatTaka(grandTotal - balance)} more.{' '}
              <Link to="/wallet">Deposit from Wallet →</Link>
            </Notice>
          ) : null}

          <Button tone="gold" block type="submit" disabled={busy || insufficient || grandTotal <= 0}>
            {busy ? 'Creating…' : `Create campaign (${formatTaka(grandTotal)})`}
          </Button>
        </form>
      </Card>

      <Card className="mt">
        <h3>📢 My video campaigns ({campaigns.length})</h3>
        {campaigns.length === 0 ? (
          <EmptyState title="🚀 No campaigns yet" body="Create your first video campaign above." />
        ) : (
          campaigns.map((c) => (
            <div key={c.id} className="campaign-card">
              <div className="campaign-card-head">
                <div className="list-row-main">
                  <div className="list-row-title">{c.title}</div>
                  <div className="list-row-sub">
                    {formatDate(c.created_at)} · Total {formatTaka(c.total_cost)} · 🖼 {c.proof_images}{' '}
                    proof {c.proof_images === 1 ? 'image' : 'images'} ({formatTaka(c.proof_charge)})
                  </div>
                </div>
                <Badge tone="navy">{c.platform}</Badge>
                {statusBadge(c.status)}
              </div>
              {(c.actions ?? []).map((a) => {
                const meta = actionMeta(a.type)
                const pct = a.quantity > 0 ? Math.min(100, Math.round((a.completed / a.quantity) * 100)) : 0
                return (
                  <div key={a.type} className="campaign-progress">
                    <div className="campaign-progress-label">
                      <span>
                        {meta.emoji} {meta.label} · {formatTaka(a.reward)} each
                      </span>
                      <span>
                        {a.completed}/{a.quantity} done
                      </span>
                    </div>
                    <div className="campaign-progress-bar">
                      <div className="campaign-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          ))
        )}
      </Card>

      <Card className="mt">
        <h3>🧾 Proof submissions to review ({pendingSubs.length})</h3>
        {pendingSubs.length === 0 ? (
          <EmptyState title="📭 Nothing to review" body="Worker proof submissions will appear here." />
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
  const meta = actionMeta(sub.action_type)
  return (
    <div className="campaign-card">
      <div className="campaign-card-head">
        <div className="list-row-main">
          <div className="list-row-title">
            {meta.emoji} {meta.label} — {campaign?.title ?? 'Campaign'}
          </div>
          <div className="list-row-sub">
            {sub.worker_email ?? `Worker …${sub.worker_id.slice(-4)}`} · {formatDate(sub.created_at)} ·
            Reward {formatTaka(sub.reward)}
          </div>
        </div>
        {statusBadge(sub.status)}
      </div>
      <div className="proof-thumbs">
        {(sub.proof_urls ?? []).map((url, i) => (
          <a key={i} href={url} target="_blank" rel="noopener noreferrer">
            <img src={url} alt={`Proof ${i + 1}`} loading="lazy" />
          </a>
        ))}
      </div>
      {onReview && sub.status === 'pending' ? (
        <div className="row-actions">
          <Button tone="green" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, true)}>
            {busy ? 'Working…' : `✅ Approve & pay ${formatTaka(sub.reward)}`}
          </Button>
          <Button tone="danger" className="btn-sm" disabled={busy} onClick={() => void onReview(sub, false)}>
            ❌ Reject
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
  const [openKey, setOpenKey] = useState('')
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

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const subFor = (campaignId: string, type: VideoCampaignActionType) =>
    mySubs.find((s) => s.campaign_id === campaignId && s.action_type === type)

  const openSubmit = (campaign: VideoCampaign, type: VideoCampaignActionType) => {
    const key = `${campaign.id}:${type}`
    if (openKey === key) {
      setOpenKey('')
      setFiles([])
    } else {
      setOpenKey(key)
      setFiles(Array.from({ length: campaign.proof_images }, () => null))
    }
    setError('')
    setMsg('')
  }

  const submitProof = async (campaign: VideoCampaign, type: VideoCampaignActionType, reward: number) => {
    if (!user) return
    if (files.length !== campaign.proof_images || files.some((f) => !f)) {
      setError(`Upload exactly ${campaign.proof_images} proof ${campaign.proof_images === 1 ? 'image' : 'images'} to submit.`)
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const urls: string[] = []
    for (let i = 0; i < files.length; i++) {
      const file = files[i] as File
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
      const path = `${user.id}/${campaign.id}-${type}-${i + 1}-${Date.now()}.${ext}`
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
      action_type: type,
      reward,
      proof_urls: urls,
      status: 'pending',
    })
    setBusy(false)
    if (insErr) {
      setError(
        insErr.message.includes('duplicate') || insErr.message.includes('unique')
          ? 'You already submitted proof for this action.'
          : insErr.message,
      )
      return
    }
    setOpenKey('')
    setFiles([])
    setMsg('🎉 Proof submitted! The publisher will review it — you get paid on approval.')
    await load()
  }

  if (loading) return <Spinner small />

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}
      <Card className="mt">
        <h3>🚀 Video campaigns — earn Taka</h3>
        <p className="muted small">
          Open the video, do the action (view / like / comment / share), upload the proof
          screenshots and submit. The publisher reviews and pays you on approval.
        </p>
        {campaigns.length === 0 ? (
          <EmptyState title="📭 No campaigns right now" body="Publisher video campaigns will appear here." />
        ) : (
          campaigns.map((c) => (
            <div key={c.id} className="campaign-card">
              <div className="campaign-card-head">
                <div className="list-row-main">
                  <div className="list-row-title">{c.title}</div>
                  <div className="list-row-sub">
                    🖼 Upload {c.proof_images} proof {c.proof_images === 1 ? 'image' : 'images'} ·{' '}
                    {formatDate(c.created_at)}
                  </div>
                </div>
                <Badge tone="navy">{c.platform}</Badge>
              </div>
              <div className="row-actions">
                <Button
                  tone="navy"
                  className="btn-sm"
                  onClick={() => window.open(c.link, '_blank', 'noopener,noreferrer')}
                >
                  ▶️ Open video
                </Button>
              </div>
              {(c.actions ?? []).map((a) => {
                const meta = actionMeta(a.type)
                const remaining = Math.max(0, a.quantity - a.completed)
                const mine = subFor(c.id, a.type)
                const key = `${c.id}:${a.type}`
                const isOpen = openKey === key
                return (
                  <div key={a.type} className="campaign-action-row">
                    <div className="campaign-action-row-main">
                      <span>
                        {meta.emoji} {meta.label} — earn <strong>{formatTaka(a.reward)}</strong>
                      </span>
                      <span className="small muted">{remaining} left</span>
                    </div>
                    {mine ? (
                      <span className="small">
                        Your proof: {statusBadge(mine.status)}
                        {mine.status === 'pending' ? ' waiting for publisher review' : ''}
                        {mine.status === 'approved' ? ` — ${formatTaka(mine.reward)} paid ✅` : ''}
                      </span>
                    ) : remaining <= 0 ? (
                      <span className="small muted">Full — no slots left</span>
                    ) : (
                      <Button tone="gold" className="btn-sm" onClick={() => openSubmit(c, a.type)}>
                        {isOpen ? 'Close' : '📸 Submit proof'}
                      </Button>
                    )}
                    {isOpen && !mine ? (
                      <div className="proof-upload-box">
                        <p className="small muted">
                          Upload exactly {c.proof_images} proof{' '}
                          {c.proof_images === 1 ? 'image' : 'images'} (screenshot of your {meta.label.toLowerCase()}).
                          Submit unlocks when all {c.proof_images} are added.
                        </p>
                        <div className="proof-slots">
                          {files.map((file, i) => (
                            <label key={i} className="proof-slot">
                              {file ? (
                                <img src={URL.createObjectURL(file)} alt={`Proof ${i + 1} preview`} />
                              ) : (
                                <span>🖼<br />Image {i + 1}</span>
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
                          onClick={() => void submitProof(c, a.type, Number(a.reward))}
                        >
                          {busy
                            ? 'Submitting…'
                            : files.some((f) => !f)
                              ? `Add ${files.filter((f) => !f).length} more image${files.filter((f) => !f).length === 1 ? '' : 's'}`
                              : `Submit proof & earn ${formatTaka(a.reward)}`}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ))
        )}
      </Card>
    </>
  )
}
