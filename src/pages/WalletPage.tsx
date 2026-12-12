// ---------------------------------------------------------------------------
// WalletPage — balance card + recent transaction history (latest 20).
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { fetchWallet } from '../lib/data'
import type { Wallet, WalletTransaction } from '../lib/types'
import { Button, Card, EmptyState, formatDate, formatTaka, PageHead, Spinner } from '../components/ui'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee'])

export function WalletPage() {
  const { user, mode } = useAuth()
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [txns, setTxns] = useState<WalletTransaction[]>([])
  const [loading, setLoading] = useState(true)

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
  }, [user?.id])

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Wallet" sub="Your balance and recent activity." />

      <div className="hero-strip">
        <span className="png-tile png-tile-md">
          <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-wallet.png" alt="Wallet with gold coins" />
        </span>
        <div className="hero-strip-info">
          <h2>👛 Your wallet</h2>
          <p>{mode === 'publisher' ? 'Deposit Taka to boost your links & videos 🚀' : 'Your Taka, safe and ready to withdraw 💸'}</p>
        </div>
      </div>

      <div className="balance-card">
        <div className="balance-head">
          <div>
            <div className="balance-label">💰 Available balance</div>
            <div className="balance-value">{formatTaka(wallet?.balance ?? 0)}</div>
          </div>
          <span className="png-tile png-tile-md">
            <img src="https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/3d-wallet.png" alt="Wallet with gold coins" />
          </span>
        </div>
        <div className="balance-sub">
          Earned {formatTaka(wallet?.total_earned ?? 0)} · Withdrawn {formatTaka(wallet?.total_withdrawn ?? 0)}
        </div>
      </div>

      <div className="quick-actions mt quick-actions-single">
        {mode === 'publisher' ? (
          <Link to="/deposit">
            <Button tone="gold" block>
              Deposit
            </Button>
          </Link>
        ) : (
          <Link to="/withdraw">
            <Button tone="navy" block>
              Withdraw
            </Button>
          </Link>
        )}
      </div>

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
