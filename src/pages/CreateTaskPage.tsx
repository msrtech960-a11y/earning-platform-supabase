// ---------------------------------------------------------------------------
// CreateTaskPage — Publisher creates a general task with the SAME
// professional system as video campaigns (William 2026-12-15): platform
// PNG chips, action feature cards (Website visit / Sign up / Download
// app / Install app / Rate / Review + social actions), title & optional
// link, description, task image, reward & quantity, proof images 1-5,
// VPN guideline, summary. The old "Create Task / Boost a Link" tabs are
// gone — Boost and Task are the same thing; one form only. The form is
// embedded directly in Publisher Tasks (like Videos), no create button.
// Money: nothing deducted upfront — publisher approves each proof and
// the reward is deducted from Deposit balance then (migration 0034/0042).
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ImagePlus, Link2, Minus, Plus, ReceiptText, Rocket, ShieldCheck, Target, TriangleAlert, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import type { VideoCampaignActionType, VideoCampaignPlatform } from '../lib/types'
import { Button, Card, Field, Icon3D, Notice, TextInput, formatTaka } from '../components/ui'
import { CampaignImagePicker } from '../components/CampaignImagePicker'
import type { CampaignImageState } from '../components/CampaignImagePicker'
import { deleteCampaignImage, uploadCampaignImage } from '../lib/campaignImage'
import {
  CAMPAIGN_ACTIONS,
  CAMPAIGN_PLATFORMS,
  PLATFORM_ACTIONS,
  PlatformIcon,
  campaignLinkLabel,
} from '../components/VideoCampaigns'

export const TASK_TYPES: { value: string; label: string }[] = [
  { value: 'youtube_watch', label: 'YouTube — Watch video' },
  { value: 'youtube_subscribe', label: 'YouTube — Subscribe' },
  { value: 'youtube_like', label: 'YouTube — Like video' },
  { value: 'youtube_comment', label: 'YouTube — Comment' },
  { value: 'facebook_follow', label: 'Facebook — Follow page' },
  { value: 'facebook_video', label: 'Facebook — Watch video' },
  { value: 'facebook_like', label: 'Facebook — Like post' },
  { value: 'facebook_comment', label: 'Facebook — Comment' },
  { value: 'facebook_share', label: 'Facebook — Share post' },
  { value: 'tiktok_follow', label: 'TikTok — Follow' },
  { value: 'tiktok_like', label: 'TikTok — Like video' },
  { value: 'instagram_follow', label: 'Instagram — Follow' },
  { value: 'instagram_like', label: 'Instagram — Like post' },
  { value: 'telegram_join', label: 'Telegram — Join group/channel' },
  { value: 'website_visit', label: 'Website — Visit' },
  { value: 'website_signup', label: 'Website — Sign up' },
  { value: 'website_download', label: 'Website — Download app' },
  { value: 'app_install', label: 'App — Install app' },
  { value: 'app_rate', label: 'App — Rate app' },
  { value: 'app_review', label: 'App — Write review' },
  { value: 'website_comment', label: 'Website — Comment' },
  { value: 'other', label: 'Other' },
]

export const COUNTRIES = [
  'Any country',
  'USA',
  'United Kingdom',
  'Canada',
  'Australia',
  'Germany',
  'France',
  'India',
  'Bangladesh',
  'Pakistan',
  'Indonesia',
  'Philippines',
  'Brazil',
  'Nigeria',
  'Turkey',
]

/** Task platforms = video platforms + Website (Tasks only). */
export const TASK_PLATFORMS: { name: VideoCampaignPlatform }[] = [
  ...CAMPAIGN_PLATFORMS.filter((p) => p.name !== 'Other'),
  { name: 'Website' },
  { name: 'Other' },
]

/** Action features per platform for general tasks. Website/Other get
 *  the app features; social platforms keep their real actions. */
export const TASK_PLATFORM_ACTIONS: Record<string, VideoCampaignActionType[]> = {
  ...PLATFORM_ACTIONS,
  Website: ['visit', 'signup', 'download', 'install', 'rate', 'review', 'click', 'comment', 'share'],
  Other: ['visit', 'signup', 'download', 'install', 'rate', 'review', 'click', 'share', 'follow'],
}

export function taskActionsForPlatform(platform: string) {
  const allowed = TASK_PLATFORM_ACTIONS[platform] ?? TASK_PLATFORM_ACTIONS.Other
  return CAMPAIGN_ACTIONS.filter((a) => allowed.includes(a.type))
}

function taskTypeFor(platform: string, actions: string[]): string {
  const first = actions[0] ?? 'other'
  if (platform === 'Website') {
    if (first === 'signup') return 'website_signup'
    if (first === 'download') return 'website_download'
    if (first === 'install') return 'app_install'
    if (first === 'rate') return 'app_rate'
    if (first === 'review') return 'app_review'
    if (first === 'comment') return 'website_comment'
    return 'website_visit'
  }
  if (first === 'download') return 'website_download'
  if (first === 'install') return 'app_install'
  if (first === 'rate') return 'app_rate'
  if (first === 'review') return 'app_review'
  if (first === 'signup') return 'website_signup'
  const slug = platform.toLowerCase().replace(/[^a-z]/g, '')
  return `${slug}_${first}`
}

