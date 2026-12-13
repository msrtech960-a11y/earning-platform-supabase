// LevelIcon — generated-style winning/trophy SVG icons for member levels.
// Icon key is stored in the level's `emoji` column as `icon:<key>`;
// plain emoji values still render as emoji (backward compatible).
import { useId } from 'react'

export const LEVEL_ICON_KEYS = [
  'sprout', 'bronze-medal', 'silver-medal', 'gold-medal', 'trophy',
  'gem', 'crown', 'shield', 'star', 'rocket', 'flame', 'laurel',
  'champion', 'royal',
] as const
export type LevelIconKey = (typeof LEVEL_ICON_KEYS)[number]

export function isLevelIcon(value: string): boolean {
  return value.startsWith('icon:')
}
export function levelIconKey(value: string): LevelIconKey {
  const k = value.replace('icon:', '') as LevelIconKey
  return (LEVEL_ICON_KEYS as readonly string[]).includes(k) ? k : 'trophy'
}

const PALETTES: Record<LevelIconKey, [string, string, string]> = {
  sprout: ['#7ee787', '#22c55e', '#15803d'],
  'bronze-medal': ['#f0b27a', '#cd7f32', '#8c4a12'],
  'silver-medal': ['#f1f5f9', '#cbd5e1', '#64748b'],
  'gold-medal': ['#ffe08a', '#f5c542', '#b8860b'],
  trophy: ['#ffe08a', '#f5c542', '#d99a06'],
  gem: ['#a5f3fc', '#38bdf8', '#0369a1'],
  crown: ['#ffe08a', '#f59e0b', '#b45309'],
  shield: ['#93c5fd', '#3b82f6', '#1d4ed8'],
  star: ['#fef08a', '#facc15', '#ca8a04'],
  rocket: ['#fda4af', '#f43f5e', '#9f1239'],
  flame: ['#fdba74', '#f97316', '#c2410c'],
  laurel: ['#bbf7d0', '#4ade80', '#166534'],
  champion: ['#fde68a', '#f59e0b', '#92400e'],
  royal: ['#e9d5ff', '#a855f7', '#6b21a8'],
}

function Glyph({ k, fill, dark }: { k: LevelIconKey; fill: string; dark: string }) {
  switch (k) {
    case 'sprout':
      return (<g><path d="M32 54v-16" stroke={dark} strokeWidth="4" strokeLinecap="round" /><path d="M32 38C32 28 24 22 14 22c0 10 6 16 18 16Z" fill={fill} /><path d="M32 34c0-10 8-16 18-16 0 10-6 16-18 16Z" fill={fill} opacity=".75" /></g>)
    case 'bronze-medal': case 'silver-medal': case 'gold-medal':
      return (<g><path d="M24 6l8 16 8-16h9L38 30H26L15 6Z" fill="#1d2b53" opacity=".85" /><circle cx="32" cy="42" r="17" fill={fill} stroke={dark} strokeWidth="2.5" /><circle cx="32" cy="42" r="11.5" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" /><path d="m32 35 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7Z" fill="#fff" fillOpacity=".9" /></g>)
    case 'trophy': case 'champion':
      return (<g><path d="M18 10h28v10a14 14 0 0 1-28 0Z" fill={fill} stroke={dark} strokeWidth="2" /><path d="M18 14H9a9 9 0 0 0 11 9M46 14h9a9 9 0 0 1-11 9" fill="none" stroke={dark} strokeWidth="4" strokeLinecap="round" /><path d="M32 34v8M22 52h20M26 42h12l2 10H24Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" /><path d="m32 15 1.8 3.8 4.2.6-3 3 .7 4.1L32 24.6l-3.7 1.9.7-4.1-3-3 4.2-.6Z" fill="#fff" fillOpacity=".92" /></g>)
    case 'gem':
      return (<g><path d="M14 22 24 10h16l10 12-18 32Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" /><path d="M14 22h36M24 10l8 12 8-12M32 22v32" fill="none" stroke="#fff" strokeOpacity=".65" strokeWidth="2" /></g>)
    case 'crown': case 'royal':
      return (<g><path d="M8 44 12 18l13 12 7-18 7 18 13-12 4 26Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" /><rect x="10" y="46" width="44" height="7" rx="3" fill={dark} /><circle cx="12" cy="15" r="4" fill={fill} /><circle cx="32" cy="9" r="4.5" fill={fill} /><circle cx="52" cy="15" r="4" fill={fill} /><circle cx="32" cy="36" r="4" fill="#fff" fillOpacity=".9" /></g>)
    case 'shield':
      return (<g><path d="M32 6 52 13v16c0 14-8 24-20 29C20 53 12 43 12 29V13Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" /><path d="m22 31 7 7 13-14" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></g>)
    case 'star':
      return (<path d="m32 6 7.6 16.4L57 24.6l-12.8 12 3.4 17.4L32 45.4 16.4 54l3.4-17.4L7 24.6l17.4-2.2Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" />)
    case 'rocket':
      return (<g><path d="M32 4c9 7 13 17 12 30l-12 10-12-10C19 21 23 11 32 4Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" /><circle cx="32" cy="24" r="6" fill="#fff" /><path d="M20 34 10 46l11-2M44 34l10 12-11-2" fill={dark} /><path d="M27 48c1 6 3 9 5 12 2-3 4-6 5-12Z" fill="#f59e0b" /></g>)
    case 'flame':
      return (<path d="M32 4c3 12 16 17 16 31a16 16 0 1 1-32 0c0-8 5-13 9-18 1 5 3 8 6 10-1-8 0-16 1-23Z" fill={fill} stroke={dark} strokeWidth="2" strokeLinejoin="round" />)
    case 'laurel':
      return (<g fill={fill} stroke={dark} strokeWidth="1.6"><path d="M20 52C10 42 8 26 14 10c8 8 10 18 6 28Z" /><path d="M44 52c10-10 12-26 6-42-8 8-10 18-6 28Z" /><path d="m32 22 2.4 5 5.6.8-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.6-.8Z" fill="#f5c542" stroke="#b8860b" /></g>)
  }
}

export function LevelIcon({ value, size = 40, className }: { value: string; size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (!isLevelIcon(value)) {
    return <span className={className} style={{ fontSize: size * 0.8, lineHeight: 1 }} aria-hidden="true">{value}</span>
  }
  const k = levelIconKey(value)
  const [light, mid, dark] = PALETTES[k]
  const gid = `lv-${uid}`
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`${k} level icon`}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={light} />
          <stop offset="55%" stopColor={mid} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`${gid}-glow`} cx="50%" cy="38%" r="65%">
          <stop offset="0%" stopColor={mid} stopOpacity=".28" />
          <stop offset="100%" stopColor={mid} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill={`url(#${gid}-glow)`} />
      <Glyph k={k} fill={`url(#${gid})`} dark={dark} />
      <ellipse cx="24" cy="16" rx="12" ry="6" fill="#fff" opacity=".22" transform="rotate(-18 24 16)" />
    </svg>
  )
}
