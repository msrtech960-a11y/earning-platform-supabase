import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  formatDate,
  formatTaka,
  statusBadge,
} from '../components/ui'
import type { Deposit, DepositKind, DepositStatus, ReaderPayment } from '../lib/types'

const MONEY_NOTICE =
  'Money move pending — the wallet credit/debit runs in the money Edge Function (next phase). Approve only after you have actually sent or verified the payment.'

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

const STATUS_TABS: Array<'all' | DepositStatus> = ['all', 'pending', 'approved', 'rejected']

export function AdminDeposits() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [readerMap, setReaderMap] = useState<Record<string, ReaderPayment>>({})
  const [tab, setTab] = useState<'all' | DepositStatus>('all')
  const [kind, setKind] = useState<'all' | DepositKind>('all')
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('deposits')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as Deposit[]
    setDeposits(list)
    const trxIds = [...new Set(list.filter((d) => d.status === 'pending').map((d) => d.trx_id))]
    if (trxIds.length > 0) {
      const { data: readerData } = await supabase
        .from('reader_payments')
        .select('*')
        .in('trx_id', trxIds)
      const map: Record<string, ReaderPayment> = {}
      for (const r of (readerData ?? []) as ReaderPayment[]) map[r.trx_id] = r
      setReaderMap(map)
    } else {
      setReaderMap({})
    }
    setLoading(false)
  }

  const filtered = deposits.filter((d) => {
    if (tab !== 'all' && d.status !== tab) return false
    if (kind !== 'all' && d.kind !== kind) return false
    return true
  })

  async function review(d: Deposit, approve: boolean) {
    setBusyId(d.id)
    setNotice('')
    const status = approve ? 'approved' : 'rejected'
    const { error: err } = await supabase
      .from('deposits')
      .update({
        status,
        verified: approve,
        reviewed_by: user?.id ?? null,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', d.id)
    if (err) setError(err.message)
    else {
      setNotice(
        `Deposit ${d.trx_id} ${status}. ${approve ? 'Wallet credit runs in the money Edge Function — no balance was changed here.' : ''}`,
      )
      await audit(user?.id, profile?.role ?? 'admin', `deposit_${status}`, 'deposit', d.id, `${d.trx_id} · ${formatTaka(Number(d.amount))}`)
      await load()
    }
    setBusyId(null)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Deposits" sub={`${deposits.length} latest deposits`} />
      <Notice tone="warn">{MONEY_NOTICE}</Notice>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <div className="tabs">
        {STATUS_TABS.map((t) => (
          <button
            key={t}
            type="button"
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'all' ? 'All' : t}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <SelectInput value={kind} onChange={(e) => setKind(e.target.value as 'all' | DepositKind)} aria-label="Kind filter">
          <option value="all">All kinds</option>
          <option value="auto">auto</option>
          <option value="qr">qr</option>
          <option value="manual">manual</option>
        </SelectInput>
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No deposits in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>TrxID</th>
                  <th>User</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Sender</th>
                  <th>Verified</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const reader = readerMap[d.trx_id]
                  return (
                    <tr key={d.id}>
                      <td className="mono small">{d.trx_id}</td>
                      <td className="mono small">{d.user_email ?? d.user_id}</td>
                      <td>{formatTaka(Number(d.amount))}</td>
                      <td className="small">
                        {d.method_name} · {d.kind}
                      </td>
                      <td className="mono small">{d.sender_number || '—'}</td>
                      <td>{d.verified ? <Badge tone="green">verified</Badge> : <Badge tone="grey">unverified</Badge>}</td>
                      <td>{statusBadge(d.status)}</td>
                      <td className="small">{formatDate(d.created_at)}</td>
                      <td>
                        {d.status === 'pending' ? (
                          <>
                            <div className="kv small">
                              {reader ? (
                                <>
                                  <div>
                                    Reader: {formatTaka(Number(reader.amount))} · {reader.method ?? '—'} ·{' '}
                                    {reader.sender ?? '—'}
                                  </div>
                                  <div>
                                    Used: {reader.used ? 'yes' : 'no'} · Status: {reader.status ?? '—'}
                                  </div>
                                </>
                              ) : (
                                <div className="muted">No reader record</div>
                              )}
                            </div>
                            <div className="row-actions mt">
                              <Button tone="green" className="btn-sm" disabled={busyId === d.id} onClick={() => void review(d, true)}>
                                Approve
                              </Button>
                              <Button tone="danger" className="btn-sm" disabled={busyId === d.id} onClick={() => void review(d, false)}>
                                Reject
                              </Button>
                            </div>
                          </>
                        ) : (
                          <span className="muted small">Reviewed</span>
                        )}
                      </td>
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
