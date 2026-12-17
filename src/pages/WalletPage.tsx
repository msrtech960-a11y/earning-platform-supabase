// ---------------------------------------------------------------------------
// WalletPage — ONE wallet page with Deposit | Withdraw tabs at the top.
// UI/navigation only: the existing DepositPage / WithdrawPage components are
// embedded unchanged inside the tabs (deposit verification flow untouched).
// Transaction history lives in Account -> Transaction history page
// (removed from Wallet, William 2026-12-14).
// Both tabs open in both modes (William 2026-12-13): deposit credits the
// Deposit balance, withdraw pays from the Earning balance.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Nfc, Zap } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import type { Wallet } from '../lib/types'
import { formatTaka, Spinner } from '../components/ui'
import { DepositPage } from './DepositPage'
import { WithdrawPage } from './WithdrawPage'

type WalletTab = 'deposit' | 'withdraw'

export function WalletPage({ section }: { section?: WalletTab } = {}) {
  // Desktop: Deposit / Withdraw are separate sections (William 2026-12-13);
  // mobile/app keep the single Wallet with tabs.
  const [isDesktop, setIsDesktop] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const update = () => setIsDesktop(mq.matches && !document.body.classList.contains('is-native'))
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const separate = !!section && isDesktop
  const { user, mode } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const publisher = mode === 'publisher'
  const allowed: WalletTab = publisher ? 'deposit' : 'withdraw'
  const requested = params.get('tab')
  const [tab, setTab] = useState<WalletTab>(
    section ?? (requested === 'deposit' || requested === 'withdraw' ? requested : allowed),
  )
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [loading, setLoading] = useState(true)

  // Keep the tab in sync with the mode + ?tab= deep link.
  useEffect(() => {
    if (requested === 'deposit' || requested === 'withdraw') setTab(requested)
  }, [requested])

  const pick = (next: WalletTab) => {
    setTab(next)
    setParams({ tab: next }, { replace: true })
  }

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const w = await fetchWallet(user.id)
      if (cancelled) return
      setWallet(w)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, liveTick])

  if (loading) return <Spinner />


  return (
    <div className="page wallet-page">

      {/* Both balances, both modes (William 2026-12-13):
          Earning = withdraw only, cannot boost.
          Deposit = boost + verify, cannot withdraw.
          Desktop separate sections (William 2026-12-15): Deposit page
          shows ONLY the Deposit box, Withdraw page ONLY the Earning
          box. Mobile/app keep both together in the credit card. */}
      <div className={`dual-balance wallet-credit-card${separate ? ' single-balance' : ''}`}>
        <div className="wallet-credit-head" aria-hidden="true">
          <span className="balance-chip" />
          <span className="wallet-credit-brand">Taz<span>Up</span></span>
          <Nfc className="balance-nfc" size={22} strokeWidth={2.2} />
        </div>
        {(!separate || section === 'withdraw') && (
        <div className={`dual-balance-card earning${(separate ? section === 'withdraw' : !publisher) ? ' is-current' : ''}`}>
          <span className="premium-shine" aria-hidden="true" />
          <div className="balance-card-top">
            <div className="balance-label">Earning balance</div>
            <div className="balance-brand" aria-hidden="true">Taz<span>Up</span></div>
          </div>
          <div className="balance-card-mid" aria-hidden="true">
            <span className="balance-chip" />
            <Nfc className="balance-nfc" size={20} strokeWidth={2.2} />
          </div>
          <div className="dual-balance-value">{formatTaka(wallet?.balance ?? 0)}</div>
        </div>
        )}
        {(!separate || section === 'deposit') && (
        <div className={`dual-balance-card boosting${(separate ? section === 'deposit' : publisher) ? ' is-current' : ''}`}>
          <span className="premium-shine" aria-hidden="true" />
          <div className="balance-card-top">
            <div className="balance-label">Deposit balance</div>
            <div className="balance-brand" aria-hidden="true">Taz<span>Up</span></div>
          </div>
          <div className="balance-card-mid" aria-hidden="true">
            <span className="balance-chip" />
            <Nfc className="balance-nfc" size={20} strokeWidth={2.2} />
          </div>
          <div className="dual-balance-value">{formatTaka(wallet?.publisher_balance ?? 0)}</div>
        </div>
        )}
      </div>
      <p className="small muted dual-balance-sub">
        Earned {formatTaka(wallet?.total_earned ?? 0)} · Withdrawn {formatTaka(wallet?.total_withdrawn ?? 0)}
        {' '}· You are in {publisher ? 'Publisher' : 'Worker'} mode — switch anytime from Account.
      </p>

      {/* Live Payment checkout (William 2026-12-17): pulsing LIVE pipe
          opens the secure checkout page; method tap there goes to the
          existing standalone pay page. Hidden on desktop Withdraw. */}
      {(!separate || section === 'deposit') && (
        <button type="button" className="live-payment-btn" onClick={() => navigate('/live-payment')}>
          <span className="live-payment-ico"><Zap size={24} strokeWidth={2.4} /></span>
          <span className="live-payment-main">
            <span className="live-payment-title">Live Payment</span>
            <span className="live-payment-sub">Tap to deposit · secure checkout · instant verify</span>
          </span>
          <span className="live-pay-live live-payment-badge"><span className="live-dot" aria-hidden="true" /> LIVE</span>
          <ArrowRight size={19} strokeWidth={2.6} />
        </button>
      )}

      {/* ---- Deposit | Withdraw tabs ---- */}
      {!separate && (
      <div className="wallet-tabs" role="tablist" aria-label="Wallet actions">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'deposit'}
          className={`wallet-tab${tab === 'deposit' ? ' wallet-tab-active' : ''}`}
          onClick={() => pick('deposit')}
        >
          <ArrowDownToLine size={18} /> Deposit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'withdraw'}
          className={`wallet-tab${tab === 'withdraw' ? ' wallet-tab-active' : ''}`}
          onClick={() => pick('withdraw')}
        >
          <ArrowUpFromLine size={18} /> Withdraw
        </button>
      </div>
      )}

      <div className="wallet-embed">{(separate ? section : tab) === 'deposit' ? <DepositPage /> : <WithdrawPage />}</div>

    </div>
  )
}
