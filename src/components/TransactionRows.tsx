// TransactionRows — human-readable wallet history (William 2026-12-14).
// reference_id holds a campaign/task UUID for boost rows: NEVER show the
// UUID. Resolve it to the task/campaign title + platform instead.
// Deposit rows keep their TrxID (that is the payment reference users need).
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { WalletTransaction } from '../lib/types'
import { formatDate, formatDepositTaka, formatTaka } from './ui'

const NEGATIVE_TYPES = new Set(['withdrawal', 'boost_fund', 'video_post_fee', 'verification_fee'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface RefInfo { title: string; platform?: string }

const TYPE_LABEL: Record<string, string> = {
  earn: 'Earning',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  refund: 'Refund',
  adjustment: 'Adjustment',
  boost_fund: 'Boost',
  boost_claim: 'Earning',
  boost_refund: 'Campaign refund',
  video_post_fee: 'Video post fee',
  verification_fee: 'Verification fee',
  referral_commission: 'Referral commission',
}

function useRefInfo(txns: WalletTransaction[]) {
  const [refs, setRefs] = useState<Record<string, RefInfo>>({})
  const key = txns.map((t) => t.reference_id ?? '').join(',')
  useEffect(() => {
    const ids = [...new Set(txns.map((t) => t.reference_id).filter((r): r is string => !!r && UUID_RE.test(r)))]
    if (!ids.length) return
    let cancelled = false
    ;(async () => {
      const [camp, task, boost] = await Promise.all([
        supabase.from('video_campaigns').select('id,title,platform').in('id', ids),
        supabase.from('tasks').select('id,title,platform').in('id', ids),
        supabase.from('boosts').select('id,title,platform').in('id', ids),
      ])
      if (cancelled) return
      const map: Record<string, RefInfo> = {}
      for (const rows of [camp.data, task.data, boost.data]) {
        for (const r of (rows ?? []) as { id: string; title: string; platform?: string }[]) {
          if (!map[r.id]) map[r.id] = { title: r.title, platform: r.platform }
        }
      }
      setRefs(map)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return refs
}

export function TransactionRows({ txns }: { txns: WalletTransaction[] }) {
  const refs = useRefInfo(txns)
  return (
    <>
      {txns.map((t) => {
        const neg = NEGATIVE_TYPES.has(t.type) || Number(t.amount) < 0
        const amt = Math.abs(Number(t.amount))
        const ref = t.reference_id && UUID_RE.test(t.reference_id) ? refs[t.reference_id] : undefined
        const label = TYPE_LABEL[t.type] ?? t.type.replace(/_/g, ' ')
        // Title: task/campaign name when resolved; else a clean type label.
        const title = ref ? ref.title : label
        const parts = [formatDate(t.created_at)]
        if (ref) parts.push(ref.platform ? `${ref.platform} · ${label}` : label)
        else if (t.type === 'deposit' && t.reference_id && !UUID_RE.test(t.reference_id)) parts.push(t.reference_id)
        else if (t.reference_id === 'profile-verification') parts.push('Profile verification')
        else if (t.reference_id?.startsWith('level:') || t.id.startsWith('level-reward-')) parts.push('Level reward')
        else if (t.reference_id?.startsWith('admin:')) parts.push('Balance adjustment')
        else if (t.type === 'referral_commission') parts.push('From your referral')
        return (
          <div key={t.id} className="list-row">
            <div className="list-row-main">
              <div className="list-row-title">{title}</div>
              <div className="list-row-sub">{parts.join(' · ')}</div>
            </div>
            <span className={`list-row-amount ${neg ? 'amount-neg' : 'amount-pos'}`}>
              {neg ? '−' : '+'}{t.type === 'deposit' ? formatDepositTaka(amt) : formatTaka(amt)}
            </span>
          </div>
        )
      })}
    </>
  )
}
