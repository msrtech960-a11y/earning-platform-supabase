// Paid lifetime profile verification (migration 0011). Price + on/off
// come from platform_settings (Admin -> Settings). Before the migration
// runs the settings keys do not exist and this card stays hidden.
import { useEffect, useState } from 'react'
import { BadgeCheck, ShieldCheck, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchSettings, fetchWallet, settingBool, settingNum } from '../lib/data'
import { formatTaka, isVerifiedProfile, Notice } from './ui'

export function VerifyCard({ compact = false }: { compact?: boolean }) {
  const { user, profile, refreshProfile } = useAuth()
  const [price, setPrice] = useState<number | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [balance, setBalance] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const verified = isVerifiedProfile(profile) || done

  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const [settings, w] = await Promise.all([fetchSettings(), fetchWallet(user.id)])
      if (cancelled) return
      if (!('verify_price' in settings)) return // migration 0011 not run yet
      setPrice(settingNum(settings, 'verify_price', 100))
      setEnabled(settingBool(settings, 'verify_enabled', true))
      setBalance(Number(w?.balance ?? 0))
    })()
    return () => { cancelled = true }
  }, [user?.id])

  if (price === null) return null
  if (!verified && !enabled) return null

  const buy = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const { data, error: err } = await supabase.rpc('buy_verification')
    setBusy(false)
    if (err) {
      setError('Verification is not available yet. Please try again later.')
      return
    }
    const r = (data ?? {}) as { ok?: boolean; reason?: string; price?: number; balance?: number }
    if (r.ok) {
      setDone(true)
      setOpen(false)
      if (typeof r.balance === 'number') setBalance(r.balance)
      await refreshProfile()
      return
    }
    if (r.reason === 'insufficient_balance') {
      setError(`Not enough balance. Verification costs ${formatTaka(r.price ?? price)} — your balance is ${formatTaka(r.balance ?? balance ?? 0)}. Deposit first, then verify.`)
    } else if (r.reason === 'disabled') {
      setError('Verification is currently turned off by admin.')
    } else {
      setError('Could not verify. Please try again.')
    }
  }

  if (verified) {
    return (
      <div className={`verify-card verified${compact ? ' compact' : ''}`}>
        <img className="verify-card-img" src="/img/3d-verified.png" alt="" />
        <div className="verify-card-text">
          <strong><BadgeCheck size={17} /> Verified account</strong>
          <span>Your verified badge is active for lifetime.</span>
        </div>
        <span className="verify-card-state">✓ Verified</span>
      </div>
    )
  }

  return (
    <>
      <div className={`verify-card${compact ? ' compact' : ''}`}>
        <img className="verify-card-img" src="/img/3d-verified.png" alt="" />
        <div className="verify-card-text">
          <strong><ShieldCheck size={17} /> Get verified badge</strong>
          <span>One-time {formatTaka(price)} from your balance — verified for lifetime.</span>
        </div>
        <button type="button" className="verify-card-btn" onClick={() => { setError(''); setOpen(true) }}>
          Verify · {formatTaka(price)}
        </button>
      </div>

      {open ? (
        <div className="verify-modal-backdrop" role="dialog" aria-modal="true" aria-label="Verify your account">
          <div className="verify-modal">
            <button type="button" className="verify-modal-x" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
            <img className="verify-modal-img" src="/img/3d-verified.png" alt="" />
            <h3>Verify your account</h3>
            <p>
              Pay <strong>{formatTaka(price)}</strong> once from your wallet balance and get the
              verified badge <strong>for lifetime</strong>. No monthly fee, ever.
            </p>
            <p className="verify-modal-balance">
              Your balance: <strong>{formatTaka(balance ?? 0)}</strong>
            </p>
            {error ? <Notice tone="error">{error}</Notice> : null}
            <button type="button" className="verify-modal-pay" disabled={busy} onClick={() => void buy()}>
              {busy ? 'Verifying…' : `Pay ${formatTaka(price)} & Verify`}
            </button>
            <button type="button" className="verify-modal-cancel" disabled={busy} onClick={() => setOpen(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
