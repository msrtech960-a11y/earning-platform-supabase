// GamePage — Spin & Win Stars (Worker only, William 2026-12-15).
// Fun game: spin the wheel, collect STARS only — no Taka, no balance
// change ever. After each spin the user taps Claim, which shows a
// rewarded ad in the app (web: claim directly), then stars are added.
// Stars/streak/spins are kept on the device (localStorage per user).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Flame, Gamepad2, Gift, RotateCw, Sparkles, Star, Trophy } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { isNativeApp, showRewardedAd } from '../services/admob.service'
import { Icon3D } from '../components/ui'

interface Segment { label: string; stars: number; color: string; weight: number; jackpot?: boolean; bonus?: boolean }
const SEGMENTS: Segment[] = [
  { label: '50', stars: 50, color: '#f5c542', weight: 14 },
  { label: 'Try again', stars: 0, color: '#33417a', weight: 16 },
  { label: '10', stars: 10, color: '#22c55e', weight: 20 },
  { label: 'Mystery', stars: 75, color: '#a855f7', weight: 8 },
  { label: '5', stars: 5, color: '#0ea5e9', weight: 20 },
  { label: 'JACKPOT', stars: 500, color: '#ef4444', weight: 2, jackpot: true },
  { label: '20', stars: 20, color: '#f97316', weight: 14 },
  { label: 'Bonus', stars: 30, color: '#ec4899', weight: 6, bonus: true },
]
const SEG = 360 / SEGMENTS.length

interface Save { stars: number; spins: number; streak: number; best: number; day: string; todaySpins: number }
const todayKey = () => new Date().toISOString().slice(0, 10)

function pickSegment(): number {
  const total = SEGMENTS.reduce((n, s) => n + s.weight, 0)
  let r = Math.random() * total
  for (let i = 0; i < SEGMENTS.length; i++) { r -= SEGMENTS[i].weight; if (r <= 0) return i }
  return 0
}

