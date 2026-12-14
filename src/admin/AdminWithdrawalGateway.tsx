// ---------------------------------------------------------------------------
// AdminWithdrawalGateway — withdrawal methods (Admin → Withdrawal Gateway).
// The admin creates, edits and deletes every withdrawal method here, and
// uploads an icon image for each method (Supabase Storage bucket
// "payment-icons", public read; only admins may upload/delete). The icon
// shows on the Withdraw page next to the method — the same pattern as the
// Payment Gateway for deposits. A pasted image URL also works — the upload
// is the easy path, not the only one. The withdrawals flow itself is
// unchanged: the user picks a method, enters the amount and their own
// receiving number, and the withdrawal stores the method name.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { compressImageTo100KB } from '../lib/compressImage'
import { useAuth } from '../lib/auth'
import {
  Badge,
  CurrencyBadge,
  Button,
  Card,
  EmptyState,
  Field,
  Icon3D,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  TextInput,
  formatDate,
} from '../components/ui'
import type { WithdrawalMethod } from '../lib/types'
import { isBinance, methodCurrency } from '../lib/paymentGuide'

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

const BUCKET = 'payment-icons'

export function AdminWithdrawalGateway() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [methods, setMethods] = useState<WithdrawalMethod[]>([])
  const [mName, setMName] = useState('')
  const [mCurrency, setMCurrency] = useState<'BDT' | 'USD'>('BDT')
  const [mImageUrl, setMImageUrl] = useState('')
  const [mActive, setMActive] = useState(true)
  const [mSort, setMSort] = useState('0')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('withdrawal_methods')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
    if (err) setError(err.message)
    setMethods((data ?? []) as WithdrawalMethod[])
    setLoading(false)
  }

  /** Upload an icon image to Supabase Storage and return its public URL. */
  async function uploadIcon(file: File): Promise<string | null> {
    if (!file.type.startsWith('image/')) {
      setError('The icon must be an image file (PNG, JPG, …).')
      return null
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('The icon must be smaller than 2 MB.')
      return null
    }
    setUploading(true)
    setError('')
    const compressed = await compressImageTo100KB(file, 1280)
    const ext = (compressed.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
    const path = `withdrawal-icons/${crypto.randomUUID()}.${ext}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, compressed, {
      cacheControl: '3600',
      upsert: false,
      contentType: compressed.type || file.type,
    })
    setUploading(false)
    if (upErr) {
      setError(`Icon upload failed: ${upErr.message}`)
      return null
    }
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path)
    return data.publicUrl
  }

  async function onIconFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const url = await uploadIcon(file)
    if (url) {
      setMImageUrl(url)
      setNotice('Icon uploaded — save the method to keep it.')
    }
  }

  function startEdit(m: WithdrawalMethod) {
    setEditingId(m.id)
    setMName(m.name)
    setMCurrency(methodCurrency(m.name, m.currency))
    setMImageUrl(m.image_url ?? '')
    setMActive(m.is_active)
    setMSort(String(m.sort_order))
    setNotice('')
  }

  function resetMethodForm() {
    setEditingId(null)
    setMName('')
    setMCurrency('BDT')
    setMImageUrl('')
    setMActive(true)
    setMSort('0')
  }

  async function saveMethod() {
    setError('')
    setNotice('')
    if (!mName.trim()) {
      setError('Method name is required.')
      return
    }
    const sort = Number(mSort)
    const payload = {
      name: mName.trim(),
      currency: isBinance(mName) ? 'USD' : mCurrency,
      image_url: mImageUrl.trim() || null,
      is_active: mActive,
      sort_order: Number.isFinite(sort) ? Math.trunc(sort) : 0,
    }
    if (editingId) {
      let { error: err } = await supabase.from('withdrawal_methods').update(payload).eq('id', editingId)
      if (err && /currency/.test(err.message)) {
        const { currency: _c, ...rest } = payload
        ;({ error: err } = await supabase.from('withdrawal_methods').update(rest).eq('id', editingId))
      }
      if (err) {
        setError(err.message)
        return
      }
      setNotice(`Withdrawal method "${payload.name}" updated.`)
      await audit(user?.id, profile?.role ?? 'admin', 'withdrawal_method_update', 'withdrawal_method', editingId, payload.name)
    } else {
      let { data, error: err } = await supabase.from('withdrawal_methods').insert(payload).select().single()
      if (err && /currency/.test(err.message)) {
        const { currency: _c, ...rest } = payload
        ;({ data, error: err } = await supabase.from('withdrawal_methods').insert(rest).select().single())
      }
      if (err) {
        setError(err.message)
        return
      }
      setNotice(`Withdrawal method "${payload.name}" created.`)
      await audit(user?.id, profile?.role ?? 'admin', 'withdrawal_method_create', 'withdrawal_method', (data as WithdrawalMethod).id, payload.name)
    }
    resetMethodForm()
    await load()
  }

  async function deleteMethod(m: WithdrawalMethod) {
    if (!window.confirm(`Delete withdrawal method "${m.name}"? This cannot be undone.`)) return
    setBusyId(m.id)
    const { error: err } = await supabase.from('withdrawal_methods').delete().eq('id', m.id)
    if (err) {
      setError(err.message)
    } else {
      // Best effort: also delete the uploaded icon file, if it lives in our bucket.
      const marker = `/payment-icons/`
      const idx = (m.image_url ?? '').indexOf(marker)
      if (idx >= 0) {
        const path = (m.image_url ?? '').slice(idx + marker.length)
        await supabase.storage.from(BUCKET).remove([path])
      }
      await audit(user?.id, profile?.role ?? 'admin', 'withdrawal_method_delete', 'withdrawal_method', m.id, m.name)
      await load()
    }
    setBusyId(null)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Withdrawal Gateway" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Withdrawal methods ({methods.length})</h2>
        {methods.length === 0 ? (
          <EmptyState title="No withdrawal methods yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Icon</th>
                  <th>Name</th>
                  <th>Currency</th>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {methods.map((m) => (
                  <tr key={m.id}>
                    <td>
                      {m.image_url ? (
                        <img src={m.image_url} alt={`${m.name} icon`} className="method-icon-img" />
                      ) : (
                        <Icon3D icon={Wallet} tone="navy" size="sm" />
                      )}
                    </td>
                    <td>{m.name}</td>
                    <td>
                      <CurrencyBadge currency={methodCurrency(m.name, m.currency)} />
                    </td>
                    <td>
                      <Badge tone={m.is_active ? 'green' : 'grey'}>{m.is_active ? 'Active' : 'Hidden'}</Badge>
                    </td>
                    <td className="small">{m.sort_order}</td>
                    <td className="small">{formatDate(m.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <Button tone="navy" className="btn-sm" onClick={() => startEdit(m)}>
                          Edit
                        </Button>
                        <Button tone="danger" className="btn-sm" disabled={busyId === m.id} onClick={() => void deleteMethod(m)}>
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

      <Card>
        <h2>{editingId ? 'Edit withdrawal method' : 'Add withdrawal method'}</h2>
        <Field label="Name">
          <TextInput
            value={mName}
            onChange={(e) => {
              setMName(e.target.value)
              if (isBinance(e.target.value)) setMCurrency('USD')
            }}
            placeholder="e.g. bKash"
          />
        </Field>
        <Field label="Currency">
          <SelectInput value={mCurrency} onChange={(e) => setMCurrency(e.target.value as 'BDT' | 'USD')}>
            <option value="BDT">৳ BDT — Bangladeshi Taka</option>
            <option value="USD">$ USD — Dollar (Binance)</option>
          </SelectInput>
        </Field>
        <Field label="Icon image">
          <input type="file" accept="image/*" onChange={(e) => void onIconFile(e)} disabled={uploading} />
        </Field>
        {uploading ? <p className="small muted">Uploading…</p> : null}
        {mImageUrl ? (
          <p>
            <img src={mImageUrl} alt="Method icon preview" className="method-icon-img method-icon-img-lg" />
          </p>
        ) : null}
        <Field label="Image URL">
          <TextInput value={mImageUrl} onChange={(e) => setMImageUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Status">
          <SelectInput value={mActive ? 'active' : 'hidden'} onChange={(e) => setMActive(e.target.value === 'active')}>
            <option value="active">Active — shown to users</option>
            <option value="hidden">Hidden — not shown to users</option>
          </SelectInput>
        </Field>
        <Field label="Order">
          <TextInput
            type="number"
            inputMode="numeric"
            value={mSort}
            onChange={(e) => setMSort(e.target.value)}
          />
        </Field>
        <div className="row-actions mt">
          <Button onClick={() => void saveMethod()}>{editingId ? 'Save changes' : 'Add method'}</Button>
          {editingId ? (
            <Button tone="ghost" onClick={resetMethodForm}>
              Cancel edit
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  )
}
