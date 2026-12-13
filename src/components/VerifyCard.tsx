// Paid lifetime profile verification (migration 0011). Entry point is
// the verified-badge icon NEXT TO THE NAME (Home profile card + Account
// hero): grey/pulsing with a "Verify" label when not verified — tap
// opens the pay popup; solid blue when verified — tap shows lifetime
// info. Price + on/off from platform_settings (Admin -> Settings).
// Before migration 0011 the keys do not exist and the unverified badge
// stays hidden (verified badge still shows).
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { BadgeCheck, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchSettings, fetchWallet, settingBool, settingNum } from '../lib/data'
import { formatTaka, isVerifiedProfile, Notice } from './ui'

const VERIFIED_PNG =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-verified-transparent.png'

export function VerifyBadgeButton() {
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
      setBalance(Number(w?.publisher_balance ?? 0))
    })()
    return () => { cancelled = true }
  }, [user?.id])

  if (!verified && (price === null || !enabled)) return null

  const buy = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const { data, error: err } = await supabase.rpc('buy_verification')
    setBusy(false)
    if (err) {
      console.error('buy_verification failed:', err)
      setError(`Verification failed: ${err.message || 'server error'}. No money was taken — please try again.`)
      return
    }
    const r = (data ?? {}) as { ok?: boolean; verified?: boolean; reason?: string; price?: number; balance?: number }
    if (r.ok && r.verified !== false) {
      // Instant badge, no reload: local state first, then refresh
      // profile + balance from server.
      setDone(true)
      if (typeof r.balance === 'number') setBalance(r.balance)
      await refreshProfile()
      if (user) {
        const w = await fetchWallet(user.id)
        if (w) setBalance(Number(w.publisher_balance ?? 0))
      }
      return
    }
    if (r.reason === 'insufficient_balance') {
      setError(`Not enough Deposit/Boosting balance. Verification costs ${formatTaka(r.price ?? price ?? 0)} — your boosting balance is ${formatTaka(r.balance ?? balance ?? 0)}. Earning balance cannot verify — deposit first, then verify.`)
    } else if (r.reason === 'disabled') {
      setError('Verification is currently turned off by admin.')
    } else {
      setError('Could not verify. Please try again.')
    }
  }

  const tap = (e: React.SyntheticEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setError('')
    setOpen(true)
  }

  return (
    <>
      {verified ? (
        <span
          className="verify-name-badge is-verified"
          role="button"
          tabIndex={0}
          title="Verified for lifetime"
          aria-label="Verified account. Tap for details."
          onClick={tap}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') tap(e) }}
        >
          <BadgeCheck size={20} fill="#1d9bf0" color="#ffffff" strokeWidth={2.2} />
        </span>
      ) : (
        <span
          className="verify-name-badge not-verified"
          role="button"
          tabIndex={0}
          title={`Tap to verify your account — ${formatTaka(price ?? 0)} one-time, lifetime`}
          aria-label={`Verify your account for ${formatTaka(price ?? 0)}, one-time, lifetime`}
          onClick={tap}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') tap(e) }}
        >
          <BadgeCheck size={19} />
          <span className="verify-name-label">Verify</span>
        </span>
      )}

      {open ? createPortal(
        <div className="verify-modal-backdrop" role="dialog" aria-modal="true" aria-label="Verify your account">
          <div className="verify-modal">
            <button type="button" className="verify-modal-x" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
            <img className="verify-modal-img" src={VERIFIED_PNG} alt="Verified badge" />
            {verified ? (
              <>
                <h3>Verified account</h3>
                <p>Your verified badge is active <strong>for lifetime</strong>. No monthly fee, ever.</p>
                <button type="button" className="verify-modal-pay" onClick={() => setOpen(false)}>
                  Great!
                </button>
              </>
            ) : (
              <>
                <h3>Verify your account</h3>
                <p>
                  Pay <strong>{formatTaka(price ?? 0)}</strong> once from your{' '}
                  <strong>Deposit/Boosting balance</strong> and get the verified badge{' '}
                  <strong>for lifetime</strong> in both Worker &amp; Publisher mode. Earning
                  balance cannot be used for verification.
                </p>
                <p className="verify-modal-balance">
                  Deposit/Boosting balance: <strong>{formatTaka(balance ?? 0)}</strong>
                </p>
                {error ? <Notice tone="error">{error}</Notice> : null}
                <button type="button" className="verify-modal-pay" disabled={busy} onClick={() => void buy()}>
                  {busy ? 'Verifying…' : `Pay ${formatTaka(price ?? 0)} & Verify`}
                </button>
                <button type="button" className="verify-modal-cancel" disabled={busy} onClick={() => setOpen(false)}>
                  Not now
                </button>
              </>
            )}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  )
}
