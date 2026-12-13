import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ClipboardList,
  CreditCard, Image as ImageIcon, LifeBuoy, Settings, Users, Video, Wallet,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Card, EmptyState, PageHead, Spinner, formatDate, formatTaka, statusBadge } from '../components/ui'
import type { Deposit, Profile, Withdrawal } from '../lib/types'

async function countRows(table: string, column?: string, value?: string): Promise<number> {
  const base = supabase.from(table).select('*', { count: 'exact', head: true })
  const { count } = column && value !== undefined ? await base.eq(column, value) : await base
  return count ?? 0
}

function CountUp({ value, money }: { value: number; money?: boolean }) {
  const [shown, setShown] = useState(0)
  const raf = useRef(0)
  useEffect(() => {
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 900)
      setShown(value * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [value])
  return <>{money ? formatTaka(shown) : Math.round(shown).toLocaleString()}</>
}

interface DayPoint { label: string; deposits: number; withdrawals: number; users: number }

export function AdminOverview() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [kpis, setKpis] = useState<{ label: string; value: number; money?: boolean; icon: React.ReactNode; tone: string; chip?: string }[]>([])
  const [series, setSeries] = useState<DayPoint[]>([])
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [queues, setQueues] = useState<{ label: string; count: number; to: string }[]>([])

  useEffect(() => { void load() }, [])

  async function load() {
    setLoading(true); setError('')
    try {
      const since = new Date(Date.now() - 13 * 864e5).toISOString()
      const [totalUsers, activeUsers, publishedTasks, pendingSub, pendingWd, pendingDep, pendingTickets, dep14, wd14, prof14, depData, wdData, walletRows] = await Promise.all([
        countRows('profiles'), countRows('profiles', 'status', 'active'),
        countRows('tasks', 'status', 'active'), countRows('task_submissions', 'status', 'pending'),
        countRows('withdrawals', 'status', 'pending'), countRows('deposits', 'status', 'pending'),
        countRows('support_tickets', 'status', 'open'),
        supabase.from('deposits').select('amount,created_at,status').gte('created_at', since).limit(1000),
        supabase.from('withdrawals').select('amount,created_at').gte('created_at', since).limit(1000),
        supabase.from('profiles').select('created_at').gte('created_at', since).limit(1000),
        supabase.from('deposits').select('*').order('created_at', { ascending: false }).limit(6),
        supabase.from('withdrawals').select('*').order('created_at', { ascending: false }).limit(6),
        supabase.from('wallets').select('total_earned').limit(1000),
      ])
      const depRows = (dep14.data ?? []) as { amount: number; created_at: string; status: string }[]
      const wdRows = (wd14.data ?? []) as { amount: number; created_at: string }[]
      const profRows = (prof14.data ?? []) as { created_at: string }[]
      const days: DayPoint[] = []
      for (let i = 13; i >= 0; i--) {
        const d = new Date(Date.now() - i * 864e5)
        const key = d.toISOString().slice(0, 10)
        days.push({
          label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
          deposits: depRows.filter((r) => r.created_at.slice(0, 10) === key && r.status === 'approved').reduce((s, r) => s + Number(r.amount ?? 0), 0),
          withdrawals: wdRows.filter((r) => r.created_at.slice(0, 10) === key).reduce((s, r) => s + Number(r.amount ?? 0), 0),
          users: profRows.filter((r) => r.created_at.slice(0, 10) === key).length,
        })
      }
      setSeries(days)
      const depTotal14 = days.reduce((s, d) => s + d.deposits, 0)
      const wdTotal14 = days.reduce((s, d) => s + d.withdrawals, 0)
      const newUsers14 = days.reduce((s, d) => s + d.users, 0)
      const totalEarnings = ((walletRows.data ?? []) as { total_earned: number }[]).reduce((s, r) => s + Number(r.total_earned ?? 0), 0)
      setKpis([
        { label: 'Total users', value: totalUsers, icon: <Users size={20} />, tone: 'navy', chip: `+${newUsers14} / 14d` },
        { label: 'Active users', value: activeUsers, icon: <CheckCircle2 size={20} />, tone: 'green' },
        { label: 'Deposits · 14 days', value: depTotal14, money: true, icon: <ArrowDownToLine size={20} />, tone: 'gold' },
        { label: 'Withdrawals · 14 days', value: wdTotal14, money: true, icon: <ArrowUpFromLine size={20} />, tone: 'violet' },
        { label: 'Total earned', value: totalEarnings, money: true, icon: <Wallet size={20} />, tone: 'teal' },
        { label: 'Published tasks', value: publishedTasks, icon: <ClipboardList size={20} />, tone: 'navy' },
      ])
      setQueues([
        { label: 'Pending withdrawals', count: pendingWd, to: '/admin/withdrawals' },
        { label: 'Pending deposits', count: pendingDep, to: '/admin/deposits' },
        { label: 'Pending submissions', count: pendingSub, to: '/admin/tasks' },
        { label: 'Open tickets', count: pendingTickets, to: '/admin/tickets' },
      ])
      const depList = (depData.data ?? []) as Deposit[]
      const wdList = (wdData.data ?? []) as Withdrawal[]
      setDeposits(depList); setWithdrawals(wdList)
      const ids = [...new Set(wdList.map((w) => w.user_id))]
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id,email').in('id', ids)
        const map: Record<string, string> = {}
        for (const p of (data ?? []) as Profile[]) map[p.id] = p.email
        setEmails(map)
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load overview.') }
    finally { setLoading(false) }
  }

  const maxVal = useMemo(() => Math.max(1, ...series.flatMap((d) => [d.deposits, d.withdrawals])), [series])
  if (loading) return <Spinner />

  return (
    <div className="page ov">
      <PageHead title="Overview" />
      {error ? <p className="notice notice-error">{error}</p> : null}

      <div className="ov-kpis">
        {kpis.map((k, i) => (
          <div className={`ov-kpi tone-${k.tone}`} key={k.label} style={{ animationDelay: `${i * 70}ms` }}>
            <div className="ov-kpi-top"><span className="ov-kpi-icon">{k.icon}</span>{k.chip ? <span className="ov-chip">{k.chip}</span> : null}</div>
            <div className="ov-kpi-value"><CountUp value={k.value} money={k.money} /></div>
            <div className="ov-kpi-label">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="ov-grid">
        <Card>
          <div className="ov-card-head"><h2>Money flow · 14 days</h2>
            <span className="ov-legend"><i className="dot dep" /> Deposits <i className="dot wd" /> Withdrawals</span></div>
          <div className="ov-chart" role="img" aria-label="Deposits and withdrawals per day, last 14 days">
            {series.map((d, i) => (
              <div className="ov-bar-col" key={d.label} title={`${d.label} · Deposits ${formatTaka(d.deposits)} · Withdrawals ${formatTaka(d.withdrawals)} · New users ${d.users}`}>
                <div className="ov-bars">
                  <span className="ov-bar dep" style={{ height: `${Math.max(2, (d.deposits / maxVal) * 100)}%`, animationDelay: `${i * 40}ms` }} />
                  <span className="ov-bar wd" style={{ height: `${Math.max(2, (d.withdrawals / maxVal) * 100)}%`, animationDelay: `${i * 40 + 60}ms` }} />
                </div>
                <span className="ov-bar-label">{i % 2 === 0 ? d.label : ''}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="ov-card-head"><h2>Pending queues</h2></div>
          {queues.map((q) => (
            <Link className="ov-queue" to={q.to} key={q.label}>
              <span>{q.label}</span>
              <span className={`ov-queue-count${q.count > 0 ? ' hot' : ''}`}>{q.count}</span>
            </Link>
          ))}
          <div className="ov-card-head mt"><h2>Quick actions</h2></div>
          <div className="ov-actions">
            <Link to="/admin/payment-gateway"><CreditCard size={17} /> Payment Gateway</Link>
            <Link to="/admin/videos"><Video size={17} /> Videos</Link>
            <Link to="/admin/banners"><ImageIcon size={17} /> Banners</Link>
            <Link to="/admin/tickets"><LifeBuoy size={17} /> Tickets</Link>
            <Link to="/admin/settings"><Settings size={17} /> Settings</Link>
            <Link to="/admin/users"><Users size={17} /> Users</Link>
          </div>
        </Card>
      </div>

      <div className="ov-grid">
        <Card>
          <div className="ov-card-head"><h2>Recent deposits</h2><Link className="ov-more" to="/admin/deposits">View all</Link></div>
          {deposits.length === 0 ? <EmptyState title="No deposits yet" /> : deposits.map((d) => (
            <div className="list-row" key={d.id}>
              <div className="list-row-main"><div className="list-row-title">{d.user_email ?? d.user_id}</div>
                <div className="list-row-sub">{d.trx_id} · {d.method_name} · {formatDate(d.created_at)}</div></div>
              <div className="list-row-amount">{formatTaka(Number(d.amount))}</div>{statusBadge(d.status)}
            </div>))}
        </Card>
        <Card>
          <div className="ov-card-head"><h2>Recent withdrawals</h2><Link className="ov-more" to="/admin/withdrawals">View all</Link></div>
          {withdrawals.length === 0 ? <EmptyState title="No withdrawals yet" /> : withdrawals.map((w) => (
            <div className="list-row" key={w.id}>
              <div className="list-row-main"><div className="list-row-title">{emails[w.user_id] ?? w.user_id}</div>
                <div className="list-row-sub">{w.method} · {formatDate(w.created_at)}</div></div>
              <div className="list-row-amount">{formatTaka(Number(w.amount))}</div>{statusBadge(w.status)}
            </div>))}
        </Card>
      </div>
    </div>
  )
}
