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
import type { PaymentMethod } from '../lib/types'
import { METHOD_TYPES, bengaliGuide, isBinance, methodCurrency } from '../lib/paymentGuide'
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
  const [mKind, setMKind] = useState<'auto' | 'qr' | 'binance'>('auto')
  const [mNumber, setMNumber] = useState('')
  const [mLink, setMLink] = useState('')
  const [mImageUrl, setMImageUrl] = useState('')
  const [mDescription, setMDescription] = useState('')
  const [mType, setMType] = useState<MethodType>('bKash')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  // Silent tiered deposit charge per method (admin-only, never shown to users):
  // deposit <= threshold cuts fixed Tk, above threshold cuts percent.
  type Charge = { percent: number; threshold: number; fixed: number }
  const [charges, setCharges] = useState<Record<string, Charge>>({})
  const [mChargeType, setMChargeType] = useState('percent')
  const [mChargePercent, setMChargePercent] = useState('0')
  const [mChargeThreshold, setMChargeThreshold] = useState('0')
  const [mChargeFixed, setMChargeFixed] = useState('0')
  // Charge example calculator (admin only): deposit amount -> deducted -> net
  const [exampleAmount, setExampleAmount] = useState('500')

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
    let { data: ch } = await supabase.from('payment_method_charges').select('method_id, charge_percent, threshold_amount, fixed_charge')
    if (!ch) {
      // Pre-0060 database: percent-only columns.
      const fb = await supabase.from('payment_method_charges').select('method_id, charge_percent')
      ch = fb.data as typeof ch
    }
    const map: Record<string, Charge> = {}
    for (const r of (ch ?? []) as Array<{ method_id: string; charge_percent: number; threshold_amount?: number; fixed_charge?: number }>)
      map[r.method_id] = { percent: Number(r.charge_percent) || 0, threshold: Number(r.threshold_amount) || 0, fixed: Number(r.fixed_charge) || 0 }
    setCharges(map)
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
    const path = `icons/${crypto.randomUUID()}.${ext}`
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
    setMCurrency(methodCurrency(m.name, m.currency))
    setMKind(m.kind)
    setMNumber(m.number ?? '')
    setMLink(m.link ?? '')
    setMImageUrl(m.image_url ?? '')
    setMChargeType('percent')
    setMChargePercent(String(charges[m.id]?.percent ?? 0))
    setMChargeThreshold(String(charges[m.id]?.threshold ?? 0))
    setMChargeFixed(String(charges[m.id]?.fixed ?? 0))
    setMDescription(m.description ?? bengaliGuide(m.kind === 'qr' ? 'QR' : m.kind === 'binance' ? 'Binance' : m.name, m.number))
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
    setMChargeType('percent')
    setMChargePercent('0')
    setMChargeThreshold('0')
    setMChargeFixed('0')
  }

  async function saveMethod() {
    setError('')
    setNotice('')
    if (!mName.trim()) {
      setError('Method name is required.')
      return
    }
    if (mKind === 'auto' && !mNumber.trim()) {
      setError('Auto methods need a payment number.')
      return
    }
    if (mKind === 'binance' && !mNumber.trim()) {
      setError('Binance methods need a UID.')
      return
    }
    if (mKind === 'qr' && !mImageUrl.trim() && !mLink.trim() && !mNumber.trim()) {
      setError('QR methods need a picture, a link, or a number.')
      return
    }
    const payload = {
      name: mName.trim(),
      currency: mKind === 'binance' || isBinance(mName) ? 'USD' : mCurrency === 'USD' ? 'USD' : 'BDT',
      kind: mKind,
      number: mNumber.trim() || null,
      link: mLink.trim() || null,
      image_url: mImageUrl.trim() || null,
      description: mDescription.trim() || bengaliGuide(mKind === 'qr' ? 'QR' : mKind === 'binance' ? 'Binance' : mName.trim(), mNumber),
    }
    let data: PaymentMethod | undefined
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
      let { data: inserted, error: err } = await supabase.from('payment_methods').insert(payload).select().single()
      data = inserted as PaymentMethod | undefined
      if (err && /description/.test(err.message)) {
        const { description: _d, ...rest } = payload
        const retry = await supabase.from('payment_methods').insert(rest).select().single()
        data = retry.data as PaymentMethod | undefined
        err = retry.error
        if (!err) setNotice('Created — run migration 0017 to store the description.')
      }
      if (err) {
        setError(err.message)
        return
      }
      setNotice(`Payment method "${payload.name}" created.`)
      await audit(user?.id, profile?.role ?? 'admin', 'payment_method_create', 'payment_method', (data as PaymentMethod).id, payload.name)
    }
    // Save silent tiered charge (admin-only). Missing columns = 0060 pending.
    const chargePct = Math.min(99.999, Math.max(0, Number(mChargePercent) || 0))
    const chargeThreshold = Math.max(0, Number(mChargeThreshold) || 0)
    const chargeFixed = Math.max(0, Number(mChargeFixed) || 0)
    const methodId = editingId ?? data?.id
    if (methodId) {
      const { error: chErr } = await supabase.from('payment_method_charges').upsert({ method_id: methodId, charge_type: mChargeType, charge_percent: chargePct, threshold_amount: chargeThreshold, fixed_charge: chargeFixed, updated_at: new Date().toISOString() })
      if (chErr) {
        const { error: fbErr } = await supabase.from('payment_method_charges').upsert({ method_id: methodId, charge_type: mChargeType, charge_percent: chargePct, updated_at: new Date().toISOString() })
        if (!fbErr) setNotice('Method saved — run migration 0060 to store threshold/fixed charge.')
        else setNotice('Method saved — run migration 0059 to store the charge.')
      }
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
      <PageHead title="Payment Gateway" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Payment methods ({methods.length})</h2>
        {methods.length === 0 ? (
          <EmptyState title="No payment methods yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Icon</th>
                  <th>Name</th>
                  <th>Currency</th>
                  <th>Kind</th>
                  <th>Number / link</th>
                  <th>Charge</th>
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
                      <CurrencyBadge currency={methodCurrency(m.name, m.currency)} />
                    </td>
                    <td>
                      <Badge tone={m.kind === 'auto' ? 'green' : m.kind === 'binance' ? 'gold' : 'blue'}>{m.kind}</Badge>
                    </td>
                    <td className="mono small">
                      {[m.number, m.link].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td>{charges[m.id]?.threshold ? `≤${charges[m.id].threshold} Tk: ${charges[m.id].fixed} Tk, বেশি: ${charges[m.id].percent}%` : charges[m.id]?.percent ? `${charges[m.id].percent}%` : '0%'}</td>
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
        <Field label="Method type">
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
          <SelectInput value={methodCurrency(mName, mCurrency)} onChange={(e) => setMCurrency(e.target.value)}>
            <option value="BDT">৳ BDT — Bangladeshi Taka</option>
            <option value="USD">$ USD — Dollar (Binance)</option>
          </SelectInput>
        </Field>
        <Field label="Kind">
          <SelectInput
            value={mKind}
            onChange={(e) => {
              const k = e.target.value as 'auto' | 'qr' | 'binance'
              setMKind(k)
              if (k === 'binance') setMCurrency('USD')
            }}
          >
            <option value="auto">Auto</option>
            <option value="qr">QR</option>
            <option value="binance">Binance</option>
          </SelectInput>
        </Field>
        <Field label={mKind === 'binance' || isBinance(mName) ? 'Binance UID' : 'Number'}>
          <TextInput value={mNumber} onChange={(e) => setMNumber(e.target.value)} />
        </Field>
        <Field label="Link">
          <TextInput value={mLink} onChange={(e) => setMLink(e.target.value)} placeholder="https://…" />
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
        <Field label="Charge type">
          <SelectInput value={mChargeType} onChange={(e) => setMChargeType(e.target.value)}>
            <option value="percent">Tiered — কম deposit-এ fixed টাকা, বেশি deposit-এ percent (%)</option>
          </SelectInput>
        </Field>
        <Field label="কত টাকা পর্যন্ত fixed charge? (Threshold Tk — 0 দিলে সব deposit-এ percent)">
          <TextInput type="number" min="0" step="0.001" value={mChargeThreshold} onChange={(e) => setMChargeThreshold(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Fixed charge (Tk) — threshold পর্যন্ত deposit-এ এই টাকাটা কাটবে, % না">
          <TextInput type="number" min="0" step="0.001" value={mChargeFixed} onChange={(e) => setMChargeFixed(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Charge (%) — threshold-এর বেশি deposit-এ এই percent কাটবে, user কখনো charge দেখবে না">
          <TextInput type="number" min="0" max="99.999" step="0.001" value={mChargePercent} onChange={(e) => setMChargePercent(e.target.value)} placeholder="0" />
        </Field>
        {(() => {
          const gross = Math.max(0, Number(exampleAmount) || 0)
          const pct = Math.min(99.999, Math.max(0, Number(mChargePercent) || 0))
          const threshold = Math.max(0, Number(mChargeThreshold) || 0)
          const fixed = Math.max(0, Number(mChargeFixed) || 0)
          const useFixed = threshold > 0 && gross <= threshold
          const net = useFixed
            ? Math.round((gross - Math.min(fixed, Math.max(gross - 0.001, 0))) * 1000) / 1000
            : Math.round(gross * (1 - pct / 100) * 1000) / 1000
          const deducted = Math.round((gross - net) * 1000) / 1000
          const unit = 'Tk'
          const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 })
          return (
            <div className="card" style={{ padding: 16, margin: '4px 0 12px', background: 'linear-gradient(135deg,#fff8e1,#fff)', border: '1px solid #f5c542' }}>
              <p style={{ fontWeight: 800, margin: '0 0 4px' }}>Charge example — কত টাকা কম পাবে?</p>
              <p className="small muted" style={{ margin: '0 0 10px' }}>শুধু Admin দেখবে, user কখনো এই হিসাব দেখবে না।</p>
              <Field label={`Deposit amount (${unit})`}>
                <TextInput type="number" min="0" step="0.001" value={exampleAmount} onChange={(e) => setExampleAmount(e.target.value)} placeholder="500" />
              </Field>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginTop: 10 }}>
                <div><p className="small muted" style={{ margin: 0 }}>Deposit</p><p style={{ fontWeight: 800, margin: '2px 0' }}>{fmt(gross)} {unit}</p></div>
                <div><p className="small muted" style={{ margin: 0 }}>{useFixed ? `Fixed charge কাটবে (${threshold} Tk পর্যন্ত)` : `Charge ${pct}% কাটবে${threshold > 0 ? ` (${threshold} Tk-এর বেশি)` : ''}`}</p><p style={{ fontWeight: 800, margin: '2px 0', color: '#c62828' }}>−{fmt(deducted)} {unit}</p></div>
                <div><p className="small muted" style={{ margin: 0 }}>User balance-এ add হবে</p><p style={{ fontWeight: 800, margin: '2px 0', color: '#1b7a43' }}>{fmt(net)} {unit}</p></div>
              </div>
              <p className="small" style={{ margin: '10px 0 0' }}>
                {fmt(gross)} {unit} deposit করলে {fmt(deducted)} {unit} কম পাবে, balance-এ {fmt(net)} {unit} add হবে।
                {threshold > 0 ? ` ${threshold} Tk পর্যন্ত fixed ${fixed} Tk কাটবে, তার বেশি হলে ${pct}% কাটবে।` : ''}
              </p>
            </div>
          )
        })()}
        <Field label="Description / guideline (Bengali)">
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
