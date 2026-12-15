// ---------------------------------------------------------------------------
// TransactionsPage — full wallet transaction list (latest 100) with a
// type filter.
// ---------------------------------------------------------------------------
import { useLiveTick } from '../lib/liveSync'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { TransactionType, WalletTransaction } from '../lib/types'
import { Card, EmptyState, PageHead, Spinner } from '../components/ui'
import { TransactionRows } from '../components/TransactionRows'

const FILTERS: { key: 'all' | TransactionType; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'earn', label: 'Earn' },
  { key: 'deposit', label: 'Deposit' },
  { key: 'withdrawal', label: 'Withdrawal' },
  { key: 'refund', label: 'Refund' },
  { key: 'adjustment', label: 'Adjustment' },
  { key: 'boost_fund', label: 'Boost fund' },
  { key: 'boost_claim', label: 'Boost claim' },
  { key: 'boost_refund', label: 'Campaign refund' },
  { key: 'video_post_fee', label: 'Video post fee' },
  { key: 'verification_fee', label: 'Verification fee' },
]

export function TransactionsPage() {
  const { user } = useAuth()
  const [txns, setTxns] = useState<WalletTransaction[]>([])
  const [filter, setFilter] = useState<'all' | TransactionType>('all')
  const [loading, setLoading] = useState(true)

  const liveTick = useLiveTick()
  useEffect(() => {
    if (!user) return
    let cancelled = false
    ;(async () => {
      const { data } = await supabase
        .from('wallet_transactions')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100)
      if (cancelled) return
      setTxns((data ?? []) as WalletTransaction[])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [user?.id, liveTick])

  if (loading) return <Spinner />

  const shown = filter === 'all' ? txns : txns.filter((t) => t.type === filter)

  return (
    <div className="page">
      <PageHead title="Transactions" sub="Every balance change on your account." />

      <div className="tabs">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`tab${filter === f.key ? ' active' : ''}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <Card>
        {shown.length === 0 ? (
          <EmptyState
            title={filter === 'all' ? 'No transactions yet' : `No ${filter.replace(/_/g, ' ')} transactions`}
            body="Complete a task or video to earn your first Taka."
          />
        ) : (
          <TransactionRows txns={shown} />
        )}
      </Card>
    </div>
  )
}
