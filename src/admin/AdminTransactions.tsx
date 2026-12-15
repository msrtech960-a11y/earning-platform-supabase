import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  Badge,
  Card,
  EmptyState,
  Notice,
  PageHead,
  Spinner,
  formatDate,
  formatTaka,
} from '../components/ui'
import type { Profile, TransactionType, WalletTransaction } from '../lib/types'

const TYPES: TransactionType[] = [
  'earn',
  'withdrawal',
  'deposit',
  'refund',
  'adjustment',
  'boost_fund',
  'boost_claim',
  'boost_refund',
  'video_post_fee',
  'verification_fee',
  'referral_commission',
]

const TYPE_LABEL: Record<string, string> = {
  earn: 'Earning',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  refund: 'Refund',
  adjustment: 'Adjustment',
  boost_fund: 'Boost',
  boost_claim: 'Earning',
  boost_refund: 'Campaign refund',
  video_post_fee: 'Video post fee',
  verification_fee: 'Verification fee',
  referral_commission: 'Referral commission',
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface UserInfo { name: string; email: string }
interface RefInfo { title: string; platform?: string }

export function AdminTransactions() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rows, setRows] = useState<WalletTransaction[]>([])
  const [users, setUsers] = useState<Record<string, UserInfo>>({})
  const [refs, setRefs] = useState<Record<string, RefInfo>>({})
  const [tab, setTab] = useState<'all' | TransactionType>('all')

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('wallet_transactions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as WalletTransaction[]
    setRows(list)
    const ids = [...new Set(list.map((r) => r.user_id))]
    const refIds = [...new Set(list
      .map((r) => (r.reference_id ?? '').replace(/^advertisement:/, ''))
      .filter((r) => UUID_RE.test(r)))]
    const [profRes, campRes, taskRes, boostRes] = await Promise.all([
      ids.length
        ? supabase.from('profiles').select('id, email, name, display_name').in('id', ids)
        : Promise.resolve({ data: [] }),
      refIds.length
        ? supabase.from('video_campaigns').select('id,title,platform').in('id', refIds)
        : Promise.resolve({ data: [] }),
      refIds.length
        ? supabase.from('tasks').select('id,title,platform').in('id', refIds)
        : Promise.resolve({ data: [] }),
      refIds.length
        ? supabase.from('boosts').select('id,title,platform').in('id', refIds)
        : Promise.resolve({ data: [] }),
    ])
    const umap: Record<string, UserInfo> = {}
    for (const p of (profRes.data ?? []) as Profile[]) {
      umap[p.id] = { name: p.display_name || p.name || p.email, email: p.email }
    }
    setUsers(umap)
    const rmap: Record<string, RefInfo> = {}
    for (const rows2 of [campRes.data, taskRes.data, boostRes.data]) {
      for (const r of (rows2 ?? []) as { id: string; title: string; platform?: string }[]) {
        if (!rmap[r.id]) rmap[r.id] = { title: r.title, platform: r.platform }
      }
    }
    setRefs(rmap)
    setLoading(false)
  }

  function subject(r: WalletTransaction): { title: string; sub?: string } {
    const label = TYPE_LABEL[r.type] ?? r.type.replace(/_/g, ' ')
    const ref = r.reference_id ?? ''
    if (ref.startsWith('advertisement:')) return { title: 'Advertisement', sub: label }
    const bare = ref.replace(/^advertisement:/, '')
    if (UUID_RE.test(bare) && refs[bare]) {
      const info = refs[bare]
      return { title: info.title, sub: info.platform ? `${info.platform} · ${label}` : label }
    }
    if (r.type === 'deposit' && ref && !UUID_RE.test(ref)) return { title: label, sub: ref }
    if (ref === 'profile-verification') return { title: 'Profile verification' }
    if (ref.startsWith('level:') || r.id.startsWith('level-reward-')) return { title: 'Level reward' }
    if (ref.startsWith('admin:')) return { title: 'Balance adjustment' }
    if (r.type === 'referral_commission') return { title: label, sub: 'From referral' }
    return { title: label }
  }

  const filtered = tab === 'all' ? rows : rows.filter((r) => r.type === tab)

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Transactions" />
      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="tabs">
        <button type="button" className={`tab${tab === 'all' ? ' active' : ''}`} onClick={() => setTab('all')}>
          All
        </button>
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {TYPE_LABEL[t] ?? t}
          </button>
        ))}
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No transactions in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data admin-tx-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Subject</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const u = users[r.user_id]
                  const s = subject(r)
                  return (
                    <tr key={r.id}>
                      <td className="admin-tx-user">
                        <div className="admin-tx-name">{u?.name ?? 'User'}</div>
                        {u?.email && u.email !== u.name ? <div className="small admin-tx-email">{u.email}</div> : null}
                      </td>
                      <td className="admin-tx-subject">
                        <div className="admin-tx-name">{s.title}</div>
                        {s.sub ? <div className="small">{s.sub}</div> : null}
                      </td>
                      <td className="admin-tx-nowrap">
                        <Badge tone="blue">{TYPE_LABEL[r.type] ?? r.type.replace(/_/g, ' ')}</Badge>
                      </td>
                      <td className="admin-tx-nowrap">{formatTaka(Number(r.amount))}</td>
                      <td className="small admin-tx-nowrap">{r.status}</td>
                      <td className="small admin-tx-nowrap">{formatDate(r.created_at)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
