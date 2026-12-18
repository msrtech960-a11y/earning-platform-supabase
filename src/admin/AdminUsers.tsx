import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  isVerifiedProfile,
  Notice,
  PageHead,
  Spinner,
  StatCard,
  TextInput,
  VerifiedBadge,
  formatDate,
  formatDepositTaka,
  formatTaka,
  statusBadge,
} from '../components/ui'
import { fetchWallet } from '../lib/data'
import type { Profile, Wallet } from '../lib/types'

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

export function AdminUsers() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [wallets, setWallets] = useState<Record<string, Wallet | null>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [detail, setDetail] = useState<Profile | null>(null)

  const liveTick = useRealtimeTick()
  useEffect(() => {
    void load()
  }, [liveTick])

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
    if (err) setError(err.message)
    else setProfiles((data ?? []) as Profile[])
    setLoading(false)
  }

  const filtered = profiles.filter((p) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return p.email.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
  })

  async function setStatus(p: Profile, status: 'active' | 'suspended') {
    setBusyId(p.id)
    setNotice('')
    const { error: err } = await supabase.from('profiles').update({ status }).eq('id', p.id)
    if (err) {
      setError(err.message)
    } else {
      setNotice(`${p.email} ${status === 'suspended' ? 'suspended' : 'activated'}.`)
      await audit(user?.id, profile?.role ?? 'admin', status === 'suspended' ? 'user_suspend' : 'user_activate', 'profile', p.id, `${p.email} -> ${status}`)
      await load()
    }
    setBusyId(null)
  }

  async function setAdmin(p: Profile, makeAdmin: boolean) {
    setBusyId(p.id)
    setNotice('')
    if (makeAdmin) {
      const { error: err } = await supabase
        .from('user_roles')
        .insert({ user_id: p.id, role: 'admin' })
      if (err) {
        setError(err.message)
        setBusyId(null)
        return
      }
    } else {
      const { error: err } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', p.id)
        .eq('role', 'admin')
      if (err) {
        setError(err.message)
        setBusyId(null)
        return
      }
    }
    const { error: err2 } = await supabase
      .from('profiles')
      .update({ role: makeAdmin ? 'admin' : 'user' })
      .eq('id', p.id)
    if (err2) {
      setError(err2.message)
    } else {
      setNotice(`${p.email} is ${makeAdmin ? 'now an admin' : 'no longer an admin'}.`)
      await audit(user?.id, profile?.role ?? 'admin', makeAdmin ? 'user_make_admin' : 'user_remove_admin', 'profile', p.id, p.email)
      await load()
    }
    setBusyId(null)
  }

  async function toggleVerified(p: Profile) {
    const next = !(p.is_verified === true)
    setBusyId(p.id)
    setNotice('')
    setError('')
    const { error: err } = await supabase
      .from('profiles')
      .update({ is_verified: next })
      .eq('id', p.id)
    if (err) {
      // Most likely migration 0007 (is_verified column) has not run yet.
      setError(`Could not ${next ? 'verify' : 'unverify'} ${p.email}. Run migration 0007 first. (${err.message})`)
    } else {
      setNotice(`${p.email} ${next ? 'is now verified ' : 'is no longer verified'}.`)
      await audit(user?.id, profile?.role ?? 'admin', next ? 'user_verify' : 'user_unverify', 'profile', p.id, p.email)
      await load()
    }
    setBusyId(null)
  }

  async function viewBalance(p: Profile) {
    if (expandedId === p.id) {
      setExpandedId(null)
      return
    }
    setExpandedId(p.id)
    if (!(p.id in wallets)) {
      const w = await fetchWallet(p.id)
      setWallets((prev) => ({ ...prev, [p.id]: w }))
    }
  }

  if (loading) return <Spinner />
  if (detail) {
    return (
      <AdminUserDetail
        profile={detail}
        isSelf={detail.id === user?.id}
        onBack={() => { setDetail(null); void load() }}
        onToggleStatus={() => void setStatus(detail, detail.status === 'suspended' ? 'active' : 'suspended').then(() =>
          setDetail((d) => (d ? { ...d, status: d.status === 'suspended' ? 'active' : 'suspended' } : d)))}
      />
    )
  }

  return (
    <div className="page admin-users-compact">
      <PageHead title="Users" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <Card>
        <TextInput
          placeholder="Search by name or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </Card>
      <Card>
        {filtered.length === 0 ? (
          <EmptyState title="No users found" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Referral code</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const isSelf = p.id === user?.id
                  const isAdminRole = p.role === 'admin' || p.role === 'super_admin'
                  const wallet = wallets[p.id]
                  return (
                    <tr key={p.id}>
                      <td>
                        <span className="admin-user-cell" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setDetail(p)}>
                          <Avatar
                            name={p.name}
                            imageUrl={p.avatar_url ?? null}
                            size="sm"
                            verified={isVerifiedProfile(p)}
                          />
                          <span className="admin-user-name">
                            {p.name}
                            {isVerifiedProfile(p) ? <VerifiedBadge size={15} /> : null}
                          </span>
                        </span>
                      </td>
                      <td className="mono small">{p.email}</td>
                      <td>{p.role}</td>
                      <td>{statusBadge(p.status)}</td>
                      <td className="mono small">{p.referral_code}</td>
                      <td className="small">{formatDate(p.created_at)}</td>
                      <td>
                        <div className="row-actions">
                          {!isSelf ? (
                            <Button
                              tone="ghost"
                              className="btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void setStatus(p, p.status === 'suspended' ? 'active' : 'suspended')}
                            >
                              {p.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </Button>
                          ) : null}
                          {!isSelf ? (
                            <Button
                              tone="navy"
                              className="btn-sm"
                              disabled={busyId === p.id}
                              onClick={() => void setAdmin(p, !isAdminRole)}
                            >
                              {isAdminRole ? 'Remove admin' : 'Make admin'}
                            </Button>
                          ) : null}
                          <Button
                            tone="ghost"
                            className="btn-sm"
                            disabled={busyId === p.id}
                            onClick={() => void toggleVerified(p)}
                          >
                            {p.is_verified ? 'Unverify' : 'Verify'}
                          </Button>
                          <Button tone="gold" className="btn-sm" onClick={() => setDetail(p)}>
                            Detail
                          </Button>
                          <Button
                            tone="ghost"
                            className="btn-sm"
                            onClick={() => void viewBalance(p)}
                          >
                            {expandedId === p.id ? 'Hide balance' : 'View balance'}
                          </Button>
                        </div>
                        {expandedId === p.id ? (
                          <div className="kv mt">
                            {wallet ? (
                              <>
                                <div>Worker balance: <strong>{formatTaka(Number(wallet.balance))}</strong></div>
                                <div>Publisher balance: <strong>{formatTaka(Number(wallet.publisher_balance ?? 0))}</strong></div>
                                <div>Total earned: {formatTaka(Number(wallet.total_earned))}</div>
                                <div>Total withdrawn: {formatTaka(Number(wallet.total_withdrawn))}</div>
                              </>
                            ) : (
                              <div className="muted small">No wallet row for this user yet.</div>
                            )}
                          </div>
                        ) : null}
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

// ---------------------------------------------------------------------------
// Admin user detail / analyze page (William 2026-12-13): click a user in
// Admin → Users to see everything — deposits, withdrawals, created tasks /
// boosts / video campaigns, completed work + earning, balances, referral,
// transactions — plus admin-only balance adjustment (RPC 0018) and
// suspend (= ban) / activate.
// ---------------------------------------------------------------------------

interface DetailData {
  wallet: Wallet | null
  deposits: { id: string; amount: number; status: string; method_name: string; created_at: string }[]
  withdrawals: { id: string; amount: number; status: string; method: string; created_at: string }[]
  tasksCreated: { id: string; title: string; reward: number; status: string; created_at: string }[]
  boosts: { id: string; title: string; platform: string; total_cost: number; completed_views: number; total_views: number; status: string; created_at: string }[]
  campaigns: { id: string; title: string; platform: string; total_cost: number; status: string; created_at: string }[]
  taskSubs: { id: string; status: string; created_at: string; tasks: { title: string; reward: number } | null }[]
  vcSubs: { id: string; status: string; reward: number; created_at: string }[]
  referrals: { id: string; status: string; reward_paid: number; created_at: string }[]
  referredByEmail: string | null
  txns: { id: string; type: string; amount: number; status: string; created_at: string }[]
}

function AdminUserDetail({
  profile: p,
  isSelf,
  onBack,
  onToggleStatus,
}: {
  profile: Profile
  isSelf: boolean
  onBack: () => void
  onToggleStatus: () => void
}) {
  const [data, setData] = useState<DetailData | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [adjAmount, setAdjAmount] = useState('')
  const [adjReason, setAdjReason] = useState('')
  const [adjBusy, setAdjBusy] = useState(false)

  async function loadDetail() {
    const [wallet, dep, wd, tasks, boosts, camps, tSubs, vSubs, refs, txns, refBy] =
      await Promise.all([
        fetchWallet(p.id),
        supabase.from('deposits').select('id,amount,status,method_name,created_at').eq('user_id', p.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('withdrawals').select('id,amount,status,method,created_at').eq('user_id', p.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('tasks').select('id,title,reward,status,created_at').eq('created_by', p.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('boosts').select('id,title,platform,total_cost,completed_views,total_views,status,created_at').eq('user_id', p.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('video_campaigns').select('id,title,platform,total_cost,status,created_at').eq('publisher_id', p.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('task_submissions').select('id,status,created_at,tasks(title,reward)').eq('user_id', p.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('video_campaign_submissions').select('id,status,reward,created_at').eq('worker_id', p.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('referrals').select('id,status,reward_paid,created_at').eq('referrer_id', p.id).order('created_at', { ascending: false }).limit(50),
        supabase.from('wallet_transactions').select('id,type,amount,status,created_at').eq('user_id', p.id).order('created_at', { ascending: false }).limit(30),
        p.referred_by
          ? supabase.from('profiles').select('email').eq('id', p.referred_by).maybeSingle()
          : Promise.resolve({ data: null }),
      ])
    setData({
      wallet,
      deposits: (dep.data ?? []) as DetailData['deposits'],
      withdrawals: (wd.data ?? []) as DetailData['withdrawals'],
      tasksCreated: (tasks.data ?? []) as DetailData['tasksCreated'],
      boosts: (boosts.data ?? []) as DetailData['boosts'],
      campaigns: (camps.data ?? []) as DetailData['campaigns'],
      taskSubs: (tSubs.data ?? []) as unknown as DetailData['taskSubs'],
      vcSubs: (vSubs.data ?? []) as DetailData['vcSubs'],
      referrals: (refs.data ?? []) as DetailData['referrals'],
      referredByEmail: (refBy.data as { email?: string } | null)?.email ?? null,
      txns: (txns.data ?? []) as DetailData['txns'],
    })
  }

  useEffect(() => {
    void loadDetail()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id])

  async function adjust(balance: 'earning' | 'deposit', sign: 1 | -1) {
    const amt = Number(adjAmount)
    if (!amt || amt <= 0) {
      setError('Enter an amount first.')
      return
    }
    setAdjBusy(true)
    setError('')
    setNotice('')
    const { data: res, error: err } = await supabase.rpc('admin_adjust_balance', {
      p_user_id: p.id,
      p_balance: balance,
      p_delta: sign * amt,
      p_reason: adjReason.trim(),
    })
    setAdjBusy(false)
    if (err) {
      setError(`Balance edit failed — run migration 0018 first. (${err.message})`)
      return
    }
    const r = res as { ok: boolean; reason?: string; new_balance?: number }
    if (!r.ok) {
      setError(
        r.reason === 'insufficient_balance'
          ? 'Not enough balance to subtract that much.'
          : `Balance edit failed: ${r.reason ?? 'unknown'}`,
      )
      return
    }
    setNotice(
      `${balance === 'earning' ? 'Earning' : 'Deposit'} balance ${sign > 0 ? '+' : '−'}${formatTaka(amt)} → ${formatTaka(Number(r.new_balance ?? 0))}`,
    )
    setAdjAmount('')
    setAdjReason('')
    await loadDetail()
  }

  if (!data) return <Spinner />
  const sum = (rows: { amount: number }[]) => rows.reduce((a, r) => a + Number(r.amount), 0)
  const totalDeposit = sum(data.deposits.filter((d) => d.status === 'approved'))
  const totalWithdraw = sum(data.withdrawals.filter((w) => w.status === 'paid' || w.status === 'approved'))
  const approvedTaskSubs = data.taskSubs.filter((s) => s.status === 'approved')
  const approvedVcSubs = data.vcSubs.filter((s) => s.status === 'approved')
  const completedEarning =
    approvedTaskSubs.reduce((a, s) => a + Number(s.tasks?.reward ?? 0), 0) +
    approvedVcSubs.reduce((a, s) => a + Number(s.reward), 0)
  const createdCount = data.tasksCreated.length + data.boosts.length + data.campaigns.length
  const boostSpent =
    data.boosts.reduce((a, b) => a + Number(b.total_cost), 0) +
    data.campaigns.reduce((a, c) => a + Number(c.total_cost), 0)

  return (
    <div className="page">
      <button type="button" className="detail-back" onClick={onBack}>
        ← Back to users
      </button>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <span className="admin-user-cell">
          <Avatar name={p.name} imageUrl={p.avatar_url ?? null} size="md" verified={isVerifiedProfile(p)} />
          <span>
            <strong>
              {p.name} {isVerifiedProfile(p) ? <VerifiedBadge size={16} /> : null}
            </strong>
            <div className="mono small">{p.email}</div>
            <div className="small muted">
              {p.role} · {statusBadge(p.status)} · Joined {formatDate(p.created_at)}
              {p.last_login_at ? ` · Last login ${formatDate(p.last_login_at)}` : ''}
            </div>
            <div className="small muted">
              Referral code <span className="mono">{p.referral_code}</span>
              {data.referredByEmail ? ` · Referred by ${data.referredByEmail}` : ''}
              {` · ${data.referrals.length} referral(s)`}
            </div>
          </span>
        </span>
        {!isSelf ? (
          <div className="row-actions">
            <Button
              tone={p.status === 'suspended' ? 'gold' : 'ghost'}
              className="btn-sm"
              onClick={onToggleStatus}
            >
              {p.status === 'suspended' ? 'Activate (unban)' : 'Suspend (ban)'}
            </Button>
          </div>
        ) : null}
      </Card>

      <div className="stat-grid">
        <StatCard label="Earning balance" value={formatTaka(Number(data.wallet?.balance ?? 0))} />
        <StatCard label="Deposit balance" value={formatTaka(Number(data.wallet?.publisher_balance ?? 0))} />
        <StatCard label="Total earned" value={formatTaka(Number(data.wallet?.total_earned ?? 0))} />
        <StatCard label="Total deposit" value={formatDepositTaka(totalDeposit)} sub={`${data.deposits.length} deposit(s)`} />
        <StatCard label="Total withdrawn" value={formatTaka(totalWithdraw)} sub={`${data.withdrawals.length} withdrawal(s)`} />
        <StatCard label="Completed earning" value={formatTaka(completedEarning)} sub={`${approvedTaskSubs.length + approvedVcSubs.length} approved`} />
        <StatCard label="Created / boosted" value={String(createdCount)} sub={`${formatTaka(boostSpent)} boost spend`} />
        <StatCard label="Tasks completed" value={String(approvedTaskSubs.length)} sub={`${data.taskSubs.length} submission(s)`} />
        <StatCard label="Video tasks done" value={String(approvedVcSubs.length)} sub={`${data.vcSubs.length} submission(s)`} />
      </div>

      <Card>
        <PageHead title="Edit balance (admin only)" />
        <TextInput
          placeholder="Amount (Tk)"
          inputMode="decimal"
          value={adjAmount}
          onChange={(e) => setAdjAmount(e.target.value)}
        />
        <TextInput
          placeholder="Reason (optional)"
          value={adjReason}
          onChange={(e) => setAdjReason(e.target.value)}
        />
        <div className="row-actions">
          <Button className="btn-sm" disabled={adjBusy} onClick={() => void adjust('earning', 1)}>
            + Earning
          </Button>
          <Button tone="ghost" className="btn-sm" disabled={adjBusy} onClick={() => void adjust('earning', -1)}>
            − Earning
          </Button>
          <Button className="btn-sm" disabled={adjBusy} onClick={() => void adjust('deposit', 1)}>
            + Deposit
          </Button>
          <Button tone="ghost" className="btn-sm" disabled={adjBusy} onClick={() => void adjust('deposit', -1)}>
            − Deposit
          </Button>
        </div>
      </Card>

      <Card>
        <PageHead title="Created tasks, boosts & video campaigns" />
        {createdCount === 0 ? (
          <EmptyState title="Nothing created yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Title</th><th>Type</th><th>Cost / reward</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {data.tasksCreated.map((t) => (
                  <tr key={t.id}><td>{t.title}</td><td>Task</td><td>{formatTaka(Number(t.reward))}</td><td>{statusBadge(t.status)}</td><td className="small">{formatDate(t.created_at)}</td></tr>
                ))}
                {data.boosts.map((b) => (
                  <tr key={b.id}><td>{b.title}</td><td>Boost · {b.platform} · {b.completed_views}/{b.total_views}</td><td>{formatTaka(Number(b.total_cost))}</td><td>{statusBadge(b.status)}</td><td className="small">{formatDate(b.created_at)}</td></tr>
                ))}
                {data.campaigns.map((c) => (
                  <tr key={c.id}><td>{c.title}</td><td>Video · {c.platform}</td><td>{formatTaka(Number(c.total_cost))}</td><td>{statusBadge(c.status)}</td><td className="small">{formatDate(c.created_at)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <PageHead title="Completed work" />
        {data.taskSubs.length + data.vcSubs.length === 0 ? (
          <EmptyState title="No submissions yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Work</th><th>Reward</th><th>Status</th><th>Date</th></tr>
              </thead>
              <tbody>
                {data.taskSubs.map((s) => (
                  <tr key={s.id}><td>{s.tasks?.title ?? 'Task'}</td><td>{formatTaka(Number(s.tasks?.reward ?? 0))}</td><td>{statusBadge(s.status)}</td><td className="small">{formatDate(s.created_at)}</td></tr>
                ))}
                {data.vcSubs.map((s) => (
                  <tr key={s.id}><td>Video task</td><td>{formatTaka(Number(s.reward))}</td><td>{statusBadge(s.status)}</td><td className="small">{formatDate(s.created_at)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <PageHead title="Deposits & withdrawals" />
        {data.deposits.length + data.withdrawals.length === 0 ? (
          <EmptyState title="No deposits or withdrawals yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Kind</th><th>Method</th><th>Amount</th><th>Status</th><th>Date</th></tr>
              </thead>
              <tbody>
                {data.deposits.map((d) => (
                  <tr key={d.id}><td>Deposit</td><td>{d.method_name}</td><td>{formatDepositTaka(Number(d.amount))}</td><td>{statusBadge(d.status)}</td><td className="small">{formatDate(d.created_at)}</td></tr>
                ))}
                {data.withdrawals.map((w) => (
                  <tr key={w.id}><td>Withdraw</td><td>{w.method}</td><td>{formatTaka(Number(w.amount))}</td><td>{statusBadge(w.status)}</td><td className="small">{formatDate(w.created_at)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <PageHead title="Transactions" />
        {data.txns.length === 0 ? (
          <EmptyState title="No transactions yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Type</th><th>Amount</th><th>Status</th><th>Date</th></tr>
              </thead>
              <tbody>
                {data.txns.map((t) => (
                  <tr key={t.id}>
                    <td>{t.type}</td>
                    <td className={Number(t.amount) >= 0 ? 'amount-pos' : 'amount-neg'}>
                      {Number(t.amount) >= 0 ? '+' : '−'}{formatTaka(Math.abs(Number(t.amount)))}
                    </td>
                    <td>{statusBadge(t.status)}</td>
                    <td className="small">{formatDate(t.created_at)}</td>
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
