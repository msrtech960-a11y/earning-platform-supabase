// ---------------------------------------------------------------------------
// WalletPage — ONE wallet page with Deposit | Withdraw tabs at the top.
// UI/navigation only: the existing DepositPage / WithdrawPage components are
// embedded unchanged inside the tabs (deposit verification flow untouched).
// Worker mode: Withdraw tab active, Deposit locked with a switch note.
// Publisher mode: Deposit tab active, Withdraw locked with a switch note.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, Lock } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import { useLiveTick } from '../lib/liveSync'
import type { Wallet, WalletTransaction } from '../lib/types'
import { Card, EmptyState, formatDate, formatTaka, PageHead, Spinner } from '../components/ui'
import { DepositPage } from './DepositPage'
import { WithdrawPage } from './WithdrawPage'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee', 'verification_fee'])

type WalletTab = 'deposit' | 'withdraw'

export function WalletPage() {
  const { user, mode } = useAuth()
  const [params, setParams] = useSearchParams()
  const publisher = mode === 'publisher'
  const allowed: WalletTab = publisher ? 'deposit' : 'withdraw'
  const requested = params.get('tab')
  const [tab, setTab] = useState<WalletTab>(
    requested === 'deposit' || requested === 'withdraw' ? requested : allowed,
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

  const locked = tab !== allowed

  return (
    <div className="page">
      <PageHead title="Wallet" sub="Deposit, withdraw and your balance — all in one place." />

      {/* Both balances, both modes (William 2026-12-13):
          Earning = withdraw only, cannot boost.
          Deposit/Boosting = boost + verify, cannot withdraw. */}
      <div className="dual-balance">
        <div className={`dual-balance-card earning${!publisher ? ' is-current' : ''}`}>
          <div className="balance-label">💰 Earning balance</div>
          <div className="dual-balance-value">{formatTaka(wallet?.balance ?? 0)}</div>
          <div className="dual-balance-note">
            Task/video earnings · Withdraw only · Cannot boost
          </div>
        </div>
        <div className={`dual-balance-card boosting${publisher ? ' is-current' : ''}`}>
          <div className="balance-label">📣 Deposit / Boosting balance</div>
          <div className="dual-balance-value">{formatTaka(wallet?.publisher_balance ?? 0)}</div>
          <div className="dual-balance-note">
            Deposits land here · Boost + Verify · Cannot withdraw
          </div>
        </div>
      </div>
      <p className="small muted dual-balance-sub">
        Earned {formatTaka(wallet?.total_earned ?? 0)} · Withdrawn {formatTaka(wallet?.total_withdrawn ?? 0)}
        {' '}· You are in {publisher ? 'Publisher' : 'Worker'} mode — switch anytime from Account.
      </p>

      {/* ---- Deposit | Withdraw tabs ---- */}
      <div className="wallet-tabs" role="tablist" aria-label="Wallet actions">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'deposit'}
          className={`wallet-tab${tab === 'deposit' ? ' wallet-tab-active' : ''}`}
          onClick={() => pick('deposit')}
        >
          <ArrowDownToLine size={18} /> Deposit
          {allowed !== 'deposit' ? <Lock size={14} className="wallet-tab-lock" /> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'withdraw'}
          className={`wallet-tab${tab === 'withdraw' ? ' wallet-tab-active' : ''}`}
          onClick={() => pick('withdraw')}
        >
          <ArrowUpFromLine size={18} /> Withdraw
          {allowed !== 'withdraw' ? <Lock size={14} className="wallet-tab-lock" /> : null}
        </button>
      </div>

      {locked ? (
        <Card>
          <div className="wallet-locked">
            <span className="wallet-locked-icon">
              <Lock size={22} />
            </span>
            <h3>{tab === 'deposit' ? 'Deposit is for Publishers' : 'Withdraw is for Workers'}</h3>
            <p className="small muted">
              {tab === 'deposit'
                ? 'You are in Worker mode. Switch to Publisher mode from your Account to deposit Taka and boost your links & videos.'
                : 'You are in Publisher mode. Switch to Worker mode from your Account to withdraw your earnings.'}
            </p>
            <Link to="/account" className="wallet-locked-link">
              Go to Account to switch →
            </Link>
          </div>
        </Card>
      ) : (
        <div className="wallet-embed">{tab === 'deposit' ? <DepositPage /> : <WithdrawPage />}</div>
      )}

      <Card>
        <h3>🧾 Transaction history</h3>
        {txns.length === 0 ? (
          <EmptyState title="📭 No transactions yet" body="Complete a task or video to earn your first Taka." />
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
