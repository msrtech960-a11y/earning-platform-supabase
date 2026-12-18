import { useRealtimeTick } from '../lib/liveSync'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ClipboardList, Users, Wallet,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Card, EmptyState, PageHead, Spinner, formatDate, formatDepositTaka, formatTaka, statusBadge } from '../components/ui'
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

function niceMax(v: number): number {
  if (v <= 0) return 100
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p
  return 10 * p
}
const compactTk = (v: number) => v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : `${Math.round(v)}`

function MoneyChart({ series }: { series: DayPoint[] }) {
  const [sel, setSel] = useState(series.length - 1)
  const W = 720, H = 264, L = 46, R = 10, T = 18, B = 34
  const plotW = W - L - R, plotH = H - T - B
  const max = niceMax(Math.max(0, ...series.flatMap((d) => [d.deposits, d.withdrawals])))
  const slot = plotW / Math.max(1, series.length)
  const bw = Math.min(16, slot * 0.3)
  const y = (v: number) => T + plotH - (v / max) * plotH
  const d = series[sel] ?? series[series.length - 1]
  const totDep = series.reduce((s, x) => s + x.deposits, 0)
  const totWd = series.reduce((s, x) => s + x.withdrawals, 0)
  return (
    <div className="mf">
      <div className="mf-totals">
        <span className="mf-total dep"><i />Deposits<b>{formatDepositTaka(totDep)}</b></span>
        <span className="mf-total wd"><i />Withdrawals<b>{formatTaka(totWd)}</b></span>
        <span className={`mf-total net${totDep - totWd < 0 ? ' neg' : ''}`}>Net<b>{totDep - totWd < 0 ? '−' : '+'}{formatTaka(Math.abs(totDep - totWd))}</b></span>
      </div>
      <svg className="mf-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Deposits and withdrawals per day, last 14 days">
        <defs>
          <linearGradient id="mfDep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4ade80" /><stop offset="1" stopColor="#16a34a" /></linearGradient>
          <linearGradient id="mfWd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c4b5fd" /><stop offset="1" stopColor="#7c3aed" /></linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className={f === 0 ? 'mf-axis' : 'mf-grid'} />
            <text x={L - 8} y={y(max * f) + 4} textAnchor="end" className="mf-ylabel">{compactTk(max * f)}</text>
          </g>
        ))}
        <text x={L - 8} y={10} textAnchor="end" className="mf-unit">Tk</text>
        {series.map((p, i) => {
          const cx = L + slot * i + slot / 2
          const dh = Math.max(p.deposits > 0 ? 3 : 0, (p.deposits / max) * plotH)
          const wh = Math.max(p.withdrawals > 0 ? 3 : 0, (p.withdrawals / max) * plotH)
          return (
            <g key={p.label + i} className="mf-col" onMouseEnter={() => setSel(i)} onClick={() => setSel(i)}>
              <rect x={L + slot * i + 2} y={T - 6} width={slot - 4} height={plotH + 6} rx={10} className={i === sel ? 'mf-hl' : 'mf-hit'} />
              <rect x={cx - bw - 2} y={T + plotH - dh} width={bw} height={dh} rx={Math.min(6, bw / 2)} fill="url(#mfDep)" className="mf-bar" style={{ animationDelay: `${i * 35}ms` }} />
              <rect x={cx + 2} y={T + plotH - wh} width={bw} height={wh} rx={Math.min(6, bw / 2)} fill="url(#mfWd)" className="mf-bar" style={{ animationDelay: `${i * 35 + 50}ms` }} />
              {i % 2 === 0 || i === series.length - 1 ? <text x={cx} y={H - 12} textAnchor="middle" className={i === sel ? 'mf-xlabel on' : 'mf-xlabel'}>{p.label}</text> : null}
              <title>{`${p.label} · Deposits ${formatDepositTaka(p.deposits)} · Withdrawals ${formatTaka(p.withdrawals)}`}</title>
            </g>
          )
        })}
      </svg>
      {d ? (
        <div className="mf-detail" aria-live="polite">
          <b>{d.label}</b>
          <span className="dep"><i />{formatDepositTaka(d.deposits)}</span>
          <span className="wd"><i />{formatTaka(d.withdrawals)}</span>
          <span className="mf-users">{d.users} new user{d.users === 1 ? '' : 's'}</span>
        </div>
      ) : null}
    </div>
  )
}

export function AdminOverview() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [kpis, setKpis] = useState<{ label: string; value: number; money?: boolean; icon: React.ReactNode; tone: string; chip?: string }[]>([])
  const [series, setSeries] = useState<DayPoint[]>([])
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [queues, setQueues] = useState<{ label: string; count: number; to: string }[]>([])

  const liveTick = useRealtimeTick()
  useEffect(() => { void load() }, [liveTick])

  async function load() {
    setError('')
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
      const ids = [...new Set([...depList.map((d) => d.user_id), ...wdList.map((w) => w.user_id)])]
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id,email,name,display_name').in('id', ids)
        const map: Record<string, string> = {}
        for (const p of (data ?? []) as Profile[]) map[p.id] = p.display_name || p.name || p.email
        setNames(map)
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load overview.') }
    finally { setLoading(false) }
  }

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
          <div className="ov-card-head"><h2>Money flow · 14 days</h2></div>
          <MoneyChart series={series} />
        </Card>

        <Card>
          <div className="ov-card-head"><h2>Pending queues</h2></div>
          {queues.map((q) => (
            <Link className="ov-queue" to={q.to} key={q.label}>
              <span>{q.label}</span>
              <span className={`ov-queue-count${q.count > 0 ? ' hot' : ''}`}>{q.count}</span>
            </Link>
          ))}
        </Card>
      </div>

      <div className="ov-grid">
        <Card>
          <div className="ov-card-head"><h2>Recent deposits</h2><Link className="ov-more" to="/admin/deposits">View all</Link></div>
          {deposits.length === 0 ? <EmptyState title="No deposits yet" /> : deposits.map((d) => (
            <div className="list-row" key={d.id}>
              <div className="list-row-main"><div className="list-row-title">{names[d.user_id] ?? d.user_email ?? 'User'}</div>
                <div className="list-row-sub">{d.method_name} · {formatDate(d.created_at)}</div></div>
              <div className="list-row-amount">{formatDepositTaka(Number(d.amount))}</div>{statusBadge(d.status)}
            </div>))}
        </Card>
        <Card>
          <div className="ov-card-head"><h2>Recent withdrawals</h2><Link className="ov-more" to="/admin/withdrawals">View all</Link></div>
          {withdrawals.length === 0 ? <EmptyState title="No withdrawals yet" /> : withdrawals.map((w) => (
            <div className="list-row" key={w.id}>
              <div className="list-row-main"><div className="list-row-title">{names[w.user_id] ?? 'User'}</div>
                <div className="list-row-sub">{w.method} · {formatDate(w.created_at)}</div></div>
              <div className="list-row-amount">{formatTaka(Number(w.amount))}</div>{statusBadge(w.status)}
            </div>))}
        </Card>
      </div>
    </div>
  )
}
