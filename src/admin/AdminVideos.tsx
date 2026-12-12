import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  TextArea,
  TextInput,
  formatDate,
  formatTaka,
  statusBadge,
} from '../components/ui'
import type { AdminVideo, Profile, UserVideo, VideoCampaign } from '../lib/types'

const MONEY_NOTICE =
  'Money move pending — the wallet credit/debit runs in the money Edge Function (next phase). Approve only after you have actually sent or verified the payment.'

async function audit(
  userId: string | undefined,
  role: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
) {
  if (!userId) return
  await supabase
    .from('audit_logs')
    .insert({ actor_id: userId, actor_role: role, action, entity_type: entityType, entity_id: entityId, details })
}

type AdminVideoStatus = AdminVideo['status']

export function AdminVideos() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [userVideos, setUserVideos] = useState<UserVideo[]>([])
  const [adminVideos, setAdminVideos] = useState<AdminVideo[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [proofPrice, setProofPrice] = useState('')
  const [campaigns, setCampaigns] = useState<VideoCampaign[]>([])

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [url, setUrl] = useState('')
  const [duration, setDuration] = useState('')
  const [reward, setReward] = useState('')
  const [status, setStatus] = useState<AdminVideoStatus>('active')

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data: uvData, error: err1 } = await supabase
      .from('user_videos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err1) {
      setError(err1.message)
      setLoading(false)
      return
    }
    const { data: avData, error: err2 } = await supabase
      .from('videos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err2) setError(err2.message)
    const uvList = (uvData ?? []) as UserVideo[]
    setUserVideos(uvList)
    setAdminVideos((avData ?? []) as AdminVideo[])
    const { data: settingData } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'proof_image_price')
      .maybeSingle()
    const priceNum = Number((settingData as { value?: unknown } | null)?.value)
    setProofPrice(Number.isFinite(priceNum) ? String(priceNum) : '0.5')
    const { data: campData } = await supabase
      .from('video_campaigns')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    const campList = (campData ?? []) as VideoCampaign[]
    setCampaigns(campList)
    const ids = [...new Set([...uvList.map((v) => v.user_id), ...campList.map((c) => c.publisher_id)])]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
  }

  async function reviewUserVideo(v: UserVideo, approve: boolean) {
    setBusyId(v.id)
    setNotice('')
    const next = approve ? 'active' : 'rejected'
    const { error: err } = await supabase
      .from('user_videos')
      .update({ status: next, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', v.id)
    if (err) setError(err.message)
    else {
      setNotice(`Video "${v.title}" ${approve ? 'approved (active)' : 'rejected'}. ${approve ? 'Fee debit runs in the money Edge Function.' : ''}`)
      await audit(user?.id, profile?.role ?? 'admin', `user_video_${next}`, 'user_video', v.id, v.title)
      await load()
    }
    setBusyId(null)
  }

  async function createAdminVideo() {
    setError('')
    setNotice('')
    const dur = Number(duration)
    const rew = Number(reward)
    if (!title.trim() || !url.trim() || !Number.isFinite(dur) || dur <= 0 || !Number.isFinite(rew) || rew < 0) {
      setError('Title, URL, a duration above 0 and a reward of 0 or more are required.')
      return
    }
    const { data, error: err } = await supabase
      .from('videos')
      .insert({
        title: title.trim(),
        description: description.trim(),
        url: url.trim(),
        duration_seconds: dur,
        reward: rew,
        status,
      })
      .select()
      .single()
    if (err) {
      setError(err.message)
      return
    }
    setNotice(`Admin video "${title.trim()}" created.`)
    await audit(user?.id, profile?.role ?? 'admin', 'admin_video_create', 'video', (data as AdminVideo).id, title.trim())
    setTitle('')
    setDescription('')
    setUrl('')
    setDuration('')
    setReward('')
    setStatus('active')
    await load()
  }

  async function changeAdminVideoStatus(v: AdminVideo, next: AdminVideoStatus) {
    setBusyId(v.id)
    const { error: err } = await supabase.from('videos').update({ status: next }).eq('id', v.id)
    if (err) setError(err.message)
    else {
      await audit(user?.id, profile?.role ?? 'admin', 'admin_video_status', 'video', v.id, `${v.title} -> ${next}`)
      await load()
    }
    setBusyId(null)
  }

  async function deleteAdminVideo(v: AdminVideo) {
    if (!window.confirm(`Delete admin video "${v.title}"? This cannot be undone.`)) return
    setBusyId(v.id)
    const { error: err } = await supabase.from('videos').delete().eq('id', v.id)
    if (err) setError(err.message)
    else {
      await audit(user?.id, profile?.role ?? 'admin', 'admin_video_delete', 'video', v.id, v.title)
      await load()
    }
    setBusyId(null)
  }

  async function saveProofPrice() {
    setError('')
    setNotice('')
    const price = Number(proofPrice)
    if (!Number.isFinite(price) || price < 0 || price > 1000) {
      setError('Proof image price must be between 0 and 1000 Tk.')
      return
    }
    setBusyId('proof-price')
    const { error: err } = await supabase.from('platform_settings').upsert(
      { key: 'proof_image_price', value: Math.round(price * 100) / 100, updated_by: user?.id ?? null },
      { onConflict: 'key' },
    )
    setBusyId(null)
    if (err) {
      setError(err.message)
      return
    }
    setNotice(
      `🖼 Proof image price saved: ${formatTaka(price)} per image. New video campaigns will use this price (existing campaigns keep their snapshot).`,
    )
    await audit(user?.id, profile?.role ?? 'admin', 'proof_image_price_update', 'platform_setting', 'proof_image_price', String(price))
  }

  const pending = userVideos.filter((v) => v.status === 'pending')
  const reviewed = userVideos.filter((v) => v.status !== 'pending')

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Videos" sub="Review user-posted videos and manage admin videos" />
      <Notice tone="warn">{MONEY_NOTICE}</Notice>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>User-posted videos — pending ({pending.length})</h2>
        {pending.length === 0 ? (
          <EmptyState title="No pending user videos" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>User</th>
                  <th>Fee</th>
                  <th>Link</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((v) => (
                  <tr key={v.id}>
                    <td>{v.title}</td>
                    <td className="mono small">{v.user_email ?? emails[v.user_id] ?? v.user_id}</td>
                    <td>{formatTaka(Number(v.fee))}</td>
                    <td className="mono small">{v.link}</td>
                    <td className="small">{formatDate(v.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <Button tone="green" className="btn-sm" disabled={busyId === v.id} onClick={() => void reviewUserVideo(v, true)}>
                          Approve
                        </Button>
                        <Button tone="danger" className="btn-sm" disabled={busyId === v.id} onClick={() => void reviewUserVideo(v, false)}>
                          Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2>User-posted videos — reviewed ({reviewed.length})</h2>
        {reviewed.length === 0 ? (
          <EmptyState title="No reviewed user videos yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>User</th>
                  <th>Fee</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map((v) => (
                  <tr key={v.id}>
                    <td>{v.title}</td>
                    <td className="mono small">{v.user_email ?? emails[v.user_id] ?? v.user_id}</td>
                    <td>{formatTaka(Number(v.fee))}</td>
                    <td>{statusBadge(v.status)}</td>
                    <td className="small">{formatDate(v.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2>🖼 Proof image price (video campaigns)</h2>
        <p className="muted small">
          Publishers pay this much per proof image per completion, on top of worker rewards
          (e.g. 0.50 Tk = 50 paisa; 100 tasks with 2 images = 100 Tk proof charge). It is a
          platform fee, not paid to the worker, and it is hidden from users — publishers and
          workers only ever see the total cost, never this price or the proof charge.
        </p>
        <Field label="Proof image price (Tk per image)">
          <TextInput
            type="number"
            min="0"
            step="0.01"
            value={proofPrice}
            onChange={(e) => setProofPrice(e.target.value)}
            placeholder="0.50"
          />
        </Field>
        <div className="mt">
          <Button tone="gold" disabled={busyId === 'proof-price'} onClick={() => void saveProofPrice()}>
            {busyId === 'proof-price' ? 'Saving…' : 'Save proof image price'}
          </Button>
        </div>
      </Card>

      <Card>
        <h2>🚀 Video campaigns ({campaigns.length})</h2>
        {campaigns.length === 0 ? (
          <EmptyState title="No video campaigns yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Platform</th>
                  <th>Publisher</th>
                  <th>Actions</th>
                  <th>Proof</th>
                  <th>Total cost</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td>
                    <td>{c.platform}</td>
                    <td className="mono small">{emails[c.publisher_id] ?? c.publisher_id}</td>
                    <td className="small">
                      {(c.required_actions ?? []).join(' + ') || '—'}
                      {c.reward_per_task !== null && c.reward_per_task !== undefined
                        ? ` · ${c.completed_count ?? 0}/${c.quantity ?? 0} @ ${formatTaka(c.reward_per_task)}`
                        : ''}
                    </td>
                    <td className="small">
                      {c.proof_images} img · {formatTaka(c.proof_charge)}
                    </td>
                    <td>{formatTaka(c.total_cost)}</td>
                    <td>{statusBadge(c.status)}</td>
                    <td className="small">{formatDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2>Create admin video</h2>
        <Field label="Title">
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Description">
          <TextArea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="URL">
          <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Duration (seconds)">
          <TextInput type="number" min="1" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <Field label="Reward (Tk)">
          <TextInput type="number" min="0" step="0.01" value={reward} onChange={(e) => setReward(e.target.value)} />
        </Field>
        <Field label="Status">
          <SelectInput value={status} onChange={(e) => setStatus(e.target.value as AdminVideoStatus)}>
            <option value="active">active</option>
            <option value="paused">paused</option>
            <option value="draft">draft</option>
          </SelectInput>
        </Field>
        <div className="mt">
          <Button onClick={() => void createAdminVideo()}>Create video</Button>
        </div>
      </Card>

      <Card>
        <h2>Admin videos ({adminVideos.length})</h2>
        {adminVideos.length === 0 ? (
          <EmptyState title="No admin videos yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Duration</th>
                  <th>Reward</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {adminVideos.map((v) => (
                  <tr key={v.id}>
                    <td>{v.title}</td>
                    <td>{v.duration_seconds}s</td>
                    <td>{formatTaka(Number(v.reward))}</td>
                    <td>{statusBadge(v.status)}</td>
                    <td className="small">{formatDate(v.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <SelectInput
                          value={v.status}
                          disabled={busyId === v.id}
                          onChange={(e) => void changeAdminVideoStatus(v, e.target.value as AdminVideoStatus)}
                          aria-label={`Status for ${v.title}`}
                        >
                          <option value="active">active</option>
                          <option value="paused">paused</option>
                          <option value="draft">draft</option>
                        </SelectInput>
                        <Button tone="danger" className="btn-sm" disabled={busyId === v.id} onClick={() => void deleteAdminVideo(v)}>
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
