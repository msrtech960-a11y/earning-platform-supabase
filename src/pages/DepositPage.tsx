// ---------------------------------------------------------------------------
// DepositPage — payment methods (Auto TrxID / QR phone). The client never
// knows the amount of an Auto/QR payment and must NOT insert a deposit row
// with a guessed amount, so it calls the deposit-verify Edge Function:
// the server creates the deposit + verification request, matches the real
// reader payment record, and credits the wallet atomically when verified.
// The client never writes wallets or wallet_transactions. Manual Deposit
// is the separate path for payments the reader did not catch.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, CheckCircle2, ChevronRight, Copy, QrCode, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchPaymentMethods } from '../lib/data'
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

export function DepositPage() {
  const { user } = useAuth()
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [trxId, setTrxId] = useState('')
  const [phone, setPhone] = useState('')
  const [copied, setCopied] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [verifyResult, setVerifyResult] = useState<DepositVerifyResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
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

  if (loading) return <Spinner />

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
        const { data, error: fnErr } = await supabase.functions.invoke('deposit-verify', { body: pollBody })
        if (fnErr) return // transient: keep polling until the timeout
        const res = data as DepositVerifyResult
        if (!res?.ok) return
        if (res.status === 'verified' || res.status === 'already_used' || res.status === 'wrong') {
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
    if (selected?.kind === 'auto') {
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
    const { data, error: fnErr } = await supabase.functions.invoke('deposit-verify', {
      body: {
        kind: selected.kind,
        trx_id: selected.kind === 'auto' ? trxId.trim().toUpperCase() : undefined,
        phone: phone.trim(),
        method_name: selected.name,
        method_number: selected.number ?? '',
      },
    })
    if (fnErr || !data) {
      setVerifying(false)
      setSubmitted(false)
      setError('Could not reach the verification service. Please try again.')
      return
    }
    const res = data as DepositVerifyResult
    if (!res.ok) {
      setVerifying(false)
      setSubmitted(false)
      setError(res.error ?? 'Verification failed. Please try again.')
      return
    }
    if (res.status === 'verified' || res.status === 'already_used' || res.status === 'wrong') {
      setVerifying(false)
      setVerifyResult(res)
      await refreshDeposits()
      return
    }
    // Pending: keep polling until the reader answers (or the timeout).
    const pollBody: Record<string, string> = {}
    if (res.deposit_id) pollBody.deposit_id = res.deposit_id
    else if (res.request_id) pollBody.request_id = res.request_id
    else if (selected.kind === 'auto') pollBody.trx_id = trxId.trim().toUpperCase()
    pollUntilDone(pollBody)
  }

  // Dedicated detail screen: only this method, nothing else (William).
  if (selected) {
    return (
      <div className="page method-detail">
        <button
          type="button"
          className="detail-back"
          onClick={() => {
            closePopup()
            setSelectedId('')
            setError('')
          }}
        >
          <ArrowLeft size={18} /> All payment methods
        </button>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Card className="method-detail-card">
          <div className="method-head">
            {selected.image_url ? (
              <img src={selected.image_url} alt={`${selected.name} icon`} className="method-icon-img method-icon-img-lg" />
            ) : (
              <Icon3D icon={selected.kind === 'qr' ? QrCode : Wallet} tone="gold" size="lg" />
            )}
            <h3>{selected.name}</h3>
          </div>
          <ol className="guide-steps">
            {selected.kind === 'auto' ? (
              <>
                <li><span>1</span><p>Open your <b>{selected.name}</b> app and choose <b>Send Money</b>.</p></li>
                <li><span>2</span><p>Send money to the number above{selected.number ? <> (<b className="mono">{selected.number}</b>)</> : null}. Any amount you want to deposit.</p></li>
                <li><span>3</span><p>After payment, copy the <b>TrxID</b> from your payment confirmation message.</p></li>
                <li><span>4</span><p>Paste the <b>TrxID</b> and your own number below, then tap <b>Verify</b>. The money is added automatically.</p></li>
              </>
            ) : (
              <>
                <li><span>1</span><p>Open any payment app ({selected.name} / bKash / Nagad / bank app) and choose <b>Scan QR</b>.</p></li>
                <li><span>2</span><p>Scan the QR code above and complete the payment.</p></li>
                <li><span>3</span><p>Come back here and paste the <b>number you paid from</b> below.</p></li>
                <li><span>4</span><p>Tap <b>Verify</b> — the money is added automatically.</p></li>
              </>
            )}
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
                <div className="pay-number-label">Send money to this number</div>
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
              {selected.kind === 'auto' ? (
                <Field label="TrxID" hint="From your payment confirmation message (6–20 letters or digits).">
                  <TextInput
                    required
                    value={trxId}
                    onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                    placeholder="e.g. 9AB123CD45"
                    maxLength={20}
                  />
                </Field>
              ) : null}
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
              <button type="button" className="verify-popup-close" aria-label="Close" onClick={closePopup}>
                ✕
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
                <div className="verify-badge verify-badge-ok">✓</div>
                <p className="verify-anim-title">Verified</p>
                <p className="verify-anim-amount">{formatTaka(Number(verifyResult.amount ?? 0))}</p>
                <p className="verify-anim-sub">
                  Added to your wallet.
                  {verifyResult.credited === false
                    ? ' The payment is verified; the admin will approve the credit shortly.'
                    : null}
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'already_used' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-bad">✗</div>
                <p className="verify-anim-title">Already used</p>
                <p className="verify-anim-sub">This transaction has already been used.</p>
              </div>
            ) : null}
            {verifyResult?.status === 'wrong' ? (
              <div className="verify-anim">
                <div className="verify-badge verify-badge-bad">✗</div>
                <p className="verify-anim-title">Wrong transaction</p>
                <p className="verify-anim-sub">
                  {verifyResult.message ?? 'This transaction is wrong. Check the TrxID / number and try again.'}
                </p>
              </div>
            ) : null}
            {verifyResult?.status === 'pending' && verifyResult.message ? (
              <Notice tone="info">{verifyResult.message}</Notice>
            ) : null}
            {!verifying && verifyResult ? (
              <p className="small mt">
                <Button tone="gold" block onClick={closePopup}>
                  Verify another payment
                </Button>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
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
          methods.map((m) => (
            <button
              key={m.id}
              type="button"
              className="method-card"
              onClick={() => {
                setSelectedId(m.id)
                setSubmitted(false)
                setError('')
                window.scrollTo({ top: 0 })
              }}
            >
              <span className="list-row-ico">
                {m.image_url ? (
                  <img src={m.image_url} alt={`${m.name} icon`} className="method-icon-img" />
                ) : (
                  <Icon3D icon={m.kind === 'qr' ? QrCode : Wallet} tone="navy" size="sm" />
                )}
              </span>
              <span className="list-row-main">
                <span className="list-row-title">{m.name}</span>
                <span className="list-row-sub">
                  {m.kind === 'auto' ? 'Auto — verify with TrxID' : 'QR — verify with your phone number'}
                  {m.number ? ` · ${m.number}` : ''}
                </span>
              </span>
              <ChevronRight className="method-card-chev" size={20} />
            </button>
          ))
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
