import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { ImagePlus, Rocket } from 'lucide-react'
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
  statusBadge, Icon3D } from '../components/ui'
import type { AdminVideo, Profile, VideoCampaign } from '../lib/types'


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

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data: avData, error: err2 } = await supabase
      .from('videos')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err2) setError(err2.message)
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
    const ids = [...new Set(campList.map((c) => c.publisher_id))]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
  }


  async function toggleCampaign(c: VideoCampaign, active: boolean) {
    setBusyId(c.id); setError(''); setNotice('')
    const { data, error: err } = await supabase.rpc('admin_set_campaign_active', { p_campaign_id: c.id, p_active: active })
    setBusyId(null)
    const r = data as { ok?: boolean; reason?: string } | null
    if (err || !r?.ok) { setError(err?.message ?? `Could not ${active ? 'activate' : 'deactivate'} — run migration 0052 first. (${r?.reason ?? 'unknown'})`); return }
    setNotice(`Campaign "${c.title}" ${active ? 'activated — workers can see it again.' : 'deactivated — workers cannot see it.'}`)
    await audit(user?.id, profile?.role ?? 'admin', active ? 'campaign_activate' : 'campaign_deactivate', 'video_campaign', c.id, c.title)
    await load()
  }

  async function deleteCampaign(c: VideoCampaign) {
    if (!window.confirm(`Delete campaign "${c.title}"? Remaining budget refunds to the publisher Deposit balance.`)) return
    setBusyId(c.id); setError(''); setNotice('')
    const { data, error: err } = await supabase.rpc('delete_video_campaign', { p_campaign_id: c.id })
    setBusyId(null)
    const r = data as { ok?: boolean; reason?: string; refund?: number; pending_count?: number } | null
    if (err || !r?.ok) {
      setError(r?.reason === 'pending_submissions'
        ? `Cannot delete yet — ${r.pending_count ?? ''} pending submission(s) must be reviewed first.`
        : err?.message ?? `Delete failed (${r?.reason ?? 'unknown'})`)
      return
    }
    setNotice(`Campaign "${c.title}" deleted. Refunded ${formatTaka(Number(r.refund ?? 0))} to publisher Deposit balance.`)
    await audit(user?.id, profile?.role ?? 'admin', 'campaign_delete_refund', 'video_campaign', c.id, `${c.title} refund ${r.refund ?? 0}`)
    await load()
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
      `Proof image price saved: ${formatTaka(price)} per image. New video campaigns will use this price (existing campaigns keep their snapshot).`,
    )
    await audit(user?.id, profile?.role ?? 'admin', 'proof_image_price_update', 'platform_setting', 'proof_image_price', String(price))
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Videos" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2 className="h-ico"><Icon3D icon={ImagePlus} tone="teal" size="sm" /> Proof image price (video campaigns)</h2>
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
        <h2 className="h-ico"><Icon3D icon={Rocket} tone="violet" size="sm" /> Running video campaigns ({campaigns.filter((c) => c.status === 'active' || c.status === 'paused').length} running · {campaigns.length} total)</h2>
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
                  <th>Actions</th>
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
                    <td>
                      <div className="row-actions">
                        {c.status === 'active' ? (
                          <Button tone="ghost" className="btn-sm" disabled={busyId === c.id} onClick={() => void toggleCampaign(c, false)}>Deactivate</Button>
                        ) : c.status === 'paused' ? (
                          <Button tone="green" className="btn-sm" disabled={busyId === c.id} onClick={() => void toggleCampaign(c, true)}>Activate</Button>
                        ) : null}
                        {c.status === 'active' || c.status === 'paused' ? (
                          <Button tone="danger" className="btn-sm" disabled={busyId === c.id} onClick={() => void deleteCampaign(c)}>Delete</Button>
                        ) : null}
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
          <TextInput type="number" min="0.001" step="0.001" value={reward} onChange={(e) => setReward(e.target.value)} />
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
