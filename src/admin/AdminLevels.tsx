// AdminLevels — create/edit/delete member levels in order (William 2026-12-13).
// Reaching a level's earning threshold pays its reward once (0020 RPC).
import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, EmptyState, Field, formatTaka, Icon3D, Notice, Spinner, TextInput } from '../components/ui'
import { LEVEL_ICON_KEYS, LevelIcon } from '../components/LevelIcon'
import { LEVEL_PRESETS } from '../lib/levels'

interface LevelRow {
  id: string
  name: string
  emoji: string
  threshold: number
  reward: number
  sort_order: number
  is_active: boolean
}

export function AdminLevels() {
  const [loading, setLoading] = useState(true)
  const [levels, setLevels] = useState<LevelRow[]>([])
  const [tableMissing, setTableMissing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('icon:trophy')
  const [threshold, setThreshold] = useState('')
  const [reward, setReward] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => { void load() }, [])

  async function load() {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('levels')
      .select('id, name, emoji, threshold, reward, sort_order, is_active')
      .order('threshold', { ascending: true })
      .order('sort_order', { ascending: true })
    if (err) { setTableMissing(true); setLevels([]) }
    else {
      setTableMissing(false)
      setLevels(((data ?? []) as Record<string, unknown>[]).map((r) => ({
        id: String(r.id), name: String(r.name), emoji: String(r.emoji ?? 'icon:trophy'),
        threshold: Number(r.threshold ?? 0), reward: Number(r.reward ?? 0),
        sort_order: Number(r.sort_order ?? 0), is_active: Boolean(r.is_active),
      })))
    }
    setLoading(false)
  }

  function resetForm() {
    setEditingId(null); setName(''); setEmoji('icon:trophy'); setThreshold('')
    setReward(''); setIsActive(true)
  }

  function startEdit(l: LevelRow) {
    setEditingId(l.id); setName(l.name); setEmoji(l.emoji)
    setThreshold(String(l.threshold)); setReward(String(l.reward))
    setIsActive(l.is_active)
    setNotice(''); window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function save() {
    if (!name.trim()) { setError('Level name দিন।'); return }
    const th = Number(threshold); const rw = Number(reward || 0)
    if (!Number.isFinite(th) || th < 0) { setError('Threshold ঠিকমতো দিন।'); return }
    if (!Number.isFinite(rw) || rw < 0) { setError('Reward ঠিকমতো দিন।'); return }
    setSaving(true); setError('')
    const autoOrder = levels.filter((l) => l.id !== editingId && l.threshold < th).length
    const payload = {
      name: name.trim(), emoji: emoji.trim() || 'icon:trophy', threshold: th, reward: rw,
      sort_order: autoOrder, is_active: isActive,
      updated_at: new Date().toISOString(),
    }
    const { error: err } = editingId
      ? await supabase.from('levels').update(payload).eq('id', editingId)
      : await supabase.from('levels').insert(payload)
    setSaving(false)
    if (err) { setError(err.message); return }
    setNotice(editingId ? 'Level updated.' : 'Level created.')
    resetForm(); void load()
  }

  async function remove(l: LevelRow) {
    if (!window.confirm(`Delete level "${l.name}"?`)) return
    setBusyId(l.id)
    const { error: err } = await supabase.from('levels').delete().eq('id', l.id)
    setBusyId(null)
    if (err) { setError(err.message); return }
    setNotice('Level deleted.'); void load()
  }

  if (loading) return <Spinner />

  return (
    <div>
      <h1 className="h-ico"><Icon3D icon={Trophy} tone="gold" size="md" /> Levels</h1>
      {tableMissing ? <Notice tone="warn">Levels table তৈরি হয়নি — migration 0020 Run করুন।</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h3>{editingId ? 'Edit level' : 'New level'}</h3>
        <Field label="Preset level (click to pick, then edit)">
          <div className="level-preset-grid">
            {LEVEL_PRESETS.map((p) => (
              <button key={p.name} type="button" className={`level-preset${name === p.name ? ' selected' : ''}`}
                onClick={() => { setName(p.name); setEmoji(p.icon); setThreshold(String(p.threshold)); setReward(String(p.reward)) }}>
                <LevelIcon value={p.icon} size={34} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field label="Level name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bronze" />
        </Field>
        <Field label="Level icon">
          <div className="level-icon-grid">
            {LEVEL_ICON_KEYS.map((k) => (
              <button key={k} type="button" aria-label={k} className={`level-icon-pick${emoji === `icon:${k}` ? ' selected' : ''}`}
                onClick={() => setEmoji(`icon:${k}`)}>
                <LevelIcon value={`icon:${k}`} size={36} />
              </button>
            ))}
          </div>
        </Field>
        <Field label="Required total earning (Tk)">
          <TextInput value={threshold} onChange={(e) => setThreshold(e.target.value)} inputMode="decimal" placeholder="100" />
        </Field>
        <Field label="Reward (Tk)">
          <TextInput value={reward} onChange={(e) => setReward(e.target.value)} inputMode="decimal" placeholder="5" />
        </Field>
        <label className="check-row">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
        </label>
        <div className="row-actions">
          <Button onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save level' : 'Create level'}</Button>
          {editingId ? <Button tone="ghost" onClick={resetForm}>Cancel</Button> : null}
        </div>
      </Card>

      <Card className="mt">
        <h3>All levels</h3>
        {levels.length === 0 ? (
          <EmptyState title="No levels yet" />
        ) : levels.map((l) => (
          <div key={l.id} className="list-row">
            <div className="list-row-main">
              <div className="list-row-title level-row-title"><LevelIcon value={l.emoji} size={30} /> {l.name} {!l.is_active ? <Badge tone="grey">Inactive</Badge> : null}</div>
              <div className="list-row-sub">Earn {formatTaka(l.threshold)} · Reward {formatTaka(l.reward)}</div>
            </div>
            <div className="row-actions">
              <Button tone="ghost" onClick={() => startEdit(l)}>Edit</Button>
              <Button tone="danger" disabled={busyId === l.id} onClick={() => void remove(l)}>Delete</Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  )
}
