// ---------------------------------------------------------------------------
// DepositPage — payment methods (Auto TrxID / QR phone). The client never
// knows the amount of an Auto/QR payment and must NOT insert a deposit row
// with a guessed amount, so it calls the deposit-verify Edge Function:
// the server creates the deposit + verification request, matches the real
// reader payment record, and credits the wallet atomically when verified.
// The client never writes wallets or wallet_transactions. Manual Deposit
// is the separate path for payments the reader did not catch.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { FormEvent } from 'react'
import { ArrowLeft, Check, CheckCircle2, ChevronRight, Copy, QrCode, Wallet, X } from 'lucide-react'
import { depositVerifyErrorMessage, invokeDepositVerify, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchPaymentMethods, fetchSettings, settingNum } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import { bengaliGuide, BINANCE_ICON_URL, isBinance } from '../lib/paymentGuide'
import type { Deposit, DepositVerifyResult, PaymentMethod } from '../lib/types'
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

export function DepositPage({ standalone = false }: { standalone?: boolean } = {}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { methodId } = useParams()
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [selectedId, setSelectedId] = useState(methodId ?? '')
  const [trxId, setTrxId] = useState('')
  const [phone, setPhone] = useState('')
  const [copied, setCopied] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [verifyResult, setVerifyResult] = useState<DepositVerifyResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [minDeposit, setMinDeposit] = useState(0)
  const liveTick = useLiveTick()
  useEffect(() => { void fetchSettings().then((st) => setMinDeposit(settingNum(st, 'min_deposit', 0))) }, [liveTick])
  const pollTimer = useRef<number | null>(null)

  // Refresh "My deposits" from the server (the Edge Function credits the
  // wallet and updates the deposit row; the client never writes money).
  const refreshDeposits = async () => {
    if (!user) return
    const { data } = await supabase
      .from('deposits')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20)
    setDeposits((data ?? []) as Deposit[])
  }

  useEffect(() => {
    return () => {
      if (pollTimer.current !== null) window.clearInterval(pollTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [m, dRes] = await Promise.all([
        fetchPaymentMethods(),
        supabase
          .from('deposits')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(20),
      ])
      if (cancelled) return
      setMethods(m)
      setDeposits((dRes.data ?? []) as Deposit[])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id])

  const selected = methods.find((m) => m.id === selectedId) ?? null

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(''), 2000)
    } catch {
      // Clipboard unavailable — the value is shown in full above.
    }
  }

  const stopPolling = () => {
    if (pollTimer.current !== null) {
      window.clearInterval(pollTimer.current)
      pollTimer.current = null
    }
  }

  /** Close the verify popup and reset for another payment. */
  const closePopup = () => {
    stopPolling()
    setSubmitted(false)
    setVerifyResult(null)
    setVerifying(false)
  }

  /** Standalone payment page (William 2026-12-14): no dashboard/nav,
   *  only this method. Back goes to the Wallet deposit tab. */
  const goBack = useCallback(() => {
    stopPolling()
    navigate('/wallet?tab=deposit')
  }, [navigate])

  // After the success tick / cross animation, return by itself.
  useEffect(() => {
    if (!standalone || verifying || !verifyResult) return
    if (!verifyResult.status || !['verified', 'already_used', 'wrong'].includes(verifyResult.status)) return
    const t = window.setTimeout(goBack, verifyResult.status === 'verified' ? 2400 : 2800)
    return () => window.clearTimeout(t)
  }, [standalone, verifying, verifyResult, goBack])

  if (loading) return <Spinner />

  /** Poll deposit-verify until a terminal status, then show it. */
  const pollUntilDone = (pollBody: Record<string, string>) => {
    const started = Date.now()
    const maxMs = 90_000
    stopPolling()
    pollTimer.current = window.setInterval(() => {
      void (async () => {
        if (Date.now() - started > maxMs) {
          stopPolling()
          setVerifying(false)
          setVerifyResult({
            ok: true,
            status: 'pending',
            message:
              'Still waiting — the reader has not verified this payment yet. It will appear in My deposits once verified.',
          })
          await refreshDeposits()
          return
        }
        const { data, error: fnErr } = await invokeDepositVerify<DepositVerifyResult>(pollBody)
        if (fnErr) return // transient: keep polling until the timeout
        const res = data as DepositVerifyResult
        if (!res?.ok) return
        if (res.status === 'verified' || res.status === 'already_used' || res.status === 'wrong' || res.status === 'below_minimum') {
          stopPolling()
          setVerifying(false)
          setVerifyResult(res)
          await refreshDeposits()
        }
        // 'pending' → keep polling.
      })()
    }, 3000)
  }

  const onVerify = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setVerifyResult(null)
    if (selected?.kind === 'binance') {
      if (!/^[A-Za-z0-9]{6,64}$/.test(trxId.trim())) {
        setError('Enter the Binance Transaction ID (6–64 letters or digits).')
        return
      }
    } else if (selected?.kind === 'auto') {
      if (!/^[A-Za-z0-9]{6,20}$/.test(trxId.trim())) {
        setError('Enter the TrxID from your payment message (6–20 letters or digits).')
        return
      }
      if (!/^01[0-9]{9}$/.test(phone.trim())) {
        setError('Enter your own 11-digit number starting with 01.')
        return
      }
    } else {
      if (!/^01[0-9]{9}$/.test(phone.trim())) {
        setError('Enter your own 11-digit number starting with 01.')
        return
      }
    }
    if (!selected) return
    setSubmitted(true)
    setVerifying(true)
    // Create the deposit + verification request on the server. The amount
    // comes from the real payment record — the client never guesses it and
    // never writes wallets or wallet_transactions.
    const { data, error: fnErr } = await invokeDepositVerify<DepositVerifyResult>({
      kind: selected.kind,
      trx_id: selected.kind === 'qr' ? undefined : trxId.trim().toUpperCase(),
      phone: selected.kind === 'binance' ? '' : phone.trim(),
      method_name: selected.name,
      method_number: selected.number ?? '',
    })
    if (fnErr || !data) {
      setVerifying(false)
      setSubmitted(false)
      setError(depositVerifyErrorMessage(fnErr))
      return
    }
    const res = data as DepositVerifyResult
    if (!res.ok) {
      setVerifying(false)
      setSubmitted(false)
      setError(
        res.error === 'unauthorized'
          ? depositVerifyErrorMessage(res)
          : (res.error ?? 'Verification failed. Please try again.'),
      )
      return
    }
    if (res.status === 'verified' || res.status === 'already_used' || res.status === 'wrong' || res.status === 'below_minimum') {
      setVerifying(false)
      setVerifyResult(res)
      await refreshDeposits()
      return
    }
    // Pending: keep polling until the reader answers (or the timeout).
    const pollBody: Record<string, string> = {}
    if (res.deposit_id) pollBody.deposit_id = res.deposit_id
    else if (res.request_id) pollBody.request_id = res.request_id
    else if (selected.kind !== 'qr') pollBody.trx_id = trxId.trim().toUpperCase()
    pollUntilDone(pollBody)
  }

  // Dedicated detail screen: only this method, nothing else (William).
  if (selected) {
    return (
      <div className={`page method-detail${standalone ? ' standalone-pay' : ''}`}>
        <button
          type="button"
          className="detail-back"
          onClick={() => {
            closePopup()
            setError('')
            if (standalone) goBack()
            else setSelectedId('')
          }}
        >
          <ArrowLeft size={18} /> Back
        </button>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Card className="method-detail-card">
          <div className="method-head">
            {selected.image_url || selected.kind === 'binance' ? (
              <img src={selected.image_url ?? BINANCE_ICON_URL} alt={`${selected.name} icon`} className="method-icon-img method-icon-img-lg" />
            ) : (
              <Icon3D icon={selected.kind === 'qr' ? QrCode : Wallet} tone="gold" size="lg" />
            )}
            <h3>{selected.name}{selected.kind === 'binance' ? <span className="usd-badge">$ USD</span> : null}</h3>
          </div>
          <ol className="guide-steps">
            {(selected.description?.trim() || bengaliGuide(selected.kind === 'qr' ? 'QR' : selected.kind === 'binance' ? 'Binance' : selected.name, selected.number))
              .split('\n')
              .filter((line) => line.trim())
              .map((line, i) => (
                <li key={i}><span>{i + 1}</span><p>{line.trim()}</p></li>
              ))}
          </ol>
          {selected.kind === 'qr' && selected.image_url ? (
            <p>
              <img src={selected.image_url} alt={`${selected.name} QR code`} className="qr-detail-img" />
            </p>
          ) : null}
          {selected.kind === 'qr' && !selected.image_url && selected.link ? (
            <p>
              <Button tone="navy" className="btn-sm" onClick={() => void copyText(selected.link ?? '', 'link')}>
                {copied === 'link' ? 'Copied!' : 'Copy QR link'}
              </Button>{' '}
              <Button
                tone="ghost"
                className="btn-sm"
                onClick={() => window.open(selected.link ?? '', '_blank', 'noopener,noreferrer')}
              >
                Open QR link
              </Button>
            </p>
          ) : null}
          {selected.number ? (
            <div className="pay-number">
              <div>
                <div className="pay-number-label">{selected.kind === 'binance' || isBinance(selected.name) ? 'Binance UID' : 'Send money to this number'}</div>
                <div className="pay-number-value mono">{selected.number}</div>
              </div>
              <Button tone="gold" className="btn-sm" onClick={() => void copyText(selected.number ?? '', 'number')}>
                {copied === 'number' ? <><CheckCircle2 size={15} /> Copied</> : <><Copy size={15} /> Copy</>}
              </Button>
            </div>
          ) : null}
          {selected.link && selected.kind === 'auto' ? (
            <p className="small">
              <a href={selected.link} target="_blank" rel="noreferrer">
                Open payment link
              </a>
            </p>
          ) : null}

          {submitted ? null : (
            <form onSubmit={onVerify}>
              {selected.kind !== 'qr' ? (
                <Field
                  label={selected.kind === 'binance' ? 'Transaction ID' : 'TrxID'}
                  hint={selected.kind === 'binance' ? 'Binance payment-এর Transaction ID — নম্বর লাগবে না।' : 'From your payment confirmation message (6–20 letters or digits).'}
                >
                  <TextInput
                    required
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                    placeholder={selected.kind === 'binance' ? 'Transaction ID' : 'e.g. 9AB123CD45'}
                    maxLength={selected.kind === 'binance' ? 64 : 20}
                  />
                </Field>
              ) : null}
              {selected.kind !== 'binance' ? (
                <Field label="Your own number" hint="11 digits, starting with 01.">
                  <TextInput
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    maxLength={11}
                  />
                </Field>
              ) : null}
              <Button tone="gold" block type="submit">
                Verify
              </Button>
            </form>
          )}
        </Card>
      {/* Verify popup: the screen behind blurs and the popup pops in and
          keeps gently popping while it verifies, then shows the result. */}
      {submitted ? (
        <div className="verify-overlay" role="dialog" aria-modal="true" aria-label="Payment verification">
          <div className={`verify-popup${verifying ? ' verifying' : ''}`}>
            {!verifying ? (
              <button type="button" className="verify-popup-close" aria-label="Close" onClick={() => (standalone ? goBack() : closePopup())}>
                <X size={16} />
              </button>
            ) : null}
            {verifying ? (
              <div className="verify-anim">
                <div className="verify-ring" aria-label="Verifying" />
                <p className="verify-anim-title">Verifying…</p>
                <p className="verify-anim-sub">
                  Checking your payment against the reader record. This usually takes a few seconds.
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'verified' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-ok"><Check size={30} strokeWidth={3} /></div>
                <p className="verify-anim-title">Verified</p>
                <p className="verify-anim-amount">{formatTaka(Number(verifyResult.amount ?? 0))}</p>
                <p className="verify-anim-sub">
                  Added to your wallet.
                  {verifyResult.credited === false
                    ? 'The payment is verified; the admin will approve the credit shortly.'
                    : null}
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'already_used' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-bad"><X size={30} strokeWidth={3} /></div>
                <p className="verify-anim-title">Already used</p>
                <p className="verify-anim-sub">This transaction has already been used.</p>
              </div>
            ) : null}
            {verifyResult?.status === 'wrong' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-bad"><X size={30} strokeWidth={3} /></div>
                <p className="verify-anim-title">Wrong transaction</p>
                <p className="verify-anim-sub">
                  {verifyResult.message ?? 'This transaction is wrong. Check the TrxID / number and try again.'}
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'below_minimum' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-bad"><X size={30} strokeWidth={3} /></div>
                <p className="verify-anim-title">Below minimum deposit</p>
                <p className="verify-anim-sub">
                  Minimum deposit {formatTaka(Number(verifyResult.min_deposit ?? minDeposit))} — you sent {formatTaka(Number(verifyResult.amount ?? 0))}. Please contact support.
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'pending' && verifyResult.message ? (
              <Notice tone="info">{verifyResult.message}</Notice>
            ) : null}
            {!verifying && verifyResult ? (
              <p className="small mt">
                <Button tone="gold" block onClick={() => (standalone ? goBack() : closePopup())}>
                  {standalone ? 'Back to Wallet' : 'Verify another payment'}
                </Button>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      </div>
    )
  }

  if (standalone) {
    return (
      <div className="page standalone-pay">
        <button type="button" className="detail-back" onClick={goBack}>
          <ArrowLeft size={18} /> Back
        </button>
        <Card>
          <EmptyState title="Payment method not found" body="This payment method is no longer available." />
        </Card>
      </div>
    )
  }

  return (
    <div className="page">
      <PageHead title="Deposit" sub="Send money with bKash or Nagad, then verify it here." />
      {error ? <Notice tone="error">{error}</Notice> : null}

      <Card>
        <h3>Payment methods</h3>
        {methods.length === 0 ? (
          <EmptyState title="No payment methods yet" body="The admin has not set up a payment method. Please check back later." />
        ) : (
          <>
          {minDeposit > 0 ? <Notice tone="info">Minimum deposit {formatTaka(minDeposit)} — এর কম পাঠালে credit হবে না।</Notice> : null}
          {methods.map((m) => (
            <button
              key={m.id}
              type="button"
              className="method-card"
              onClick={() => navigate(`/pay/${m.id}`)}
            >
              <span className="list-row-ico">
                {m.image_url || m.kind === 'binance' ? (
                  <img src={m.image_url ?? BINANCE_ICON_URL} alt={`${m.name} icon`} className="method-icon-img" />
                ) : (
                  <Icon3D icon={m.kind === 'qr' ? QrCode : Wallet} tone="navy" size="sm" />
                )}
              </span>
              <span className="list-row-main">
                <span className="list-row-title">{m.name}</span>
                <span className="list-row-sub">
                  {m.kind === 'auto' ? 'Auto — verify with TrxID' : m.kind === 'binance' ? '$ USD · Binance — Transaction ID only' : 'QR — verify with your phone number'}
                  {m.number ? ` · ${m.number}` : ''}
                </span>
              </span>
              <ChevronRight className="method-card-chev" size={20} />
            </button>
          ))}
          </>
        )}
      </Card>

      <Card className="mt">
        <h3>My deposits</h3>
        {deposits.length === 0 ? (
          <EmptyState title="No deposits yet" body="Your deposits will appear here once submitted." />
        ) : (
          deposits.map((d) => (
            <div key={d.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">
                  {d.method_name} · {d.trx_id}
                </div>
                <div className="list-row-sub">
                  {formatDate(d.created_at)} · {d.kind}
                </div>
              </div>
              <span className="list-row-amount">
                {d.status === 'pending' && d.amount <= 0.01 ? '—' : formatTaka(d.amount)}
              </span>
              {statusBadge(d.status)}
              {d.verified ? <span className="small muted">Verified</span> : null}
            </div>
          ))
        )}
      </Card>

    </div>
  )
}