export function GamePage() {
  const { user, mode } = useAuth()
  const navigate = useNavigate()
  const storageKey = `tazup-spin-${user?.id ?? 'guest'}`
  const [save, setSave] = useState<Save>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) { const s = JSON.parse(raw) as Save; if (s.day !== todayKey()) { s.day = todayKey(); s.todaySpins = 0 } return s }
    } catch { /* fresh */ }
    return { stars: 0, spins: 0, streak: 0, best: 0, day: todayKey(), todaySpins: 0 }
  })
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<Segment | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [confetti, setConfetti] = useState(0)
  const tickRef = useRef<number | null>(null)

  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(save)) } catch { /* ignore */ } }, [save, storageKey])
  // Desktop/computer web: game is mobile/app only — bounce to Home.
  const [isDesktopWeb, setIsDesktopWeb] = useState(() => !isNativeApp() && window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = () => setIsDesktopWeb(!isNativeApp() && mq.matches)
    onChange(); mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  useEffect(() => { if (isDesktopWeb) navigate('/home', { replace: true }) }, [isDesktopWeb, navigate])
  useEffect(() => () => { if (tickRef.current) window.clearInterval(tickRef.current) }, [])

  const wheelBg = useMemo(() => {
    const stops = SEGMENTS.map((s, i) => `${s.color} ${i * SEG}deg ${(i + 1) * SEG}deg`).join(', ')
    return `conic-gradient(from ${-SEG / 2}deg, ${stops})`
  }, [])

  const level = Math.floor(save.stars / 1000) + 1
  const levelProgress = (save.stars % 1000) / 10

  if (isDesktopWeb) return null

  if (mode === 'publisher') {
    return (
      <div className="page">
        <div className="game-locked">
          <Icon3D icon={Gamepad2} tone="violet" size="lg" />
          <h3>Spin game is for Workers</h3>
          <p className="small muted">Switch to Worker mode from Account to play.</p>
          <button type="button" className="game-spin-btn" onClick={() => navigate('/account')}>Go to Account</button>
        </div>
      </div>
    )
  }

  const spin = () => {
    if (spinning || result) return
    const idx = pickSegment()
    const seg = SEGMENTS[idx]
    // Land segment idx under the top pointer, with a random offset inside it
    // (near the edge sometimes — near-miss excitement).
    const offset = (Math.random() - 0.5) * (SEG - 8)
    const targetMod = ((360 - idx * SEG + offset) % 360 + 360) % 360
    const currentMod = ((rotation % 360) + 360) % 360
    const delta = ((targetMod - currentMod) + 360) % 360
    setSpinning(true)
    try { navigator.vibrate?.(30) } catch { /* ignore */ }
    tickRef.current = window.setInterval(() => { try { navigator.vibrate?.(8) } catch { /* ignore */ } }, 220)
    setRotation(rotation + 360 * 6 + delta)
    window.setTimeout(() => {
      if (tickRef.current) window.clearInterval(tickRef.current)
      setSpinning(false)
      setResult(seg)
      if (seg.stars > 0) setConfetti((c) => c + 1)
      try { navigator.vibrate?.(seg.jackpot ? [80, 60, 120] : 60) } catch { /* ignore */ }
    }, 5200)
  }

  const claim = async () => {
    if (!result || claiming) return
    setClaiming(true)
    // Ad after spin: rewarded ad in the app; never blocks the claim.
    if (isNativeApp()) { try { await showRewardedAd() } catch { /* ignore */ } }
    const seg = result
    setSave((s) => ({
      stars: s.stars + seg.stars,
      spins: s.spins + 1,
      streak: seg.stars > 0 ? s.streak + 1 : 0,
      best: Math.max(s.best, seg.stars),
      day: todayKey(),
      todaySpins: (s.day === todayKey() ? s.todaySpins : 0) + 1,
    }))
    setResult(null)
    setClaiming(false)
  }

  return (
    <div className="page game-page">
      <button type="button" className="game-back" onClick={() => navigate('/home')}><ArrowLeft size={17} /> Home</button>

      <div className="game-hero">
        <span className="game-hero-badge"><Sparkles size={14} /> Spin &amp; Win Stars</span>
        <h2>Spin the wheel!</h2>
        <p>Collect stars, build your streak, hit the JACKPOT.</p>
        <div className="game-stats">
          <div><Star size={15} /><strong>{save.stars.toLocaleString()}</strong><span>Stars</span></div>
          <div><Flame size={15} /><strong>{save.streak}</strong><span>Streak</span></div>
          <div><RotateCw size={15} /><strong>{save.todaySpins}</strong><span>Today</span></div>
          <div><Trophy size={15} /><strong>{save.best}</strong><span>Best</span></div>
        </div>
        <div className="game-level">
          <span>Level {level}</span>
          <span className="game-level-bar"><span style={{ width: `${levelProgress}%` }} /></span>
          <span>{1000 - (save.stars % 1000)} to Level {level + 1}</span>
        </div>
      </div>

      <div className="game-wheel-wrap">
        <div className="game-pointer" />
        <div
          className="game-wheel"
          style={{ background: wheelBg, transform: `rotate(${rotation}deg)`, transition: spinning ? 'transform 5.2s cubic-bezier(.12,.8,.08,1)' : 'none' }}
        >
          {SEGMENTS.map((s, i) => (
            <span key={i} className="game-seg-label" style={{ transform: `rotate(${i * SEG}deg) translateY(-118px)` }}>
              {s.stars > 0 && !s.jackpot && !s.bonus && s.label !== 'Mystery' ? `${s.label}` : s.label}
              {s.stars > 0 ? <small><Star size={11} /></small> : null}
            </span>
          ))}
          <span className="game-wheel-hub"><Gamepad2 size={30} /></span>
        </div>
        {confetti > 0 && result && result.stars > 0 ? (
          <div key={confetti} className="game-confetti" aria-hidden="true">
            {Array.from({ length: 36 }).map((_, i) => (
              <span key={i} style={{
                left: `${(i * 37) % 100}%`,
                background: ['#f5c542', '#22c55e', '#ec4899', '#0ea5e9', '#a855f7'][i % 5],
                animationDelay: `${(i % 9) * 0.07}s`,
              }} />
            ))}
          </div>
        ) : null}
      </div>

      {result ? (
        <div className={`game-result ${result.jackpot ? 'jackpot' : ''}`}>
          {result.stars > 0 ? (
            <>
              <span className="game-result-icon"><Gift size={26} /></span>
              <strong>{result.jackpot ? 'JACKPOT! ' : ''}+{result.stars} Stars</strong>
              <p>{result.jackpot ? 'Amazing luck!' : result.bonus ? 'Bonus stars!' : 'Nice spin!'} Claim to add them.</p>
            </>
          ) : (
            <>
              <span className="game-result-icon"><RotateCw size={26} /></span>
              <strong>So close!</strong>
              <p>The JACKPOT was right there. Spin again!</p>
            </>
          )}
          <button type="button" className="game-spin-btn claim" disabled={claiming} onClick={() => void claim()}>
            {claiming ? 'Loading…' : result.stars > 0 ? `Claim ${result.stars} Stars` : 'Spin again'}
          </button>
        </div>
      ) : (
        <button type="button" className="game-spin-btn" disabled={spinning} onClick={spin}>
          {spinning ? 'Spinning…' : 'SPIN NOW'}
        </button>
      )}

      <p className="game-note">Stars are for fun and levels only — no Taka.</p>
    </div>
  )
}
