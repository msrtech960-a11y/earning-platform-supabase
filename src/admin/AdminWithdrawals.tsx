import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Button,
  Card,
  EmptyState,
  Notice,
  PageHead,
  Spinner,
  formatDate,
  formatTaka,
  statusBadge,
} from '../components/ui'
import { publicName } from '../lib/data'
import type { Profile, Withdrawal, WithdrawalStatus } from '../lib/types'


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

const TABS: Array<'all' | WithdrawalStatus> = ['all', 'pending', 'paid', 'rejected']

export function AdminWithdrawals() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [profiles, setProfiles] = useState<Record<string, Profile>>({})
  const [tab, setTab] = useState<'all' | WithdrawalStatus>('all')
  const [busyId, setBusyId] = useState<string | null>(null)

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('withdrawals')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }
    const list = (data ?? []) as Withdrawal[]
    setWithdrawals(list)
    const ids = [...new Set(list.map((w) => w.user_id))]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('*').in('id', ids)
      const map: Record<string, Profile> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p
      setProfiles(map)
    }
    setLoading(false)
  }

  const filtered = tab === 'all' ? withdrawals : withdrawals.filter((w) => w.status === tab)

  async function review(w: Withdrawal, approve: boolean) {
    setBusyId(w.id)
    setNotice('')
    const now = new Date().toISOString()
    if (approve) {
      const p = profiles[w.user_id]
      const { error: err } = await supabase
        .from('withdrawals')
        .update({ status: 'paid', reviewed_by: user?.id ?? null, reviewed_at: now })
        .eq('id', w.id)
      if (err) {
        setError(err.message)
        setBusyId(null)
        return
      }
      const { error: err2 } = await supabase.from('public_withdrawals').insert({
        id: w.id,
        user_name: publicName(p?.name ?? null, p?.email ?? null),
        amount: Number(w.amount),
        method: w.method,
        paid_at: now,
      })
      if (err2) {
        setError(`Withdrawal marked paid, but the public record failed: ${err2.message}`)
        setBusyId(null)
        return
      }
      setNotice(`Withdrawal ${formatTaka(Number(w.amount))} marked paid and published. Wallet debit runs in the money Edge Function — no balance was changed here.`)
      await audit(user?.id, profile?.role ?? 'admin', 'withdrawal_paid', 'withdrawal', w.id, `${formatTaka(Number(w.amount))} · ${w.method}`)
    } else {
      const { error: err } = await supabase
        .from('withdrawals')
        .update({ status: 'rejected', reviewed_by: user?.id ?? null, reviewed_at: now })
        .eq('id', w.id)
      if (err) setError(err.message)
      else {
        setNotice('Withdrawal rejected.')
        await audit(user?.id, profile?.role ?? 'admin', 'withdrawal_rejected', 'withdrawal', w.id, `${formatTaka(Number(w.amount))} · ${w.method}`)
      }
    }
    await load()
    setBusyId(null)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead
        title="Withdrawals"
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'all' ? 'All' : t}
          </button>
        ))}
      </div>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No withdrawals in this filter" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Account details</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((w) => (
                  <tr key={w.id}>
                    <td className="mono small">{profiles[w.user_id]?.email ?? w.user_id}</td>
                    <td>
                      {w.currency === 'USD' && w.usd_amount != null ? (
                        <>
                          <b>${Number(w.usd_amount).toFixed(2)} USD</b>
                          <div className="small muted">−{formatTaka(Number(w.amount))}{w.rate ? ` · ${w.rate} Tk/USD` : ''}</div>
                        </>
                      ) : (
                        formatTaka(Number(w.amount))
                      )}
                    </td>
                    <td>{w.method}{w.currency === 'USD' ? ' ($ USD)' : ''}</td>
                    <td className="mono small">{w.currency === 'USD' ? `UID: ${w.account_details}` : w.account_details}</td>
                    <td>{statusBadge(w.status)}</td>
                    <td className="small">{formatDate(w.created_at)}</td>
                    <td>
                      {w.status === 'pending' ? (
                        <div className="row-actions">
                          <Button tone="green" className="btn-sm" disabled={busyId === w.id} onClick={() => void review(w, true)}>
                            Approve (paid)
                          </Button>
                          <Button tone="danger" className="btn-sm" disabled={busyId === w.id} onClick={() => void review(w, false)}>
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="muted small">Reviewed</span>
                      )}
                    </td>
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
