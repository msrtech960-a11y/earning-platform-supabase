import { useRealtimeTick } from '../lib/liveSync'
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
import type { Profile, Task, TaskStatus } from '../lib/types'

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

const TABS: Array<'all' | TaskStatus> = ['all', 'draft', 'active', 'paused', 'completed']

export function AdminTasks() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [tasks, setTasks] = useState<Task[]>([])
  const [tab, setTab] = useState<'all' | TaskStatus>('all')
  const [creators, setCreators] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [platform, setPlatform] = useState('YouTube')
  const [type, setType] = useState('watch')
  const [link, setLink] = useState('')
  const [reward, setReward] = useState('')
  const [country, setCountry] = useState('')
  const [proxy, setProxy] = useState(false)

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('tasks')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as Task[]
    setTasks(list)
    const ids = [...new Set(list.map((t) => t.created_by))]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setCreators(map)
    }
    setLoading(false)
  }

  const filtered = tab === 'all' ? tasks : tasks.filter((t) => t.status === tab)

  async function changeStatus(t: Task, status: TaskStatus) {
    setBusyId(t.id)
    const { error: err } = await supabase.from('tasks').update({ status }).eq('id', t.id)
    if (err) setError(err.message)
    else {
      await audit(user?.id, profile?.role ?? 'admin', 'task_status_change', 'task', t.id, `${t.title} -> ${status}`)
      await load()
    }
    setBusyId(null)
  }

  async function toggleTask(t: Task, active: boolean) {
    setBusyId(t.id); setError(''); setNotice('')
    const { data, error: err } = await supabase.rpc('admin_set_task_active', { p_task_id: t.id, p_active: active })
    setBusyId(null)
    const r = data as { ok?: boolean; reason?: string } | null
    if (err || !r?.ok) { setError(err?.message ?? `Could not ${active ? 'activate' : 'deactivate'} — run migration 0052 first. (${r?.reason ?? 'unknown'})`); return }
    setNotice(`Task "${t.title}" ${active ? 'activated — workers can see it again.' : 'deactivated — workers cannot see it.'}`)
    await audit(user?.id, profile?.role ?? 'admin', active ? 'task_activate' : 'task_deactivate', 'task', t.id, t.title)
    await load()
  }

  async function deleteTask(t: Task) {
    if (!window.confirm(`Delete task "${t.title}"? Workers will stop seeing it. (General tasks pay on approve, so no refund moves.)`)) return
    setBusyId(t.id); setError(''); setNotice('')
    const { data, error: err } = await supabase.rpc('delete_task', { p_task_id: t.id })
    setBusyId(null)
    const r = data as { ok?: boolean; reason?: string; pending_count?: number } | null
    if (err || !r?.ok) {
      setError(r?.reason === 'pending_submissions'
        ? `Cannot delete yet — ${r.pending_count ?? ''} pending submission(s) must be reviewed first.`
        : err?.message ?? `Delete failed (${r?.reason ?? 'unknown'})`)
      return
    }
    setNotice(`Task "${t.title}" deleted.`)
    await audit(user?.id, profile?.role ?? 'admin', 'task_delete', 'task', t.id, t.title)
    await load()
  }

  async function createTask() {
    setError('')
    setNotice('')
    const rewardNum = Number(reward)
    if (!title.trim() || !description.trim() || !Number.isFinite(rewardNum) || rewardNum <= 0) {
      setError('Title, description and a reward above 0 are required.')
      return
    }
    if (!user) {
      setError('You must be signed in.')
      return
    }
    const { data, error: err } = await supabase
      .from('tasks')
      .insert({
        title: title.trim(),
        description: description.trim(),
        platform,
        type: type.trim() || null,
        url: link.trim() || null,
        reward: rewardNum,
        country: country.trim() || null,
        proxy,
        status: 'active',
        created_by: user.id,
      })
      .select()
      .single()
    if (err) {
      setError(err.message)
      return
    }
    setNotice(`Task "${title.trim()}" created and published (active).`)
    await audit(user.id, profile?.role ?? 'admin', 'task_create', 'task', (data as Task).id, title.trim())
    setTitle('')
    setDescription('')
    setLink('')
    setReward('')
    setCountry('')
    setProxy(false)
    setShowForm(false)
    await load()
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Tasks" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'all' ? 'All' : t}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <Button tone="navy" className="btn-sm" onClick={() => setShowForm((v) => !v)}>
          {showForm ? 'Close form' : 'Create task'}
        </Button>
      </div>

      {showForm ? (
        <Card>
          <h2>Create task (published as active)</h2>
          <Field label="Title">
            <TextInput value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Description">
            <TextArea value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Field label="Platform">
            <SelectInput value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="YouTube">YouTube</option>
              <option value="Facebook">Facebook</option>
              <option value="TikTok">TikTok</option>
              <option value="Other">Other</option>
            </SelectInput>
          </Field>
          <Field label="Type">
            <TextInput value={type} onChange={(e) => setType(e.target.value)} placeholder="e.g. watch, subscribe, follow" />
          </Field>
          <Field label="Link">
            <TextInput value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" />
          </Field>
          <Field label="Reward (Tk)">
            <TextInput type="number" min="0.001" step="0.001" value={reward} onChange={(e) => setReward(e.target.value)} />
          </Field>
          <Field label="Country (optional)">
            <TextInput value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. BD" />
          </Field>
          <label className="checkbox-row">
            <input type="checkbox" checked={proxy} onChange={(e) => setProxy(e.target.checked)} />
            Proxy allowed
          </label>
          <div className="mt">
            <Button onClick={() => void createTask()}>Create &amp; publish</Button>
          </div>
        </Card>
      ) : null}

      <Card>
        <h2>Running tasks ({tasks.filter((t) => t.status === 'active' || t.status === 'paused').length} running · {tasks.length} total)</h2>
        {filtered.length === 0 ? (
          <EmptyState title="No tasks in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Creator</th>
                  <th>Reward</th>
                  <th>Progress</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => (
                  <tr key={t.id}>
                    <td>{t.title}</td>
                    <td className="mono small">{creators[t.created_by] ?? t.created_by}</td>
                    <td>{formatTaka(Number(t.reward))}</td>
                    <td className="small">{t.completed_count ?? 0}/{t.quantity ?? '—'}</td>
                    <td className="small">{t.type ?? '—'}</td>
                    <td>{statusBadge(t.status)}</td>
                    <td className="small">{formatDate(t.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <SelectInput
                          value={t.status}
                          disabled={busyId === t.id}
                          onChange={(e) => void changeStatus(t, e.target.value as TaskStatus)}
                          aria-label={`Status for ${t.title}`}
                        >
                          <option value="draft">draft</option>
                          <option value="active">active</option>
                          <option value="paused">paused</option>
                          <option value="completed">completed</option>
                        </SelectInput>
                        {t.status === 'active' ? (
                          <Button tone="ghost" className="btn-sm" disabled={busyId === t.id} onClick={() => void toggleTask(t, false)}>Deactivate</Button>
                        ) : t.status === 'paused' ? (
                          <Button tone="green" className="btn-sm" disabled={busyId === t.id} onClick={() => void toggleTask(t, true)}>Activate</Button>
                        ) : null}
                        {t.status !== 'deleted' ? (
                          <Button tone="danger" className="btn-sm" disabled={busyId === t.id} onClick={() => void deleteTask(t)}>Delete</Button>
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
    </div>
  )
}
