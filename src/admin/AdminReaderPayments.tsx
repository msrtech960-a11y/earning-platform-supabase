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
  statusBadge,
} from '../components/ui'
import type { Deposit, ReaderPayment } from '../lib/types'

export function AdminReaderPayments() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rows, setRows] = useState<ReaderPayment[]>([])
  const [depositMap, setDepositMap] = useState<Record<string, Deposit>>({})

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('reader_payments')
      .select('*')
      .order('received_at', { ascending: false })
      .limit(50)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as ReaderPayment[]
    setRows(list)
    const trxIds = [...new Set(list.map((r) => r.trx_id))]
    if (trxIds.length > 0) {
      const { data: depData } = await supabase.from('deposits').select('*').in('trx_id', trxIds)
      const map: Record<string, Deposit> = {}
      for (const d of (depData ?? []) as Deposit[]) map[d.trx_id] = d
      setDepositMap(map)
    }
    setLoading(false)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Reader Payments" sub="Payment records sent by the reader app (read-only)" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No reader payments yet" body="Records appear here once the reader app sends a payment." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>TrxID</th>
                  <th>Amount</th>
                  <th>Sender</th>
                  <th>Method</th>
                  <th>SIM</th>
                  <th>Source</th>
                  <th>Used</th>
                  <th>Status</th>
                  <th>Matched deposit</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const dep = depositMap[r.trx_id]
                  return (
                    <tr key={r.trx_id}>
                      <td className="mono small">{r.trx_id}</td>
                      <td>{formatTaka(Number(r.amount))}</td>
                      <td className="mono small">{r.sender ?? '—'}</td>
                      <td className="small">{r.method ?? '—'}</td>
                      <td className="small">{r.sim_slot ?? '—'}</td>
                      <td className="small">{r.source ?? '—'}</td>
                      <td>{r.used ? <Badge tone="blue">used</Badge> : <Badge tone="grey">unused</Badge>}</td>
                      <td>{r.status ? statusBadge(r.status) : <Badge tone="grey">—</Badge>}</td>
                      <td>
                        {dep ? (
                          statusBadge(dep.status)
                        ) : (
                          <span className="muted small">No deposit yet</span>
                        )}
                      </td>
                      <td className="small">{formatDate(r.received_at ?? r.created_at)}</td>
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
