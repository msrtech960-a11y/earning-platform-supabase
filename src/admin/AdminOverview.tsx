import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  Card,
  EmptyState,
  PageHead,
  Spinner,
  StatCard,
  formatDate,
  formatTaka,
  statusBadge,
} from '../components/ui'
import type { Deposit, Profile, Withdrawal } from '../lib/types'

interface OverviewStats {
  totalUsers: number
  activeUsers: number
  publishedTasks: number
  pendingSubmissions: number
  approvedSubmissions: number
  rejectedSubmissions: number
  totalEarnings: number
  platformRevenue: number
  pendingWithdrawals: number
  completedWithdrawals: number
}

async function countRows(table: string, column?: string, value?: string): Promise<number> {
  const base = supabase.from(table).select('*', { count: 'exact', head: true })
  const { count } = column && value !== undefined ? await base.eq(column, value) : await base
  return count ?? 0
}

export function AdminOverview() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [stats, setStats] = useState<OverviewStats | null>(null)
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [
        totalUsers,
        activeUsers,
        publishedTasks,
        pendingSubmissions,
        approvedSubmissions,
        rejectedSubmissions,
        pendingWithdrawals,
        completedWithdrawals,
      ] = await Promise.all([
        countRows('profiles'),
        countRows('profiles', 'status', 'active'),
        countRows('tasks', 'status', 'active'),
        countRows('task_submissions', 'status', 'pending'),
        countRows('task_submissions', 'status', 'approved'),
        countRows('task_submissions', 'status', 'rejected'),
        countRows('withdrawals', 'status', 'pending'),
        countRows('withdrawals', 'status', 'paid'),
      ])

      // Sums: no server-side SUM via the JS client — fetch the column and sum in JS.
      // Limited to the first 100 rows; figures are labelled as such below.
      const { data: walletRows } = await supabase
        .from('wallets')
        .select('total_earned')
        .limit(100)
      const totalEarnings = (walletRows ?? []).reduce(
        (s, r) => s + Number((r as { total_earned: number }).total_earned ?? 0),
        0,
      )
      const { data: feeRows } = await supabase
        .from('wallet_transactions')
        .select('amount')
        .in('type', ['video_post_fee', 'boost_fund'])
        .limit(100)
      const feeSum = (feeRows ?? []).reduce(
        (s, r) => s + Number((r as { amount: number }).amount ?? 0),
        0,
      )

      const { data: depData } = await supabase
        .from('deposits')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10)
      const { data: wdData } = await supabase
        .from('withdrawals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(10)
      const depList = (depData ?? []) as Deposit[]
      const wdList = (wdData ?? []) as Withdrawal[]
      setDeposits(depList)
      setWithdrawals(wdList)

      const ids = [...new Set(wdList.map((w) => w.user_id))]
      if (ids.length > 0) {
        const { data: profData } = await supabase
          .from('profiles')
          .select('id, email')
          .in('id', ids)
        const map: Record<string, string> = {}
        for (const p of (profData ?? []) as Profile[]) map[p.id] = p.email
        setEmails(map)
      }

      setStats({
        totalUsers,
        activeUsers,
        publishedTasks,
        pendingSubmissions,
        approvedSubmissions,
        rejectedSubmissions,
        totalEarnings,
        platformRevenue: -feeSum,
        pendingWithdrawals,
        completedWithdrawals,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load overview.')
    } finally {
      setLoading(false)
    }
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Overview" sub="Platform at a glance" />
      {error ? <p className="notice notice-error">{error}</p> : null}
      {stats ? (
        <div className="admin-grid">
          <StatCard label="Total users" value={String(stats.totalUsers)} />
          <StatCard label="Active users" value={String(stats.activeUsers)} />
          <StatCard label="Published tasks" value={String(stats.publishedTasks)} />
          <StatCard label="Pending submissions" value={String(stats.pendingSubmissions)} />
          <StatCard label="Approved submissions" value={String(stats.approvedSubmissions)} />
          <StatCard label="Rejected submissions" value={String(stats.rejectedSubmissions)} />
          <StatCard
            label="Total earnings (first 100 wallets)"
            value={formatTaka(stats.totalEarnings)}
          />
          <StatCard
            label="Platform revenue — fees (first 100 rows)"
            value={formatTaka(stats.platformRevenue)}
          />
          <StatCard label="Pending withdrawals" value={String(stats.pendingWithdrawals)} />
          <StatCard label="Completed withdrawals" value={String(stats.completedWithdrawals)} />
        </div>
      ) : null}

      <div className="admin-grid mt">
        <Card>
          <h2>Recent deposits</h2>
          {deposits.length === 0 ? (
            <EmptyState title="No deposits yet" />
          ) : (
            deposits.map((d) => (
              <div className="list-row" key={d.id}>
                <div className="list-row-main">
                  <div className="list-row-title">{d.user_email ?? d.user_id}</div>
                  <div className="list-row-sub">
                    {d.trx_id} · {d.method_name} · {formatDate(d.created_at)}
                  </div>
                </div>
                <div className="list-row-amount">{formatTaka(Number(d.amount))}</div>
                {statusBadge(d.status)}
              </div>
            ))
          )}
        </Card>
        <Card>
          <h2>Recent withdrawals</h2>
          {withdrawals.length === 0 ? (
            <EmptyState title="No withdrawals yet" />
          ) : (
            withdrawals.map((w) => (
              <div className="list-row" key={w.id}>
                <div className="list-row-main">
                  <div className="list-row-title">{emails[w.user_id] ?? w.user_id}</div>
                  <div className="list-row-sub">
                    {w.method} · {formatDate(w.created_at)}
                  </div>
                </div>
                <div className="list-row-amount">{formatTaka(Number(w.amount))}</div>
                {statusBadge(w.status)}
              </div>
            ))
          )}
        </Card>
      </div>
    </div>
  )
}
