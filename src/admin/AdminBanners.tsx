// ---------------------------------------------------------------------------
// AdminBanners — "Banners & Live Message" (William 2026-12-13).
// CRUD for Home banner slider (image upload or link, title, optional click
// link, order, active) + live message text/on-off in platform_settings.
// Needs migration 0016; shows a clear notice until it has run.
// ---------------------------------------------------------------------------
import { useEffect, useState, type ChangeEvent } from 'react'
import { ImagePlus, Megaphone } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { prepareBannerImage } from '../lib/compressImage'
import { useAuth } from '../lib/auth'
import { fetchSettings, settingBool } from '../lib/data'
import type { HomeBanner } from '../lib/homeContent'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHead,
  Spinner,
  TextArea,
  TextInput, Icon3D } from '../components/ui'

const BUCKET = 'home-banners'

export function AdminBanners() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [banners, setBanners] = useState<HomeBanner[]>([])
  const [tableMissing, setTableMissing] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [liveMessage, setLiveMessage] = useState('')
  const [liveEnabled, setLiveEnabled] = useState(false)
  const [savingLive, setSavingLive] = useState(false)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const [{ data, error: err }, settings] = await Promise.all([
      supabase
        .from('home_banners')
        .select('id, title, image_url, link_url, sort_order, is_active, created_at')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      fetchSettings(),
    ])
    if (err) {
      setTableMissing(true)
      setBanners([])
    } else {
      setTableMissing(false)
      setBanners((data ?? []) as HomeBanner[])
    }
    const lm = settings['live_message']
    setLiveMessage(typeof lm === 'string' ? lm : '')
    setLiveEnabled(settingBool(settings, 'live_message_enabled', false))
    setLoading(false)
  }

  function resetForm() {
    setEditingId(null)
    setTitle('')
    setImageUrl('')
    setLinkUrl('')
    setSortOrder(String(banners.length))
    setIsActive(true)
  }

  function startEdit(b: HomeBanner) {
    setEditingId(b.id)
    setTitle(b.title ?? '')
    setImageUrl(b.image_url ?? '')
    setLinkUrl(b.link_url ?? '')
    setSortOrder(String(b.sort_order ?? 0))
    setIsActive(b.is_active)
    setNotice('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function onImageFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Banner file must be an image (PNG, JPG, …).')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Banner image must be smaller than 5 MB.')
      return
    }
    setUploading(true)
    setError('')
    // Auto centre-crop + resize to 1280x720 (16:9 YouTube thumbnail).
    const compressed = await prepareBannerImage(file)
    const ext = (compressed.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
    const path = `banners/${crypto.randomUUID()}.${ext}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, compressed, {
      cacheControl: '3600',
      upsert: false,
      contentType: compressed.type || file.type,
    })
    setUploading(false)
    if (upErr) {
      setError(`Image upload failed: ${upErr.message} (migration 0016 run হয়েছে কিনা দেখুন)`)
      return
    }
    setImageUrl(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl)
    setNotice('Image uploaded (1280×720, 16:9) — এখন Save banner চাপুন।')
  }

  async function saveBanner() {
    if (!imageUrl.trim()) {
      setError('Banner image দিন — upload করুন অথবা image link বসান।')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const row = {
      title: title.trim(),
      image_url: imageUrl.trim(),
      link_url: linkUrl.trim() || null,
      sort_order: Number(sortOrder) || 0,
      is_active: isActive,
    }
    const res = editingId
      ? await supabase.from('home_banners').update(row).eq('id', editingId)
      : await supabase.from('home_banners').insert({ ...row, created_by: user?.id ?? null })
    setSaving(false)
    if (res.error) {
      setError(res.error.message)
      return
    }
    setNotice(editingId ? 'Banner updated.' : 'Banner added — Home-এ slider-এ দেখাবে।')
    resetForm()
    await load()
  }

  async function toggleActive(b: HomeBanner) {
    setBusyId(b.id)
    const { error: err } = await supabase
      .from('home_banners')
      .update({ is_active: !b.is_active })
      .eq('id', b.id)
    setBusyId(null)
    if (err) setError(err.message)
    else await load()
  }

  async function deleteBanner(b: HomeBanner) {
    if (!window.confirm(`Delete banner "${b.title || 'Untitled'}"?`)) return
    setBusyId(b.id)
    const { error: err } = await supabase.from('home_banners').delete().eq('id', b.id)
    setBusyId(null)
    if (err) setError(err.message)
    else {
      setNotice('Banner deleted.')
      await load()
    }
  }

  async function saveLiveMessage() {
    setSavingLive(true)
    setError('')
    setNotice('')
    const entries: Array<[string, unknown]> = [
      ['live_message', liveMessage.trim()],
      ['live_message_enabled', liveEnabled],
    ]
    for (const [key, value] of entries) {
      const { error: err } = await supabase
        .from('platform_settings')
        .upsert({ key, value, updated_by: user?.id ?? null }, { onConflict: 'key' })
      if (err) {
        setSavingLive(false)
        setError(err.message)
        return
      }
    }
    setSavingLive(false)
    setNotice('Live message saved — Home-এ দেখাবে।')
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead
        title="Banners & Live Message"
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {tableMissing ? (
        <Notice tone="warn">
           home_banners table এখনো তৈরি হয়নি — Supabase SQL Editor-এ migration{' '}
          <b>0016_home_banners_live_message.sql</b>Run করুন, তারপর এই পেজ refresh করুন।
        </Notice>
      ) : null}

      <Card className="mt">
        <h3>{editingId ? 'Edit banner' : 'Add banner'}</h3>
        <Field label="Banner title">
          <TextInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Eid bonus — double reward!"
          />
        </Field>
        <Field label="Banner image link">
          <TextInput
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://…/banner.jpg"
          />
        </Field>
        <Field
          label="…or upload image (1280 × 720)"
          hint="YouTube long-video thumbnail size: 1280 × 720 (16:9) — এই size-এর ছবি দিলে সম্পূর্ণ thumbnail-টাই Home-এ দেখাবে, কিছু কাটবে না। অন্য size দিলে মাঝখান থেকে auto crop করে 1280×720 বানিয়ে নেওয়া হবে।"
        >
          <input type="file" accept="image/*" onChange={onImageFile} disabled={uploading} />
          {uploading ? <span className="small muted">Uploading…</span> : null}
        </Field>
        {imageUrl.trim() ? (
          <img
            src={imageUrl.trim()}
            alt="Banner preview"
            style={{ width: '100%', maxWidth: 520, aspectRatio: '16 / 9', objectFit: 'contain', borderRadius: 14, display: 'block' }}
          />
        ) : null}
        <Field
          label="Click link (optional)"
        >
          <TextInput
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://… অথবা #/tasks (খালি = no link)"
          />
        </Field>
        <Field label="Order">
          <TextInput
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
        </Field>
        <label className="field">
          <span className="field-label">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />{' '}
            Active (Home-এ দেখাবে)
          </span>
        </label>
        <div className="quick-actions">
          <Button tone="gold" block disabled={saving || uploading} onClick={() => void saveBanner()}>
            {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add banner'}
          </Button>
          {editingId ? (
            <Button tone="navy" block onClick={resetForm}>
              Cancel edit
            </Button>
          ) : null}
        </div>
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={ImagePlus} tone="violet" size="sm" /> Banners ({banners.length})</h3>
        {banners.length === 0 ? (
          <EmptyState
            title="No banners yet"
          />
        ) : (
          banners.map((b) => (
            <div key={b.id} className="list-row">
              <img
                src={b.image_url}
                alt={b.title || 'Banner'}
                style={{ width: 96, height: 54, objectFit: 'contain', borderRadius: 10 }}
              />
              <div className="list-row-main">
                <div className="list-row-title">{b.title || '(no title)'}</div>
                <div className="list-row-sub">
                  Order {b.sort_order}
                  {b.link_url ? ` ·  ${b.link_url}` : ' · no link'}
                </div>
              </div>
              <Badge tone={b.is_active ? 'green' : 'grey'}>
                {b.is_active ? 'Active' : 'Off'}
              </Badge>
              <Button tone="navy" disabled={busyId === b.id} onClick={() => startEdit(b)}>
                Edit
              </Button>
              <Button tone="navy" disabled={busyId === b.id} onClick={() => void toggleActive(b)}>
                {b.is_active ? 'Hide' : 'Show'}
              </Button>
              <Button tone="navy" disabled={busyId === b.id} onClick={() => void deleteBanner(b)}>
                Delete
              </Button>
            </div>
          ))
        )}
      </Card>

      <Card className="mt">
        <h3 className="h-ico"><Icon3D icon={Megaphone} tone="amber" size="sm" /> Live message</h3>
        <Field label="Message text">
          <TextArea
            value={liveMessage}
            onChange={(e) => setLiveMessage(e.target.value)}
            placeholder="e.g.  আজ সব video task-এ bonus reward! তাড়াতাড়ি complete করুন।"
            rows={3}
          />
        </Field>
        <label className="field">
          <span className="field-label">
            <input
              type="checkbox"
              checked={liveEnabled}
              onChange={(e) => setLiveEnabled(e.target.checked)}
            />{' '}
            Live message ON
          </span>
        </label>
        <Button tone="gold" block disabled={savingLive} onClick={() => void saveLiveMessage()}>
          {savingLive ? 'Saving…' : 'Save live message'}
        </Button>
      </Card>
    </div>
  )
}
