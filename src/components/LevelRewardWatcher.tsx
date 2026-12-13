// LevelRewardWatcher — sequential level rewards with celebration.
// Checks on mount, every 15s, on focus/visibility/online. The server RPC
// (0022) pays ONLY the lowest unclaimed level whose earning threshold is
// reached, so levels complete strictly in order — first Starter, then
// Bronze, and so on. Each completion pops a confetti "Level Up!" modal;
// closing it immediately checks for the next level.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Gift, PartyPopper } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { claimLevelRewards, type ClaimedLevel } from '../lib/levels'
import { LevelIcon } from './LevelIcon'
import { formatTaka } from './ui'

const CONFETTI_COLORS = ['#f5c542', '#1d2b53', '#22c55e', '#3b82f6', '#ef4444', '#a855f7']

export function LevelRewardWatcher() {
  const { user, isAdmin } = useAuth()
  const [celebration, setCelebration] = useState<ClaimedLevel | null>(null)
  const busyRef = useRef(false)
  const openRef = useRef(false)
  openRef.current = celebration !== null

  const check = useCallback(async () => {
    if (!user || isAdmin || busyRef.current || openRef.current) return
    busyRef.current = true
    try {
      const claimed = await claimLevelRewards()
      if (claimed.length > 0) {
        setCelebration(claimed[0])
        window.dispatchEvent(new Event('tazup:level-claimed'))
      }
    } finally {
      busyRef.current = false
    }
  }, [user, isAdmin])

  useEffect(() => {
    if (!user || isAdmin) return
    void check()
    const timer = window.setInterval(() => void check(), 15000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
    }
  }, [user, isAdmin, check])

  if (!celebration) return null

  const close = () => {
    setCelebration(null)
    openRef.current = false
    // Next level in sequence may already be reached — celebrate it next.
    window.setTimeout(() => void check(), 350)
  }

  return (
    <div className="levelup-backdrop" role="dialog" aria-modal="true" aria-label="Level up">
      <div className="levelup-confetti" aria-hidden="true">
        {Array.from({ length: 42 }).map((_, i) => (
          <span
            key={i}
            style={{
              left: `${(i * 37) % 100}%`,
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              animationDelay: `${(i % 14) * 0.12}s`,
              animationDuration: `${2.2 + (i % 5) * 0.35}s`,
            }}
          />
        ))}
      </div>
      <div className="levelup-card">
        <div className="levelup-icon">
          <LevelIcon value={celebration.emoji} size={84} />
        </div>
        <h2 className="h-ico h-ico-center"><PartyPopper size={24} className="inline-ico" /> Level Up!</h2>
        <p className="levelup-level">{celebration.level} level complete</p>
        {celebration.reward > 0 ? (
          <p className="levelup-reward">+{formatTaka(celebration.reward)}</p>
        ) : null}
        <p className="levelup-sub">Reward added to your Earning balance</p>
        <button type="button" className="levelup-btn" onClick={close}>
          <Gift size={17} className="inline-ico" /> Collect
        </button>
      </div>
    </div>
  )
}
