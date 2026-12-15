// Advertisement — Publisher-only banner promotion (William 2026-12-15).
// Packages are admin-created (days + price). Publisher selects a package,
// gives banner name/link/image, pays from Deposit balance, admin accepts
// -> banner live in Home slider, auto-expires after package days.
import { useLiveTick } from '../lib/liveSync'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { CalendarDays, ImagePlus, Megaphone, RefreshCw, Rocket, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { prepareBannerImage } from '../lib/compressImage'
import { applySpendFee, fetchSpendFeePercent } from '../lib/data'
import { Badge, Button, Card, EmptyState, Field, Notice, Spinner, TextArea, TextInput, formatDate, formatTaka, Icon3D } from '../components/ui'

interface Pkg { id: string; name: string; days: number; price: number }
interface Req { id: string; package_name: string; days: number; price: number; title: string; description?: string | null; link_url: string | null; image_url: string; status: string; expires_at: string | null; created_at: string }

export function AdvertisementPage() {
  const { user, mode } = useAuth()
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [pkgs, setPkgs] = useState<Pkg[]>([])
  const [reqs, setReqs] = useState<Req[]>([])
  const [balance, setBalance] = useState(0)
  const [spendFee, setSpendFee] = useState(0)
  const [sel, setSel] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [link, setLink] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const retries = useRef(0)

  async function load() {
    if (!user) return
    const [p, r, w] = await Promise.all([
      supabase.from('ad_packages').select('id,name,days,price').eq('is_active', true).order('sort_order').order('days'),
      supabase.from('ad_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.from('wallets').select('publisher_balance').eq('user_id', user.id).maybeSingle(),
    ])
    if (p.error) { setMissing(true); if (retries.current < 5) { retries.current += 1; setTimeout(() => { void load() }, 4000) } }
    else { setMissing(false); setPkgs((p.data ?? []) as Pkg[]); if (!sel && p.data?.[0]) setSel(p.data[0].id) }
    setReqs((r.data ?? []) as Req[])
    setBalance(Number(w.data?.publisher_balance ?? 0))
    void fetchSpendFeePercent().then(setSpendFee)
    setLoading(false)
  }
  const liveTick = useLiveTick(5000)
  useEffect(() => { void load() }, [user, liveTick]) // eslint-disable-line

  if (mode !== 'publisher') return <Card><EmptyState title="Publisher mode only" body="Switch to Publisher mode from Account to promote your banner." /></Card>
  if (loading) return <Spinner />

  async function onImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f || !user) return
    setUploading(true); setErr('')
    try {
      const prepared = await prepareBannerImage(f)
      const path = `${user.id}/${Date.now()}-${prepared.name}`
      const { error } = await supabase.storage.from('ad-banners').upload(path, prepared, { upsert: true })
      if (error) throw error
      setImageUrl(supabase.storage.from('ad-banners').getPublicUrl(path).data.publicUrl)
    } catch { setErr('Image upload failed. Please try again.') }
    setUploading(false)
  }

  async function submit() {
    const pkg = pkgs.find((x) => x.id === sel)
    if (!pkg) { setErr('Select a package first.'); return }
    if (!title.trim()) { setErr('Give your banner a name.'); return }
    if (!description.trim()) { setErr('Write a short description for admin check.'); return }
    if (!imageUrl) { setErr('Upload your banner image first.'); return }
    const charge = applySpendFee(Number(pkg.price), spendFee)
    if (balance < charge) { setErr(`Not enough Deposit balance. Need ${formatTaka(charge)}, you have ${formatTaka(balance)}.`); return }
    setBusy(true); setErr(''); setMsg('')
    let { data, error } = await supabase.rpc('submit_ad_request', { p_package: pkg.id, p_title: title.trim(), p_description: description.trim(), p_link: link.trim(), p_image: imageUrl })
    if (error) { // migration 0046 not run yet — old signature, description saves after setup
      const fb = await supabase.rpc('submit_ad_request', { p_package: pkg.id, p_title: title.trim(), p_link: link.trim(), p_image: imageUrl })
      data = fb.data; error = fb.error
    }
    setBusy(false)
    if (error || !data?.ok) { setErr(data?.reason === 'insufficient_balance' ? 'Not enough Deposit balance.' : 'Could not send request. Please try again.'); return }
    setMsg('Request sent! Admin accept korlei banner Home-e live hobe.')
    setTitle(''); setDescription(''); setLink(''); setImageUrl('')
    void load()
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Icon3D icon={Rocket} tone="gold" />
          <div>
            <strong style={{ fontSize: 18 }}>Promote your banner</strong>
            <div style={{ color: '#64748b', fontSize: 13 }}>Your banner will show on the Home dashboard banner slider. Deposit balance: <b>{formatTaka(balance)}</b></div>
          </div>
        </div>
      </Card>
      {missing ? <Notice tone="warn">Advertisement system is being set up. Please try again soon.</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <strong>1. Select package</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12, marginTop: 12 }}>
          {pkgs.map((p) => (
            <button key={p.id} type="button" onClick={() => setSel(p.id)}
              style={{ textAlign: 'left', padding: 16, borderRadius: 16, cursor: 'pointer', background: '#fff',
                border: sel === p.id ? '2px solid #f5c542' : '1px solid #e2e8f0', boxShadow: sel === p.id ? '0 8px 24px rgba(245,197,66,.35)' : 'none' }}>
              <Icon3D icon={CalendarDays} tone={sel === p.id ? 'gold' : 'navy'} size="sm" />
              <div style={{ fontWeight: 800, marginTop: 8 }}>{p.name}</div>
              <div style={{ color: '#64748b', fontSize: 13 }}>{p.days} days live</div>
              <div style={{ fontWeight: 800, color: '#16a34a', fontSize: 18 }}>{formatTaka(applySpendFee(Number(p.price), spendFee))}</div>
              {sel === p.id ? <Badge tone="gold">Selected</Badge> : null}
            </button>
          ))}
          {pkgs.length === 0 && !missing ? <EmptyState title="No packages yet" body="Admin will add advertisement packages soon." /> : null}
        </div>
      </Card>

      <Card>
        <strong>2. Your banner</strong>
        <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          <Field label="Banner name"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. My Shop Offer" maxLength={80} /></Field>
          <Field label="Description"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this banner about? Admin will check this before accepting." maxLength={500} rows={3} /></Field>
          <Field label="Banner link (optional)"><TextInput value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://your-website.com" /></Field>
          <div className="vc-image-picker" style={{ margin: 0 }}>
            <div className="vc-image-picker-head">
              <Icon3D icon={ImagePlus} tone="violet" size="sm" />
              <span><strong>Banner image</strong><small>YouTube size 1280×720 — full image shows, nothing cropped</small></span>
            </div>
            {imageUrl ? (
              <div className="vc-image-preview">
                <img src={imageUrl} alt="Banner preview" />
                <div className="vc-image-preview-actions">
                  <label className="btn btn-ghost btn-sm vc-image-btn"><RefreshCw size={14} className="inline-ico" /> {uploading ? 'Uploading…' : 'Replace'}<input type="file" accept="image/*" hidden onChange={onImage} /></label>
                  <button type="button" className="btn btn-ghost btn-sm vc-image-btn" onClick={() => setImageUrl('')}><Trash2 size={14} className="inline-ico" /> Remove</button>
                </div>
              </div>
            ) : (
              <label className="vc-image-drop">
                <ImagePlus size={26} strokeWidth={2.2} />
                <span>{uploading ? 'Uploading…' : 'Add banner image'}</span>
                <small>1280×720 recommended — compressed automatically</small>
                <input type="file" accept="image/*" hidden onChange={onImage} />
              </label>
            )}
          </div>
          <Button block disabled={busy || uploading || missing} onClick={() => void submit()}>
            <Megaphone size={16} /> {busy ? 'Sending…' : 'Pay from Deposit balance & send request'}
          </Button>
        </div>
      </Card>

      <Card>
        <strong>My advertisements</strong>
        <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          {reqs.length === 0 ? <EmptyState title="No advertisement yet" /> : reqs.map((r) => (
            <div key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'center', border: '1px solid #eef2f7', borderRadius: 14, padding: 10 }}>
              <img src={r.image_url} alt="" style={{ width: 96, aspectRatio: '16/9', objectFit: 'contain', borderRadius: 10 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{r.title}</b>
                {r.description ? <div style={{ color: '#475569', fontSize: 12 }}>{r.description}</div> : null}
                <div style={{ color: '#64748b', fontSize: 12 }}>{r.package_name} · {r.days} days · {formatTaka(r.price)} · {formatDate(r.created_at)}{r.expires_at ? ` · until ${formatDate(r.expires_at)}` : ''}</div>
              </div>
              <Badge tone={r.status === 'approved' ? 'green' : r.status === 'pending' ? 'gold' : 'grey'}>{r.status}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