const EMPTY_SELECTED: Record<VideoCampaignActionType, boolean> = {
  view: true, like: false, comment: false, share: false, subscribe: false,
  follow: false, repost: false, join: false, save: false, click: false,
  visit: false, signup: false, download: false, install: false, rate: false, review: false,
}

export function CreateTaskForm({ onCreated }: { onCreated?: () => void }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [platform, setPlatform] = useState<VideoCampaignPlatform>('YouTube')
  const [selected, setSelected] = useState<Record<VideoCampaignActionType, boolean>>({ ...EMPTY_SELECTED })
  const [title, setTitle] = useState('')
  const [link, setLink] = useState('')
  const [addLink, setAddLink] = useState(true)
  const [description, setDescription] = useState('')
  const [reward, setReward] = useState('')
  const [quantity, setQuantity] = useState('')
  const [proofImages, setProofImages] = useState(1)
  const [vpnRequired, setVpnRequired] = useState(false)
  const [vpnNote, setVpnNote] = useState('')
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })
  const [balance, setBalance] = useState(0)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const rewardNum = Math.round((Number(reward) || 0) * 100) / 100
  const quantityNum = Math.floor(Number(quantity) || 0)
  const availableActions = useMemo(() => taskActionsForPlatform(platform), [platform])
  const selectedActions = useMemo(
    () => availableActions.filter((a) => selected[a.type]).map((a) => a.type),
    [availableActions, selected],
  )
  const totalCost = rewardNum > 0 && quantityNum >= 1
    ? Math.round(rewardNum * quantityNum * 100) / 100
    : null
  const insufficient = totalCost !== null && totalCost > balance

  useEffect(() => {
    if (!user) return
    void fetchWallet(user.id).then((w) => {
      setBalance(Number(w?.publisher_balance ?? 0))
    })
  }, [user?.id])

  const pickPlatform = (name: VideoCampaignPlatform) => {
    setPlatform(name)
    const allowed = TASK_PLATFORM_ACTIONS[name] ?? TASK_PLATFORM_ACTIONS.Other
    setSelected((prev) => {
      const next = { ...prev }
      for (const a of CAMPAIGN_ACTIONS) if (!allowed.includes(a.type)) next[a.type] = false
      if (!allowed.some((t) => next[t])) next[allowed[0]] = true
      return next
    })
  }

  const createTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    setError('')
    setMsg('')
    if (selectedActions.length === 0) return setError(`Select at least one ${platform} action.`)
    if (!title.trim()) return setError('Enter the title.')
    if (addLink && !link.trim().startsWith('http')) {
      return setError(`${campaignLinkLabel(platform, selectedActions)} must start with http:// or https:// — or turn off Add link.`)
    }
    if (!addLink && !description.trim()) {
      return setError('Without a link, write a description so workers can search and find it themselves.')
    }
    if (!(rewardNum > 0) || rewardNum > 100000) return setError('Enter the reward per task (Tk).')
    if (quantityNum < 1) return setError('Enter how many tasks you want.')
    if (proofImages < 1 || proofImages > 5) return setError('Proof images must be between 1 and 5.')

    setBusy(true)
    let imageUrl: string | null = null
    if (imageState.file) {
      try {
        imageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (err) {
        setBusy(false)
        return setError(err instanceof Error ? err.message : 'Image upload failed.')
      }
    }
    const base = {
      title: title.trim(),
      description: description.trim(),
      type: taskTypeFor(platform, selectedActions),
      platform,
      url: addLink ? link.trim() : null,
      ...(imageUrl ? { image_url: imageUrl } : {}),
      reward: rewardNum,
      country: null,
      proxy: vpnRequired,
      status: 'draft',
      created_by: user.id,
    }
    let ins = await supabase
      .from('tasks')
      .insert({
        ...base,
        required_actions: selectedActions,
        proof_images: proofImages,
        quantity: quantityNum,
        vpn_required: vpnRequired,
        vpn_note: vpnRequired ? vpnNote.trim() : '',
      })
      .select('id')
      .single()
    // Before migration 0042 the professional columns do not exist yet:
    // retry without them so creating still works (full system activates
    // the moment 0042 is run).
    if (ins.error && /required_actions|proof_images|quantity|vpn_|schema cache|column/i.test(ins.error.message)) {
      ins = await supabase.from('tasks').insert(base).select('id').single()
    }
    if (ins.error || !ins.data) {
      if (imageUrl) await deleteCampaignImage(imageUrl)
      setBusy(false)
      return setError(ins.error?.message ?? 'Could not create the task.')
    }
    const { error: pubErr } = await supabase
      .from('tasks')
      .update({ status: 'active' })
      .eq('id', ins.data.id)
    setBusy(false)
    if (pubErr) return setError(`Saved as draft, but publishing failed: ${pubErr.message}`)
    setMsg('Task created and live for workers! You pay only when you approve proof.')
    setTitle('')
    setLink('')
    setDescription('')
    setReward('')
    setQuantity('')
    setVpnRequired(false)
    setVpnNote('')
    setImageState({ file: null, removed: false })
    if (onCreated) onCreated()
    else navigate('/tasks')
  }

  return (
    <>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}
      <Card className="mt vc-create-card">
        <form onSubmit={createTask}>
          <div className="vc-step">
            <span className="vc-step-num">1</span>
            <span className="vc-step-title">Platform</span>
            <span className="vc-step-hint">select one</span>
          </div>
          <div className="chip-row" role="radiogroup" aria-label="Platform">
            {TASK_PLATFORMS.map((p) => (
              <button
                key={p.name}
                type="button"
                role="radio"
                aria-checked={platform === p.name}
                className={`chip vc-platform-chip${platform === p.name ? ' chip-active' : ''}`}
                onClick={() => pickPlatform(p.name)}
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
            {availableActions.map((a) => (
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
            <span className="vc-step-title">Title &amp; link</span>
            <span className="vc-step-hint">link optional</span>
          </div>
          <Field label="Title">
            <TextInput
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={platform === 'Website' ? 'Website / app name' : 'Task title'}
              maxLength={200}
            />
          </Field>
          <div className="vc-vpn-box">
            <button type="button" role="switch" aria-checked={addLink}
              className={`vc-vpn-toggle${addLink ? ' vc-vpn-on' : ''}`}
              onClick={() => setAddLink((v) => !v)}>
              <span className="vc-vpn-toggle-text">
                <Icon3D icon={Link2} tone={addLink ? 'blue' : 'grey'} size="sm" />
                <span><strong>Add link</strong><small>{addLink ? campaignLinkLabel(platform, selectedActions) : 'No link — workers search it themselves'}</small></span>
              </span>
              <span className="vc-switch" aria-hidden="true"><span /></span>
            </button>
            {addLink ? (
              <Field label={campaignLinkLabel(platform, selectedActions)}>
                <TextInput
                  type="url"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://…"
                />
              </Field>
            ) : null}
          </div>
          <Field label={addLink ? 'Description (optional)' : 'Description — how workers find it'}>
            <textarea
              className="input vc-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={addLink
                ? 'Guideline for workers — e.g. sign up, download the app, screenshot the home screen…'
                : 'e.g. Search the app name on Play Store, install it, sign up and screenshot…'}
              maxLength={2000}
              rows={3}
            />
          </Field>

          <CampaignImagePicker state={imageState} onChange={setImageState} label="Task image (optional)" />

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

          <div className="vc-step">
            <span className="vc-step-num">6</span>
            <span className="vc-step-title">VPN</span>
            <span className="vc-step-hint">worker guideline</span>
          </div>
          <div className="vc-vpn-box">
            <button type="button" role="switch" aria-checked={vpnRequired}
              className={`vc-vpn-toggle${vpnRequired ? ' vc-vpn-on' : ''}`}
              onClick={() => setVpnRequired((v) => !v)}>
              <span className="vc-vpn-toggle-text">
                <Icon3D icon={ShieldCheck} tone={vpnRequired ? 'green' : 'grey'} size="sm" />
                <span><strong>VPN required</strong><small>{vpnRequired ? 'Worker must use VPN' : 'No VPN needed'}</small></span>
              </span>
              <span className="vc-switch" aria-hidden="true"><span /></span>
            </button>
            {vpnRequired ? (
              <Field label="VPN country / note">
                <TextInput value={vpnNote} onChange={(e) => setVpnNote(e.target.value)}
                  placeholder="e.g. USA VPN" maxLength={200} />
              </Field>
            ) : null}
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
              <span>{totalCost !== null ? formatTaka(totalCost) : 'Enter reward & quantity'}</span>
            </div>
            <div className="vc-summary-row vc-summary-balance">
              <span className="vc-sum-label"><Icon3D icon={Wallet} tone="green" size="sm" /> Deposit balance</span>
              <span>{formatTaka(balance)}</span>
            </div>
          </div>

          {insufficient && totalCost !== null ? (
            <Notice tone="warn">
              <TriangleAlert size={16} className="inline-ico" /> Total is more than your Deposit balance — you pay per approval, deposit {formatTaka(totalCost - balance)} more to approve all.{' '}
              <Link to="/wallet">Deposit from Wallet →</Link>
            </Notice>
          ) : null}

          <Button tone="gold" block type="submit" disabled={busy || totalCost === null}>
            <Rocket size={18} className="inline-ico" />{' '}
            {busy ? 'Creating…' : totalCost !== null ? `Create task (${formatTaka(totalCost)})` : 'Create task'}
          </Button>
        </form>
      </Card>
    </>
  )
}

export function CreateTaskPage() {
  const { mode } = useAuth()
  if (mode !== 'publisher') {
    return (
      <div className="page">
        <Card>
          <Notice tone="warn">
            Switch to Publisher mode in Account to create tasks.
          </Notice>
          <Link to="/account">
            <Button tone="gold" block>
              Go to Account → switch to Publisher
            </Button>
          </Link>
        </Card>
      </div>
    )
  }
  return (
    <div className="page">
      <CreateTaskForm />
    </div>
  )
}
