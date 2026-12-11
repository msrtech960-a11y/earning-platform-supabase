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
import type { Boost, BoostClaim, BoostStatus, Profile } from '../lib/types'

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

export function AdminBoosts() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [boosts, setBoosts] = useState<Boost[]>([])
  const [claims, setClaims] = useState<BoostClaim[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data: boostData, error: err1 } = await supabase
      .from('boosts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err1) {
      setError(err1.message)
      setLoading(false)
      return
    }
    const { data: claimData, error: err2 } = await supabase
      .from('boost_claims')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err2) setError(err2.message)
    const boostList = (boostData ?? []) as Boost[]
    const claimList = (claimData ?? []) as BoostClaim[]
    setBoosts(boostList)
    setClaims(claimList)
    const ids = [...new Set([...boostList.map((b) => b.user_id), ...claimList.map((c) => c.user_id)])]
    if (ids.length > 0) {
      const { data: profData } = await supabase.from('profiles').select('id, email').in('id', ids)
      const map: Record<string, string> = {}
      for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
      setEmails(map)
    }
    setLoading(false)
  }

  async function setBoostStatus(b: Boost, status: BoostStatus) {
    setBusyId(b.id)
    setNotice('')
    const { error: err } = await supabase
      .from('boosts')
      .update({ status, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', b.id)
    if (err) setError(err.message)
    else {
      setNotice(`Boost "${b.title}" → ${status}.`)
      await audit(user?.id, profile?.role ?? 'admin', `boost_${status}`, 'boost', b.id, b.title)
      await load()
    }
    setBusyId(null)
  }

  async function deleteBoost(b: Boost) {
    if (b.status === 'completed') return
    if (!window.confirm(`Delete boost "${b.title}"? This cannot be undone.`)) return
    setBusyId(b.id)
    const { error: err } = await supabase.from('boosts').delete().eq('id', b.id)
    if (err) setError(err.message)
    else {
      await audit(user?.id, profile?.role ?? 'admin', 'boost_delete', 'boost', b.id, b.title)
      await load()
    }
    setBusyId(null)
  }

  async function reviewClaim(c: BoostClaim, approve: boolean) {
    setBusyId(c.id)
    setNotice('')
    const status = approve ? 'approved' : 'rejected'
    const { error: err } = await supabase
      .from('boost_claims')
      .update({ status, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq('id', c.id)
    if (err) setError(err.message)
    else {
      setNotice(`Claim ${status}. ${approve ? 'Reward credit runs in the money Edge Function.' : ''}`)
      await audit(user?.id, profile?.role ?? 'admin', `boost_claim_${status}`, 'boost_claim', c.id, `boost ${c.boost_id} · ${formatTaka(Number(c.reward))}`)
      await load()
    }
    setBusyId(null)
  }

  const pending = boosts.filter((b) => b.status === 'pending')
  const live = boosts.filter((b) => b.status === 'active' || b.status === 'paused')
  const done = boosts.filter((b) => b.status === 'completed' || b.status === 'cancelled')
  const pendingClaims = claims.filter((c) => c.status === 'pending')
  const boostById: Record<string, Boost> = {}
  for (const b of boosts) boostById[b.id] = b

  function boostRows(list: Boost[], showFundActions: boolean) {
    if (list.length === 0) return <EmptyState title="Nothing here" />
    return (
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Title</th>
              <th>Creator</th>
              <th>Platform</th>
              <th>Reward / view</th>
              <th>Views</th>
              <th>Total cost</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.id}>
                <td>{b.title}</td>
                <td className="mono small">{b.user_email ?? emails[b.user_id] ?? b.user_id}</td>
                <td>{b.platform}</td>
                <td>{formatTaka(Number(b.reward_per_view))}</td>
                <td>
                  {b.completed_views} / {b.total_views}
                </td>
                <td>{formatTaka(Number(b.total_cost))}</td>
                <td>{statusBadge(b.status)}</td>
                <td>
                  <div className="row-actions">
                    {showFundActions ? (
                      <>
                        <Button tone="green" className="btn-sm" disabled={busyId === b.id} onClick={() => void setBoostStatus(b, 'active')}>
                          Approve (fund)
                        </Button>
                        <Button tone="danger" className="btn-sm" disabled={busyId === b.id} onClick={() => void setBoostStatus(b, 'cancelled')}>
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {b.status === 'active' ? (
                      <Button tone="navy" className="btn-sm" disabled={busyId === b.id} onClick={() => void setBoostStatus(b, 'paused')}>
                        Pause
                      </Button>
                    ) : null}
                    {b.status === 'paused' ? (
                      <Button tone="green" className="btn-sm" disabled={busyId === b.id} onClick={() => void setBoostStatus(b, 'active')}>
                        Resume
                      </Button>
                    ) : null}
                    {b.status !== 'completed' ? (
                      <Button tone="danger" className="btn-sm" disabled={busyId === b.id} onClick={() => void deleteBoost(b)}>
                        Delete
                      </Button>
                    ) : null}
                  </div>
                  <div className="muted small">{formatDate(b.created_at)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Boosts" sub="Fund boosts and review claims" />
      <Notice tone="warn">{MONEY_NOTICE}</Notice>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Pending boosts ({pending.length})</h2>
        {boostRows(pending, true)}
      </Card>
      <Card>
        <h2>Live boosts ({live.length})</h2>
        {boostRows(live, false)}
      </Card>
      <Card>
        <h2>Claims to review ({pendingClaims.length})</h2>
        {pendingClaims.length === 0 ? (
          <EmptyState title="No pending claims" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Boost</th>
                  <th>Claimer</th>
                  <th>Reward</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pendingClaims.map((c) => (
                  <tr key={c.id}>
                    <td>{boostById[c.boost_id]?.title ?? c.boost_id}</td>
                    <td className="mono small">{c.user_email ?? emails[c.user_id] ?? c.user_id}</td>
                    <td>{formatTaka(Number(c.reward))}</td>
                    <td className="small">{formatDate(c.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <Button tone="green" className="btn-sm" disabled={busyId === c.id} onClick={() => void reviewClaim(c, true)}>
                          Approve
                        </Button>
                        <Button tone="danger" className="btn-sm" disabled={busyId === c.id} onClick={() => void reviewClaim(c, false)}>
                          Reject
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
        <h2>Completed / cancelled ({done.length})</h2>
        {boostRows(done, false)}
      </Card>
    </div>
  )
}
