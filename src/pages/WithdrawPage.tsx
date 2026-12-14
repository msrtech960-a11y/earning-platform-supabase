// ---------------------------------------------------------------------------
// WithdrawPage — request a withdrawal to bKash / Nagad / Rocket / Upay /
// Bank. Balance minus pending withdrawals is what can be requested.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, ChevronRight, Wallet as WalletIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchSettings, fetchWallet, fetchWithdrawalMethods, settingNum } from '../lib/data'
import { BINANCE_ICON_URL, isBinance } from '../lib/paymentGuide'
import type { Wallet, Withdrawal, WithdrawalMethod } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  formatTaka,
  Icon3D,
  Notice,
  PageHead,
  Spinner,
  statusBadge,
  TextInput,
} from '../components/ui'

const METHODS = ['bKash', 'Nagad', 'Rocket', 'Upay', 'Bank']

export function WithdrawPage() {
  const { user } = useAuth()
  // Mobile/app: no BDT/USD toggle — bKash, Nagad and Binance appear in
  // one list (William 2026-12-14). Desktop web keeps the toggle and
  // its filtered lists exactly as before. Payment logic untouched:
  // Binance still submits as USD via isBinance(method) below.
  const [isDesktop, setIsDesktop] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 1024px)').matches &&
      !document.body.classList.contains('is-native'),
  )
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const update = () => setIsDesktop(mq.matches && !document.body.classList.contains('is-native'))
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([])
  const [wdMethods, setWdMethods] = useState<WithdrawalMethod[]>([])
  const [minWithdrawal, setMinWithdrawal] = useState(100)
  const [binanceRate, setBinanceRate] = useState(125)
  const [currency, setCurrency] = useState<'BDT' | 'USD'>('BDT')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('bKash')
  const [detailOpen, setDetailOpen] = useState(false)
  const [accountDetails, setAccountDetails] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const settings = await fetchSettings()
      const [w, wdRes, methods] = await Promise.all([
        fetchWallet(user.id),
        supabase
          .from('withdrawals')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        fetchWithdrawalMethods(),
      ])
      if (cancelled) return
      setMinWithdrawal(settingNum(settings, 'min_withdrawal', 100))
      setBinanceRate(settingNum(settings, 'binance_withdraw_rate', 125))
      setWallet(w)
      setWithdrawals((wdRes.data ?? []) as Withdrawal[])
      setWdMethods(methods)
      // Keep the current choice if it is still offered; otherwise take the
      // first gateway method. (If no gateway methods exist, the old
      // built-in list below is used instead.)
      if (methods.length > 0) {
        setMethod((prev) => (methods.some((m) => m.name === prev) ? prev : methods[0].name))
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id])

  if (loading) return <Spinner />

  const balance = Number(wallet?.balance ?? 0)
  const pendingTotal = withdrawals
    .filter((w) => w.status === 'pending')
    .reduce((sum, w) => sum + Number(w.amount), 0)
  const available = Math.max(0, balance - pendingTotal)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    const entered = Number(amount)
    const usdMode = currency === 'USD' || isBinance(method)
    const usdAmount = usdMode ? Math.round(entered * 100) / 100 : null
    const amt = usdMode ? Math.round(entered * binanceRate * 100) / 100 : entered
    if (!Number.isFinite(entered) || entered <= 0 || (usdMode && binanceRate <= 0)) {
      setError('Enter an amount greater than 0.')
      return
    }
    if (amt < minWithdrawal) {
      setError(`Minimum withdrawal is ${formatTaka(minWithdrawal)}.`)
      return
    }
    if (amt > available) {
      setError(`You can withdraw at most ${formatTaka(available)} (balance minus pending withdrawals).`)
      return
    }
    if (!accountDetails.trim()) {
      setError('Enter the number or account that should receive the money.')
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const id = `wd-${Math.random().toString(16).slice(2, 10)}${Date.now().toString(16)}`
    const baseRow = {
      id,
      user_id: user.id,
      amount: amt,
      method,
      account_details: accountDetails.trim(),
      status: 'pending',
    }
    let { data, error: err } = await supabase
      .from('withdrawals')
      .insert(
        usdMode
          ? { ...baseRow, currency: 'USD', usd_amount: usdAmount, rate: binanceRate }
          : { ...baseRow, currency: 'BDT' },
      )
      .select()
      .single()
    if (err && /currency|usd_amount|rate|column/i.test(err.message)) {
      // Migration 0031 not run yet: keep USD visible to admin in details.
      ;({ data, error: err } = await supabase
        .from('withdrawals')
        .insert({
          ...baseRow,
          account_details: usdMode
            ? `${accountDetails.trim()} (${usdAmount?.toFixed(2)} USD)`
            : baseRow.account_details,
        })
        .select()
        .single())
    }
    setBusy(false)
    if (err || !data) {
      setError(err?.message ?? 'Could not submit the withdrawal.')
      return
    }
    setWithdrawals((prev) => [data as Withdrawal, ...prev])
    setAmount('')
    setAccountDetails('')
    setMsg(usdMode ? `Withdrawal requested — ${usdAmount?.toFixed(2)} USD (USDT) আপনার Binance UID-তে পাঠানো হবে।` : 'Withdrawal requested. The admin will send the money and mark it paid.')
  }

  // Dedicated detail screen: only this method, nothing else (William).
  if (detailOpen) {
    const current = wdMethods.find((m) => m.name === method)
    return (
      <div className="page method-detail">
        <button type="button" className="detail-back" onClick={() => setDetailOpen(false)}>
          <ArrowLeft size={18} /> All withdrawal methods
        </button>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {msg ? <Notice tone="ok">{msg}</Notice> : null}
        <div className="balance-card">
          <div className="balance-label">Available to withdraw</div>
          <div className="balance-value">{formatTaka(available)}</div>
          <div className="balance-sub">
            Balance {formatTaka(balance)} · Pending withdrawals {formatTaka(pendingTotal)} · Minimum{' '}
            {formatTaka(minWithdrawal)}
          </div>
        </div>
        <Card className="method-detail-card">
          <div className="method-head">
            {current?.image_url || isBinance(method) ? (
              <img src={current?.image_url ?? BINANCE_ICON_URL} alt={`${method} icon`} className="method-icon-img method-icon-img-lg" />
            ) : (
              <Icon3D icon={WalletIcon} tone="gold" size="lg" />
            )}
            <h3>Withdraw to {method}</h3>
          </div>
          {/binance/i.test(method) ? (
            <ol className="guide-steps">
              <li><span>1</span><p>Enter the amount in <b>USD ($)</b>. Rate: <b>{binanceRate} Tk = 1 USD</b> — Tk will be deducted from your Earning balance.</p></li>
              <li><span>2</span><p>Enter your own <b>Binance UID</b> carefully — USDT will be sent to this UID.</p></li>
              <li><span>3</span><p>Tap <b>Request withdrawal</b>. The admin will send the USDT and mark it paid.</p></li>
            </ol>
          ) : (
            <ol className="guide-steps">
              <li><span>1</span><p>Enter the amount you want to withdraw (minimum <b>{formatTaka(minWithdrawal)}</b>).</p></li>
              <li><span>2</span><p>Enter your own <b>{method}</b> number carefully — the money will be sent to this number.</p></li>
              <li><span>3</span><p>Tap <b>Request withdrawal</b>. The admin will send the money and mark it paid.</p></li>
            </ol>
          )}
        </Card>
      <Card className="method-detail-card">
        <form onSubmit={onSubmit}>
          <Field
            label={isBinance(method) ? 'Amount (USD $)' : 'Amount (Tk)'}
            hint={
              isBinance(method)
                ? `Rate ${binanceRate} Tk = 1 USD. Available ${formatTaka(available)} ≈ $${binanceRate > 0 ? (available / binanceRate).toFixed(2) : '0'} USD.`
                : `Minimum ${formatTaka(minWithdrawal)}. At most ${formatTaka(available)} right now.`
            }
          >
            <TextInput
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={isBinance(method) ? 'e.g. 5' : String(minWithdrawal)}
            />
          </Field>
          {isBinance(method) && Number(amount) > 0 && binanceRate > 0 ? (
            <Notice tone="info">
              ${Number(amount).toFixed(2)} USD পাবেন · Balance থেকে {formatTaka(Math.round(Number(amount) * binanceRate * 100) / 100)} কাটবে
            </Notice>
          ) : null}
          <Field
            label={/binance/i.test(method) ? 'Your Binance UID' : 'Account details'}
            hint={/binance/i.test(method) ? 'USDT এই UID-তে যাবে — দুবার check করুন, payment ফেরত আনা যায় না।' : 'The number or account that should receive the money — check it twice, payments cannot be recalled.'}
          >
            <TextInput
              required
              value={accountDetails}
              onChange={(e) => setAccountDetails(e.target.value)}
              placeholder={/binance/i.test(method) ? 'Binance UID' : 'e.g. 01XXXXXXXXX'}
            />
          </Field>
          <Button tone="gold" block type="submit" disabled={busy}>
            {busy ? 'Submitting…' : 'Request withdrawal'}
          </Button>
        </form>
      </Card>

      </div>
    )
  }

  return (
    <div className="page">
      <PageHead title="Withdraw" sub="Request your earnings to your own account." />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <div className="balance-card withdraw-available-card">
        <div className="balance-label">Available to withdraw</div>
        <div className="balance-value">{formatTaka(available)}</div>
        <div className="balance-sub">
          Balance {formatTaka(balance)} · Pending withdrawals {formatTaka(pendingTotal)} · Minimum{' '}
          {formatTaka(minWithdrawal)}
        </div>
      </div>

      {isDesktop ? (
      <div className="wallet-tabs" role="tablist" aria-label="Withdrawal currency">
        <button
          type="button"
          role="tab"
          aria-selected={currency === 'BDT'}
          className={`wallet-tab${currency === 'BDT' ? ' wallet-tab-active' : ''}`}
          onClick={() => setCurrency('BDT')}
        >
          ৳ BDT
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={currency === 'USD'}
          className={`wallet-tab${currency === 'USD' ? ' wallet-tab-active' : ''}`}
          onClick={() => setCurrency('USD')}
        >
          $ USD
        </button>
      </div>
      ) : null}

      <Card className="mt">
        <h3>{isDesktop && currency === 'USD' ? 'USD withdrawal — Binance' : 'Withdrawal method'}</h3>
        {(wdMethods.length === 0
          ? METHODS.map((name) => ({ id: name, name, image_url: null as string | null }))
          : wdMethods.some((m) => /binance/i.test(m.name))
            ? wdMethods
            : [...wdMethods, { id: 'binance', name: 'Binance', image_url: BINANCE_ICON_URL, is_active: true, sort_order: 99, created_at: '', updated_at: '' }]
        )
          .filter((m) => !isDesktop || (currency === 'USD' ? isBinance(m.name) : !isBinance(m.name)))
          .map((m) => (
          <button
            key={m.id}
            type="button"
            className="method-card"
            onClick={() => {
              setMethod(m.name)
              setDetailOpen(true)
              setError('')
              setMsg('')
              window.scrollTo({ top: 0 })
            }}
          >
            <span className="list-row-ico">
              {m.image_url || isBinance(m.name) ? (
                <img src={m.image_url ?? BINANCE_ICON_URL} alt={`${m.name} icon`} className="method-icon-img" />
              ) : (
                <Icon3D icon={WalletIcon} tone="navy" size="sm" />
              )}
            </span>
            <span className="list-row-main">
              <span className="list-row-title">{m.name}</span>
              <span className="list-row-sub">{isBinance(m.name) ? `$ USD · Binance UID · ${binanceRate} Tk = 1 USD` : `Withdraw to your ${m.name} account`}</span>
            </span>
            <ChevronRight className="method-card-chev" size={20} />
          </button>
          ))}
        {isDesktop && currency === 'USD' ? (
          <p className="small muted">USD withdraw শুধু Binance-এ — rate {binanceRate} Tk = 1 USD।</p>
        ) : null}
      </Card>

      <Card className="mt">
        <h3>My withdrawals</h3>
        {withdrawals.length === 0 ? (
          <EmptyState title="No withdrawals yet" body="Your withdrawal requests will appear here." />
        ) : (
          withdrawals.map((w) => (
            <div key={w.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">
                  {w.method} · {w.account_details}
                </div>
                <div className="list-row-sub">{formatDate(w.created_at)}</div>
              </div>
              <span className="list-row-amount amount-neg">
                {w.currency === 'USD' && w.usd_amount != null
                  ? `$${Number(w.usd_amount).toFixed(2)} USD · −${formatTaka(w.amount)}`
                  : `−${formatTaka(w.amount)}`}
              </span>
              {statusBadge(w.status)}
            </div>
          ))
        )}
      </Card>
    </div>
  )
}
