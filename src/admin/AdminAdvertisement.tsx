// Admin Advertisement (William 2026-12-15): packages CRUD + requests
// accept/reject. Accept -> Home banner live for package days (auto-expire).
// Reject -> refund to publisher Deposit balance (RPC).
import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Badge, Button, Card, EmptyState, Field, Notice, PageHead, Spinner, TextInput, formatDate, formatTaka } from '../components/ui'

interface Pkg { id: string; name: string; days: number; price: number; is_active: boolean; sort_order: number }
interface Req { id: string; user_id: string; package_name: string; days: number; price: number; title: string; description?: string | null; link_url: string | null; image_url: string; status: string; expires_at: string | null; created_at: string }

export function AdminAdvertisement() {
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [pkgs, setPkgs] = useState<Pkg[]>([])
  const [reqs, setReqs] = useState<Req[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [editId, setEditId] = useState<string | null>(null)
  const [name, setName] = useState(''); const [days, setDays] = useState('7'); const [price, setPrice] = useState('100'); const [active, setActive] = useState(true)
  const [busy, setBusy] = useState('')
  const [detail, setDetail] = useState<Req | null>(null)
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('')

  async function load() {
    const [p, r] = await Promise.all([
      supabase.from('ad_packages').select('*').order('sort_order').order('days'),
      supabase.from('ad_requests').select('*').order('created_at', { ascending: false }).limit(100),
    ])
    if (p.error) setMissing(true)
    setPkgs((p.data ?? []) as Pkg[]); setReqs((r.data ?? []) as Req[])
    const ids = [...new Set(((r.data ?? []) as Req[]).map((x) => x.user_id))]
    if (ids.length) {
      const { data } = await supabase.from('profiles').select('id,name,email').in('id', ids)
      const m: Record<string, string> = {}
      for (const u of data ?? []) m[u.id] = u.email && u.name ? `${u.name} (${u.email})` : (u.name || u.email)
      setNames(m)
    }
    setLoading(false)
  }
  const liveTick = useRealtimeTick()
  useEffect(() => { void load() }, [liveTick])

  async function savePkg() {
    if (!name.trim() || !(Number(days) > 0) || Number(price) < 0) { setErr('Name, days and price thik kore dao.'); return }
    setBusy('pkg'); setErr('')
    const row = { name: name.trim(), days: Number(days), price: Number(price), is_active: active }
    const { error } = editId
      ? await supabase.from('ad_packages').update(row).eq('id', editId)
      : await supabase.from('ad_packages').insert({ ...row, sort_order: pkgs.length + 1 })
    setBusy('')
    if (error) { setErr(error.message); return }
    setMsg('Package saved.'); setEditId(null); setName(''); void load()
  }
  async function delPkg(id: string) {
    if (!window.confirm('Delete this package?')) return
    await supabase.from('ad_packages').delete().eq('id', id); void load()
  }
  async function review(r: Req, approve: boolean) {
    setBusy(r.id); setErr(''); setMsg('')
    const { data, error } = await supabase.rpc('review_ad_request', { p_id: r.id, p_approve: approve })
    setBusy('')
    if (error || !data?.ok) { setErr('Review failed: ' + (data?.reason ?? error?.message ?? '')); return }
    setDetail(null)
    setMsg(approve ? 'Accepted — banner Home-e live.' : 'Rejected — taka Deposit balance-e refund hoyeche.')
    void load()
  }

  async function deleteLive(r: Req) {
    if (!window.confirm('Delete this LIVE advertisement now? Banner will be removed immediately. NO refund will be given.')) return
    setBusy(r.id); setErr(''); setMsg('')
    const { data, error } = await supabase.rpc('delete_live_ad', { p_id: r.id })
    setBusy('')
    if (error || !data?.ok) { setErr('Delete failed: ' + (data?.reason ?? error?.message ?? 'migration 0047 run kora baki')); return }
    setDetail(null); setMsg('Advertisement deleted — banner removed, no refund.'); void load()
  }

  if (loading) return <Spinner />
  return (
    <div>
      <PageHead title="Advertisement" sub="Packages + publisher banner requests" />
      {missing ? <Notice tone="warn">Migration 0045 run kora baki — run korlei packages/requests kaj korbe.</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <strong>{editId ? 'Edit package' : 'Create package'}</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12, marginTop: 12 }}>
          <Field label="Package name"><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="7 Days" /></Field>
          <Field label="Days"><TextInput type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
          <Field label="Price (Tk)"><TextInput type="number" min={0} step="0.001" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Active"><TextInput type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} style={{ width: 22, height: 22 }} /></Field>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <Button disabled={busy === 'pkg' || missing} onClick={() => void savePkg()}>{editId ? 'Save package' : 'Create package'}</Button>
          {editId ? <Button tone="ghost" onClick={() => { setEditId(null); setName('') }}>Cancel</Button> : null}
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
          {pkgs.map((p) => (
            <div key={p.id} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid #eef2f7', borderRadius: 12, padding: 10 }}>
              <div style={{ flex: 1 }}><b>{p.name}</b> · {p.days} days · {formatTaka(p.price)} {p.is_active ? '' : '(inactive)'}</div>
              <Button tone="ghost" onClick={() => { setEditId(p.id); setName(p.name); setDays(String(p.days)); setPrice(String(p.price)); setActive(p.is_active) }}>Edit</Button>
              <Button tone="ghost" onClick={() => void delPkg(p.id)}>Delete</Button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <strong>Requests</strong>
        <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          {reqs.length === 0 ? <EmptyState title="No requests yet" /> : reqs.map((r) => (
            <div key={r.id} role="button" tabIndex={0} title="Click to check this request" onClick={() => setDetail(r)} onKeyDown={(e) => { if (e.key === 'Enter') setDetail(r) }} style={{ display: 'flex', gap: 12, alignItems: 'center', border: r.status === 'pending' ? '1px solid #f5c542' : '1px solid #eef2f7', borderRadius: 14, padding: 10, flexWrap: 'wrap', cursor: 'pointer' }}>
              <img src={r.image_url} alt="" style={{ width: 128, aspectRatio: '16/9', objectFit: 'contain', borderRadius: 10 }} />
              <div style={{ flex: 1, minWidth: 200 }}>
                <b>{r.title}</b> <Badge tone={r.status === 'approved' ? 'green' : r.status === 'pending' ? 'gold' : 'grey'}>{r.status}</Badge>
                <div style={{ color: '#64748b', fontSize: 12 }}>
                  {names[r.user_id] ?? r.user_id} · {r.package_name} · {r.days} days · {formatTaka(r.price)} · {formatDate(r.created_at)}
                  {r.expires_at ? ` · until ${formatDate(r.expires_at)}` : ''}{r.link_url ? <> · <a href={r.link_url} target="_blank" rel="noreferrer">{r.link_url}</a></> : null}
                </div>
              </div>
              <Button tone="ghost" onClick={(e) => { e.stopPropagation(); setDetail(r) }}>{r.status === 'pending' ? 'Check request' : 'View'}</Button>
              {r.status === 'approved' ? <Button tone="ghost" disabled={busy === r.id} onClick={(e) => { e.stopPropagation(); void deleteLive(r) }}>Delete live ad</Button> : null}
            </div>
          ))}
        </div>
      </Card>

      {detail ? (
        <div className="sheet-overlay" style={{ alignItems: 'center', padding: 16 }} onClick={() => setDetail(null)}>
          <div className="sheet" style={{ maxWidth: 640, borderRadius: 22 }} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>Advertisement request</h3>
              <button type="button" className="sheet-close" aria-label="Close" onClick={() => setDetail(null)}>✕</button>
            </div>
            <img src={detail.image_url} alt="" style={{ width: '100%', aspectRatio: '16/9', objectFit: 'contain', borderRadius: 14, marginTop: 14, background: '#f8fafc' }} />
            <div style={{ display: 'grid', gap: 10, marginTop: 14, fontSize: 14 }}>
              <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>TITLE</div><b style={{ fontSize: 17 }}>{detail.title}</b>{' '}
                <Badge tone={detail.status === 'approved' ? 'green' : detail.status === 'pending' ? 'gold' : 'grey'}>{detail.status}</Badge></div>
              <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>DESCRIPTION</div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{detail.description || '— no description —'}</div></div>
              <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>LINK</div>
                {detail.link_url ? <a href={detail.link_url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{detail.link_url}</a> : '— no link —'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10 }}>
                <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>PUBLISHER</div>{names[detail.user_id] ?? detail.user_id}</div>
                <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>PACKAGE</div>{detail.package_name} · {detail.days} days</div>
                <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>PRICE PAID</div>{formatTaka(detail.price)}</div>
                <div><div style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>SENT</div>{formatDate(detail.created_at)}{detail.expires_at ? ` · live until ${formatDate(detail.expires_at)}` : ''}</div>
              </div>
            </div>
            {detail.status === 'pending' ? (
              <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                <Button disabled={busy === detail.id} onClick={() => void review(detail, true)}>{busy === detail.id ? 'Working…' : 'Accept & live'}</Button>
                <Button tone="ghost" disabled={busy === detail.id} onClick={() => void review(detail, false)}>Reject & refund</Button>
              </div>
            ) : detail.status === 'approved' ? (
              <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
                <Button disabled={busy === detail.id} onClick={() => void deleteLive(detail)}>{busy === detail.id ? 'Working…' : 'Delete live ad (no refund)'}</Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
