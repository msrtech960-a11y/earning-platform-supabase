// ---------------------------------------------------------------------------
// WalletPage — ONE wallet page with Deposit | Withdraw tabs at the top.
// UI/navigation only: the existing DepositPage / WithdrawPage components are
// embedded unchanged inside the tabs (deposit verification flow untouched).
// Both tabs open in both modes (William 2026-12-13): deposit credits the
// Deposit balance, withdraw pays from the Earning balance.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, Nfc, ReceiptText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import type { Wallet, WalletTransaction } from '../lib/types'
import { Card, EmptyState, formatDate, formatTaka, Spinner, Icon3D } from '../components/ui'
import { DepositPage } from './DepositPage'
import { WithdrawPage } from './WithdrawPage'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee', 'verification_fee'])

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
  const [params, setParams] = useSearchParams()
  const publisher = mode === 'publisher'
  const allowed: WalletTab = publisher ? 'deposit' : 'withdraw'
  const requested = params.get('tab')
  const [tab, setTab] = useState<WalletTab>(
    section ?? (requested === 'deposit' || requested === 'withdraw' ? requested : allowed),
  )
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [txns, setTxns] = useState<WalletTransaction[]>([])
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
      const [w, txRes] = await Promise.all([
        fetchWallet(user.id),
        supabase
          .from('wallet_transactions')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(20),
      ])
      if (cancelled) return
      setWallet(w)
      setTxns((txRes.data ?? []) as WalletTransaction[])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, liveTick])

  if (loading) return <Spinner />


  return (
    <div className="page">

      {/* Both balances, both modes (William 2026-12-13):
          Earning = withdraw only, cannot boost.
          Deposit = boost + verify, cannot withdraw. */}
      <div className="dual-balance wallet-credit-card">
        <div className="wallet-credit-head" aria-hidden="true">
          <span className="balance-chip" />
          <span className="wallet-credit-brand">Taz<span>Up</span></span>
          <Nfc className="balance-nfc" size={22} strokeWidth={2.2} />
        </div>
        <div className={`dual-balance-card earning${!publisher ? ' is-current' : ''}`}>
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
        <div className={`dual-balance-card boosting${publisher ? ' is-current' : ''}`}>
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
      </div>
      <p className="small muted dual-balance-sub">
        Earned {formatTaka(wallet?.total_earned ?? 0)} · Withdrawn {formatTaka(wallet?.total_withdrawn ?? 0)}
        {' '}· You are in {publisher ? 'Publisher' : 'Worker'} mode — switch anytime from Account.
      </p>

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

      <Card>
        <h3 className="h-ico"><Icon3D icon={ReceiptText} tone="teal" size="sm" /> Transaction history</h3>
        {txns.length === 0 ? (
          <EmptyState title="No transactions yet" body="Complete a task or video to earn your first Taka." />
        ) : (
          txns.map((t) => {
            const neg = NEGATIVE_TYPES.has(t.type)
            const amt = Number(t.amount)
            return (
              <div key={t.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">{t.type.replace(/_/g, ' ')}</div>
                  <div className="list-row-sub">
                    {formatDate(t.created_at)}
                    {t.reference_id ? ` · ${t.reference_id}` : ''}
                  </div>
                </div>
                <span className={`list-row-amount ${neg ? 'amount-neg' : 'amount-pos'}`}>
                  {neg ? '−' : '+'}
                  {formatTaka(amt)}
                </span>
              </div>
            )
          })
        )}
        <p className="small mt">
          <Link to="/transactions">View all transactions →</Link>
        </p>
      </Card>
    </div>
  )
}
