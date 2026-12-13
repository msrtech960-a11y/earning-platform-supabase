// ---------------------------------------------------------------------------
// CreateTaskPage — create a task (draft or publish) or boost a link.
// RLS allows users to INSERT tasks only as 'draft', so Publish inserts as
// draft then updates the row to 'active'. Boosts are inserted as 'pending';
// nothing is charged until the admin approves and funds the boost
// (the money move is the Edge Function, next phase).
// ---------------------------------------------------------------------------
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, Card, Field, Notice, PageHead, SelectInput, TextArea, TextInput, formatTaka } from '../components/ui'
import { CampaignImagePicker } from '../components/CampaignImagePicker'
import type { CampaignImageState } from '../components/CampaignImagePicker'
import { deleteCampaignImage, uploadCampaignImage } from '../lib/campaignImage'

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

const BOOST_PLATFORMS = ['YouTube', 'Facebook', 'TikTok', 'Other'] as const

function platformForType(type: string): string {
  if (type.startsWith('youtube_')) return 'YouTube'
  if (type.startsWith('facebook_')) return 'Facebook'
  if (type.startsWith('tiktok_')) return 'TikTok'
  if (type.startsWith('instagram_')) return 'Instagram'
  if (type.startsWith('telegram_')) return 'Telegram'
  if (type.startsWith('website_')) return 'Website'
  return 'General'
}

