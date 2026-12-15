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
]

export function AdminTransactions() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rows, setRows] = useState<WalletTransaction[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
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
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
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
            {t}
          </button>
        ))}
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No transactions in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>User</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Reference</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="mono small">{r.id.slice(0, 8)}…</td>
                    <td className="mono small">{emails[r.user_id] ?? r.user_id}</td>
                    <td>
                      <Badge tone="blue">{r.type}</Badge>
                    </td>
                    <td>{formatTaka(Number(r.amount))}</td>
                    <td className="small">{r.status}</td>
                    <td className="mono small">{r.reference_id ?? '—'}</td>
                    <td className="small">{formatDate(r.created_at)}</td>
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
