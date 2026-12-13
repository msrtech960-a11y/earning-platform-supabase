// ---------------------------------------------------------------------------
// AdminPaymentGateway — payment methods (Admin → Payment Gateway).
// The admin creates, edits and deletes every deposit method here, and
// uploads an icon image for each method (Supabase Storage bucket
// "payment-icons", public read; only admins may upload/delete). The icon
// shows on the Deposit page next to the method. A pasted image URL also
// works — the upload is the easy path, not the only one.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { QrCode, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Badge,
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
import type { PaymentMethod } from '../lib/types'
import { METHOD_TYPES, bengaliGuide, isBinance } from '../lib/paymentGuide'
import type { MethodType } from '../lib/paymentGuide'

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

export function AdminPaymentGateway() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [mName, setMName] = useState('')
  const [mCurrency, setMCurrency] = useState('BDT')
  const [mKind, setMKind] = useState<'auto' | 'qr'>('auto')
  const [mNumber, setMNumber] = useState('')
  const [mLink, setMLink] = useState('')
  const [mImageUrl, setMImageUrl] = useState('')
  const [mDescription, setMDescription] = useState('')
  const [mType, setMType] = useState<MethodType>('bKash')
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
      .from('payment_methods')
      .select('*')
      .order('created_at', { ascending: true })
    if (err) setError(err.message)
    setMethods((data ?? []) as PaymentMethod[])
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
    const ext = (file.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
    const path = `icons/${crypto.randomUUID()}.${ext}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type,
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

  /** Clicking a method type auto-generates the Bengali guideline. */
  function pickType(t: MethodType) {
    const meta = METHOD_TYPES.find((x) => x.type === t)
    setMType(t)
    setMName(t === 'QR' ? 'Bangla QR' : t)
    if (meta) {
      setMKind(meta.kind)
      setMCurrency(meta.currency)
    }
    setMDescription(bengaliGuide(t, mNumber))
  }

  function startEdit(m: PaymentMethod) {
    setEditingId(m.id)
    setMName(m.name)
    setMCurrency(m.currency)
    setMKind(m.kind)
    setMNumber(m.number ?? '')
    setMLink(m.link ?? '')
    setMImageUrl(m.image_url ?? '')
    setMDescription(m.description ?? bengaliGuide(m.kind === 'qr' ? 'QR' : m.name, m.number))
    setNotice('')
  }

  function resetMethodForm() {
    setEditingId(null)
    setMName('')
    setMCurrency('BDT')
    setMKind('auto')
    setMNumber('')
    setMLink('')
    setMImageUrl('')
    setMDescription('')
  }

  async function saveMethod() {
    setError('')
    setNotice('')
    if (!mName.trim()) {
      setError('Method name is required.')
      return
    }
    if (mKind === 'auto' && !mNumber.trim()) {
      setError(isBinance(mName) ? 'Binance methods need a UID.' : 'Auto methods need a payment number.')
      return
    }
    if (mKind === 'qr' && !mImageUrl.trim() && !mLink.trim() && !mNumber.trim()) {
      setError('QR methods need a picture, a link, or a number.')
      return
    }
    const payload = {
      name: mName.trim(),
      currency: mCurrency.trim() || 'BDT',
      kind: mKind,
      number: mNumber.trim() || null,
      link: mLink.trim() || null,
      image_url: mImageUrl.trim() || null,
      description: mDescription.trim() || bengaliGuide(mKind === 'qr' ? 'QR' : mName.trim(), mNumber),
    }
    if (editingId) {
      let { error: err } = await supabase.from('payment_methods').update(payload).eq('id', editingId)
      if (err && /description/.test(err.message)) {
        const { description: _d, ...rest } = payload
        ;({ error: err } = await supabase.from('payment_methods').update(rest).eq('id', editingId))
        if (!err) setNotice('Saved — run migration 0017 to store the description.')
      }
      if (err) {
        setError(err.message)
        return
      }
      setNotice(`Payment method "${payload.name}" updated.`)
      await audit(user?.id, profile?.role ?? 'admin', 'payment_method_update', 'payment_method', editingId, payload.name)
    } else {
      let { data, error: err } = await supabase.from('payment_methods').insert(payload).select().single()
      if (err && /description/.test(err.message)) {
        const { description: _d, ...rest } = payload
        ;({ data, error: err } = await supabase.from('payment_methods').insert(rest).select().single())
        if (!err) setNotice('Created — run migration 0017 to store the description.')
      }
      if (err) {
        setError(err.message)
        return
      }
      setNotice(`Payment method "${payload.name}" created.`)
      await audit(user?.id, profile?.role ?? 'admin', 'payment_method_create', 'payment_method', (data as PaymentMethod).id, payload.name)
    }
    resetMethodForm()
    await load()
  }

  async function deleteMethod(m: PaymentMethod) {
    if (!window.confirm(`Delete payment method "${m.name}"? This cannot be undone.`)) return
    setBusyId(m.id)
    const { error: err } = await supabase.from('payment_methods').delete().eq('id', m.id)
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
      await audit(user?.id, profile?.role ?? 'admin', 'payment_method_delete', 'payment_method', m.id, m.name)
      await load()
    }
    setBusyId(null)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Payment Gateway" sub="Deposit methods users pay with — create, edit, delete, and set each method's icon." />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Payment methods ({methods.length})</h2>
        <Notice tone="info">
          Rule: Auto needs a number; QR needs a picture OR link OR number. The icon shows on the
          Deposit page next to the method.
        </Notice>
        {methods.length === 0 ? (
          <EmptyState title="No payment methods yet" body="Add your first method below." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Icon</th>
                  <th>Name</th>
                  <th>Kind</th>
                  <th>Number / link</th>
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
                        <Icon3D icon={m.kind === 'qr' ? QrCode : Wallet} tone="navy" size="sm" />
                      )}
                    </td>
                    <td>{m.name}</td>
                    <td>
                      <Badge tone={m.kind === 'auto' ? 'green' : 'blue'}>{m.kind}</Badge>
                    </td>
                    <td className="mono small">
                      {[m.number, m.link].filter(Boolean).join(' · ') || '—'}
                    </td>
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
        <h2>{editingId ? 'Edit payment method' : 'Add payment method'}</h2>
        <Field label="Method type" hint="Click a type — the Bengali guideline below is generated automatically.">
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            {METHOD_TYPES.map((t) => (
              <Button
                key={t.type}
                tone={mType === t.type ? 'navy' : 'ghost'}
                className="btn-sm"
                onClick={() => pickType(t.type)}
              >
                {t.type}
              </Button>
            ))}
          </div>
        </Field>
        <Field label="Name">
          <TextInput value={mName} onChange={(e) => setMName(e.target.value)} placeholder="e.g. bKash" />
        </Field>
        <Field label="Currency">
          <TextInput value={mCurrency} onChange={(e) => setMCurrency(e.target.value)} />
        </Field>
        <Field label="Kind">
          <SelectInput value={mKind} onChange={(e) => setMKind(e.target.value as 'auto' | 'qr')}>
            <option value="auto">auto</option>
            <option value="qr">qr</option>
          </SelectInput>
        </Field>
        <Field label={isBinance(mName) ? 'Binance UID' : 'Number'} hint={isBinance(mName) ? 'Users send USDT to this UID.' : 'Required for auto methods.'}>
          <TextInput value={mNumber} onChange={(e) => setMNumber(e.target.value)} />
        </Field>
        <Field label="Link">
          <TextInput value={mLink} onChange={(e) => setMLink(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Icon image" hint="Upload a PNG/JPG (max 2 MB) — it is stored in Supabase Storage and shown on the Deposit page. Or paste an image URL below.">
          <input type="file" accept="image/*" onChange={(e) => void onIconFile(e)} disabled={uploading} />
        </Field>
        {uploading ? <p className="small muted">Uploading icon…</p> : null}
        {mImageUrl ? (
          <p>
            <img src={mImageUrl} alt="Method icon preview" className="method-icon-img method-icon-img-lg" />
          </p>
        ) : null}
        <Field label="Image URL" hint="QR picture — required for QR unless a link or number is given.">
          <TextInput value={mImageUrl} onChange={(e) => setMImageUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Description / guideline (Bengali)" hint="Shown on the user payment page. One step per line — edit freely.">
          <textarea
            className="input"
            rows={5}
            value={mDescription}
            onChange={(e) => setMDescription(e.target.value)}
            placeholder="Method type select করলেই বাংলা guideline তৈরি হবে…"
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