export function CreateTaskPage() {
  const { user, mode } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'task' | 'boost'>('task')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState('youtube_watch')
  const [link, setLink] = useState('')
  const [reward, setReward] = useState('')
  const [country, setCountry] = useState('Any country')
  const [proxy, setProxy] = useState(false)
  const [imageState, setImageState] = useState<CampaignImageState>({ file: null, removed: false })
  const [boostTitle, setBoostTitle] = useState('')
  const [boostLink, setBoostLink] = useState('')
  const [boostPlatform, setBoostPlatform] = useState<(typeof BOOST_PLATFORMS)[number]>('YouTube')
  const [rewardPerView, setRewardPerView] = useState('')
  const [watchSeconds, setWatchSeconds] = useState('30')
  const [totalViews, setTotalViews] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const saveTask = async (publish: boolean) => {
    if (!user) return
    const rewardNum = Number(reward)
    if (!title.trim()) {
      setError('Enter a title.')
      return
    }
    if (!Number.isFinite(rewardNum) || rewardNum <= 0 || rewardNum > 100000) {
      setError('Reward must be more than 0 and at most 100,000 Tk.')
      return
    }
    if (link.trim() && !link.trim().startsWith('http')) {
      setError('Link must start with http:// or https://')
      return
    }
    setError('')
    setBusy(true)
    let imageUrl: string | null = null
    if (imageState.file) {
      try {
        imageUrl = await uploadCampaignImage(user.id, imageState.file)
      } catch (e) {
        setBusy(false)
        setError(e instanceof Error ? e.message : 'Image upload failed.')
        return
      }
    }
    const { data, error: insErr } = await supabase
      .from('tasks')
      .insert({
        title: title.trim(),
        description: description.trim(),
        type,
        platform: platformForType(type),
        url: link.trim() || null,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        reward: rewardNum,
        country: country === 'Any country' ? null : country,
        proxy,
        status: 'draft',
        created_by: user.id,
      })
      .select('id')
      .single()
    if (insErr || !data) {
      if (imageUrl) await deleteCampaignImage(imageUrl)
      setBusy(false)
      setError(
        imageUrl && /image_url|schema cache|column/i.test(insErr?.message ?? '')
          ? 'Task image is not active yet — migration 0028 must be run first.'
          : (insErr?.message ?? 'Could not save the task.'),
      )
      return
    }
    if (publish) {
      const { error: pubErr } = await supabase
        .from('tasks')
        .update({ status: 'active' })
        .eq('id', data.id)
      setBusy(false)
      if (pubErr) {
        setError(`Saved as draft, but publishing failed: ${pubErr.message}`)
        return
      }
    } else {
      setBusy(false)
    }
    navigate('/tasks')
  }

  const saveBoost = async () => {
    if (!user) return
    const rpv = Number(rewardPerView)
    const views = Math.floor(Number(totalViews))
    const secs = Math.floor(Number(watchSeconds))
    if (!boostTitle.trim()) {
      setError('Enter a title.')
      return
    }
    if (!boostLink.trim().startsWith('http')) {
      setError('Link must start with http:// or https://')
      return
    }
    if (!Number.isFinite(rpv) || rpv <= 0 || rpv > 100) {
      setError('Reward per view must be more than 0 and at most 100 Tk.')
      return
    }
    if (!Number.isFinite(views) || views < 1 || views > 1000) {
      setError('Total views must be between 1 and 1000.')
      return
    }
    if (!Number.isFinite(secs) || secs < 5 || secs > 180) {
      setError('Watch time must be between 5 and 180 seconds.')
      return
    }
    setError('')
    setBusy(true)
    const { error: insErr } = await supabase.from('boosts').insert({
      user_id: user.id,
      user_email: user.email ?? null,
      title: boostTitle.trim(),
      link: boostLink.trim(),
      platform: boostPlatform,
      reward_per_view: rpv,
      required_watch_seconds: secs,
      total_views: views,
      total_cost: rpv * views,
      completed_views: 0,
      spent: 0,
      status: 'pending',
    })
    setBusy(false)
    if (insErr) {
      setError(insErr.message)
      return
    }
    navigate('/tasks')
  }

  const onTaskSubmit = (e: FormEvent) => {
    e.preventDefault()
    void saveTask(false)
  }

  const onBoostSubmit = (e: FormEvent) => {
    e.preventDefault()
    void saveBoost()
  }

  const boostCost =
    Number(rewardPerView) > 0 && Number(totalViews) > 0
      ? Number(rewardPerView) * Math.floor(Number(totalViews))
      : 0

  if (mode !== 'publisher') {
    return (
      <div className="page">
        <PageHead title="Create a task or boost a link" />
        <Card>
          <Notice tone="warn">
             Switch to Publisher mode in Account to create tasks and boost links.
          </Notice>
          <p className="small muted">
            You are in  Worker mode now — workers complete tasks and watch videos to earn.
            Publishers deposit Taka and pay workers to complete their tasks.
          </p>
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
      <PageHead
        title="Create a task or boost a link"
        sub="Set the job, the link and the reward. You can never complete your own task or earn from your own boost."
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="tabs">
        <button type="button" className={`tab${tab === 'task' ? ' active' : ''}`} onClick={() => setTab('task')}>
          Create Task
        </button>
        <button type="button" className={`tab${tab === 'boost' ? ' active' : ''}`} onClick={() => setTab('boost')}>
          Boost a Link
        </button>
      </div>
      {tab === 'task' ? (
        <Card>
          <form onSubmit={onTaskSubmit}>
            <Field label="Title">
              <TextInput
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Watch my YouTube video"
                maxLength={200}
              />
            </Field>
            <Field label="Description" hint="Exactly what the person must do, and what proof to submit.">
              <TextArea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Watch the full video, like it, and submit a screenshot link…"
              />
            </Field>
            <CampaignImagePicker state={imageState} onChange={setImageState} label="Task image (optional)" />
            <Field label="Task type">
              <SelectInput value={type} onChange={(e) => setType(e.target.value)}>
                {TASK_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Link">
              <TextInput
                type="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://…"
              />
            </Field>
            <Field label="Reward (Tk)" hint="More than 0, at most 100,000 Tk.">
              <TextInput
                type="number"
                inputMode="decimal"
                min="0"
                max="100000"
                step="0.01"
                required
                value={reward}
                onChange={(e) => setReward(e.target.value)}
                placeholder="10"
              />
            </Field>
            <Field label="Country">
              <SelectInput value={country} onChange={(e) => setCountry(e.target.value)}>
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <label className="checkbox-row">
              <input type="checkbox" checked={proxy} onChange={(e) => setProxy(e.target.checked)} />
              <span>Allow proxy / VPN users</span>
            </label>
            <div className="row-actions mt">
              <Button tone="navy" type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save as draft'}
              </Button>
              <Button tone="gold" type="button" disabled={busy} onClick={() => void saveTask(true)}>
                {busy ? 'Publishing…' : 'Publish now'}
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <Card>
          <Notice tone="info">
            Nothing is charged until the admin approves and funds the boost. The admin funds it
            from your wallet balance — the money move runs in the money Edge Function (next
            phase).
          </Notice>
          <form onSubmit={onBoostSubmit}>
            <Field label="Title">
              <TextInput
                required
                value={boostTitle}
                onChange={(e) => setBoostTitle(e.target.value)}
                placeholder="e.g. Watch my new video"
                maxLength={80}
              />
            </Field>
            <Field label="Link">
              <TextInput
                type="url"
                required
                value={boostLink}
                onChange={(e) => setBoostLink(e.target.value)}
                placeholder="https://…"
              />
            </Field>
            <Field label="Platform">
              <SelectInput
                value={boostPlatform}
                onChange={(e) => setBoostPlatform(e.target.value as (typeof BOOST_PLATFORMS)[number])}
              >
                {BOOST_PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Reward per view (Tk)" hint="More than 0, at most 100 Tk.">
              <TextInput
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                required
                value={rewardPerView}
                onChange={(e) => setRewardPerView(e.target.value)}
                placeholder="2"
              />
            </Field>
            <Field label="Required watch time (seconds)" hint="Between 5 and 180 seconds.">
              <TextInput
                type="number"
                inputMode="numeric"
                min="5"
                max="180"
                step="1"
                required
                value={watchSeconds}
                onChange={(e) => setWatchSeconds(e.target.value)}
                placeholder="30"
              />
            </Field>
            <Field label="Total views" hint="Between 1 and 1000.">
              <TextInput
                type="number"
                inputMode="numeric"
                min="1"
                max="1000"
                step="1"
                required
                value={totalViews}
                onChange={(e) => setTotalViews(e.target.value)}
                placeholder="100"
              />
            </Field>
            {boostCost > 0 ? (
              <Notice tone="info">
                Total cost: <strong>{formatTaka(boostCost)}</strong> (reward per view × total
                views). Charged only when the admin funds the boost.
              </Notice>
            ) : null}
            <Button tone="gold" block type="submit" disabled={busy}>
              {busy ? 'Submitting…' : 'Submit boost for review'}
            </Button>
          </form>
        </Card>
      )}
    </div>
  )
}
