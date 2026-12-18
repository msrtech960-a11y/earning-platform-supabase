// ---------------------------------------------------------------------------
// ManualDepositPage — for payments the reader did not catch. The user types
// the amount, TrxID and own number; the admin checks the real payment.
// Never auto-verified. Duplicate TrxID is rejected with an exact message.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchPaymentMethods } from '../lib/data'
import type { Deposit, PaymentMethod } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  formatDepositTaka,
  Notice,
  PageHead,
  SelectInput,
  Spinner,
  statusBadge,
  TextInput,
} from '../components/ui'

export function ManualDepositPage() {
  const { user } = useAuth()
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [deposits, setDeposits] = useState<Deposit[]>([])
  const [methodId, setMethodId] = useState('')
  const [amount, setAmount] = useState('')
  const [trxId, setTrxId] = useState('')
  const [ownNumber, setOwnNumber] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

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
          .eq('kind', 'manual')
          .order('created_at', { ascending: false })
          .limit(20),
      ])
      if (cancelled) return
      setMethods(m)
      if (m.length > 0) setMethodId(m[0].id)
      setDeposits((dRes.data ?? []) as Deposit[])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id])

  if (loading) return <Spinner />

  const method = methods.find((m) => m.id === methodId) ?? null

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!method) {
      setError('No payment method is available yet.')
      return
    }
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt <= 0 || amt > 100000) {
      setError('Amount must be more than 0 and at most 100,000 Tk.')
      return
    }
    const cleanTrx = trxId.trim().toUpperCase()
    if (!/^[A-Z0-9]{6,20}$/.test(cleanTrx)) {
      setError('TrxID must be 6–20 letters or digits.')
      return
    }
    if (!/^01[0-9]{9}$/.test(ownNumber.trim())) {
      setError('Enter your own 11-digit number starting with 01.')
      return
    }
    setError('')
    setMsg('')
    setBusy(true)
    const { data, error: err } = await supabase
      .from('deposits')
      .insert({
        id: `dep-${cleanTrx}`,
        user_id: user.id,
        user_email: user.email ?? null,
        trx_id: cleanTrx,
        amount: amt,
        method_name: method.name,
        method_number: method.number ?? '',
        sender_number: ownNumber.trim(),
        status: 'pending',
        kind: 'manual',
        verified: false,
      })
      .select()
      .single()
    setBusy(false)
    if (err) {
      if (err.code === '23505' || /duplicate/i.test(err.message)) {
        setError('This transaction has already been used.')
      } else {
        setError(err.message)
      }
      return
    }
    if (!data) {
      setError('Could not submit the deposit.')
      return
    }
    setDeposits((prev) => [data as Deposit, ...prev])
    setAmount('')
    setTrxId('')
    setOwnNumber('')
    setMsg('Manual deposit submitted. The admin will check the real payment — it is never auto-verified.')
  }

  return (
    <div className="page">
      <PageHead
        title="Manual Deposit"
        sub="For payments the automatic system did not catch. The admin checks the real payment."
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {msg ? <Notice tone="ok">{msg}</Notice> : null}

      <Card>
        <Notice tone="warn">
          Only submit a payment you really made. The admin checks the real payment record —
          a manual deposit is never credited automatically.
        </Notice>
        <form onSubmit={onSubmit} className="mt">
          <Field label="Payment method">
            <SelectInput value={methodId} onChange={(e) => setMethodId(e.target.value)}>
              {methods.length === 0 ? (
                <option value="">No payment methods available</option>
              ) : (
                methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {m.number ? ` — ${m.number}` : ''}
                  </option>
                ))
              )}
            </SelectInput>
          </Field>
          <Field label="Amount (Tk)" hint="The exact amount you sent. More than 0, at most 100,000 Tk.">
            <TextInput
              type="number"
              inputMode="decimal"
              min="0"
              max="100000"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="500"
            />
          </Field>
          <Field label="TrxID" hint="From your payment confirmation message (6–20 letters or digits).">
            <TextInput
              required
              value={trxId}
              onChange={(e) => setTrxId(e.target.value.toUpperCase())}
              placeholder="e.g. 9AB123CD45"
              maxLength={20}
            />
          </Field>
          <Field label="Your own number" hint="The number you paid from — 11 digits, starting with 01.">
            <TextInput
              type="tel"
              required
              value={ownNumber}
              onChange={(e) => setOwnNumber(e.target.value)}
              placeholder="01XXXXXXXXX"
              maxLength={11}
            />
          </Field>
          <Button tone="gold" block type="submit" disabled={busy}>
            {busy ? 'Submitting…' : 'Submit manual deposit'}
          </Button>
        </form>
      </Card>

      <Card className="mt">
        <h3>My manual deposits</h3>
        {deposits.length === 0 ? (
          <EmptyState title="No manual deposits yet" body="Your manual deposits will appear here." />
        ) : (
          deposits.map((d) => (
            <div key={d.id} className="list-row">
              <div className="list-row-main">
                <div className="list-row-title">
                  {d.method_name} · {d.trx_id}
                </div>
                <div className="list-row-sub">{formatDate(d.created_at)}</div>
              </div>
              <span className="list-row-amount">{formatDepositTaka(d.amount)}</span>
              {statusBadge(d.status)}
            </div>
          ))
        )}
      </Card>
    </div>
  )
}
