// ---------------------------------------------------------------------------
// Shared UI primitives — navy/gold professional 3D design (matches the
// live Firebase app). Keep class names stable: pages use them directly.
// ---------------------------------------------------------------------------
import { useState } from 'react'
import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { BadgeCheck, CircleAlert, Inbox, Info, Trash2, TriangleAlert, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Profile } from '../lib/types'
import { LevelIcon } from './LevelIcon'
import { formatDepositMoney, formatMoney } from '../lib/currency'

export type IconTone = 'navy' | 'gold' | 'green' | 'red' | 'blue' | 'grey' | 'violet' | 'rose' | 'teal' | 'amber'

/**
 * Icon3D — a Lucide icon inside a raised 3D tile: layered gradient,
 * bright top edge, deep bottom shadow, and a drop shadow under the
 * icon itself so the glyph looks lifted off the tile. Tones match the
 * site palette. Sizes: sm (32px tile) / md (44px) / lg (56px).
 */
export function Icon3D({
  icon: Icon,
  tone = 'navy',
  size = 'md',
  className = '',
}: {
  icon: LucideIcon
  tone?: IconTone
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  return (
    <span className={`ico-3d ico-3d-${tone} ico-3d-${size} ${className}`.trim()} aria-hidden="true">
      <Icon strokeWidth={2.2} />
    </span>
  )
}

export function formatTaka(n: number | string | null | undefined): string {
  const v = typeof n === 'string' ? Number(n) : (n ?? 0)
  const num = Number.isFinite(v) ? v : 0
  // 3-decimal Taka (0.555 Tk) or USD-converted display when the user
  // switched currency in Account — see lib/currency.ts. Display only;
  // the real amount is always Taka.
  return formatMoney(num)
}

/** Deposit amounts only: 500 Tk / 450.5 Tk, never 500.000 Tk. */
export function formatDepositTaka(n: number | string | null | undefined): string {
  const v = typeof n === 'string' ? Number(n) : (n ?? 0)
  return formatDepositMoney(Number.isFinite(v) ? v : 0)
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'gold' | 'navy' | 'ghost' | 'danger' | 'green'
  block?: boolean
}

export function Button({ tone = 'gold', block, className = '', ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`btn btn-${tone}${block ? ' btn-block' : ''} ${className}`.trim()}
      {...rest}
    />
  )
}

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={`card-3d ${className}`.trim()} style={style}>{children}</div>
}

export function PageHead({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {sub ? <p>{sub}</p> : null}
    </div>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="input" {...props} />
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className="input" rows={4} {...props} />
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className="input" {...props} />
}

type BadgeTone = 'gold' | 'green' | 'red' | 'blue' | 'grey' | 'navy'

export function Badge({ tone = 'grey', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}

/** Currency badge for gateway methods: gold "$ USD" / green "৳ BDT". */
export function CurrencyBadge({ currency }: { currency: 'BDT' | 'USD' }) {
  return currency === 'USD' ? <Badge tone="gold">$ USD</Badge> : <Badge tone="green">৳ BDT</Badge>
}

export function statusBadge(status: string): ReactNode {
  const s = status.toLowerCase()
  if (s === 'approved' || s === 'active' || s === 'paid' || s === 'completed' || s === 'resolved' || s === 'verified')
    return <Badge tone="green">{status}</Badge>
  if (s === 'pending' || s === 'open' || s === 'in_progress' || s === 'draft')
    return <Badge tone="gold">{status}</Badge>
  if (s === 'rejected' || s === 'banned' || s === 'cancelled' || s === 'suspended')
    return <Badge tone="red">{status}</Badge>
  return <Badge tone="grey">{status}</Badge>
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon3D icon={Inbox} tone="violet" size="md" /></div>
      <div className="empty-title">{title}</div>
      {body ? <p className="empty-body">{body}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ small }: { small?: boolean }) {
  return <div className={small ? 'spinner spinner-sm' : 'spinner'} aria-label="Loading" />
}

const NOTICE_META = {
  info: { icon: Info, tile: 'blue' as IconTone },
  warn: { icon: TriangleAlert, tile: 'amber' as IconTone },
  error: { icon: CircleAlert, tile: 'red' as IconTone },
  ok: { icon: BadgeCheck, tile: 'green' as IconTone },
}

/** Premium toast-style notice: gradient icon tile, glass card, spring-in
 *  animation, shine sweep. Used for every message in the app. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  const meta = NOTICE_META[tone]
  return (
    <div className={`notice notice-premium notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon3D icon={meta.icon} tone={meta.tile} size="sm" className="notice-tile" />
      <span className="notice-body">{children}</span>
      <span className="notice-shine" aria-hidden="true" />
    </div>
  )
}

export function StatCard({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon?: ReactNode }) {
  return (
    <div className="stat-card">
      {icon ? <div className="stat-icon">{icon}</div> : null}
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Profiles: verified badge, emoji avatar, member levels.
// ---------------------------------------------------------------------------

/** True when the profile should show the blue verified badge:
 *  admin-granted (profiles.is_verified, migration 0007) or staff role. */
export function isVerifiedProfile(profile: Profile | null | undefined): boolean {
  if (!profile) return false
  return profile.is_verified === true || profile.role === 'admin' || profile.role === 'super_admin'
}

/** Blue verified seal with a white check, like social platforms use. */
export function VerifiedBadge({ size = 18 }: { size?: number }) {
  return (
    <svg
      className="verified-badge"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label="Verified"
    >
      <title>Verified</title>
      <path
        fill="#1d9bf0"
        d="M12 1.6l2.4 2 3.1-.6 1.1 3 3 1.1-.6 3.1 2 2.4-2 2.4.6 3.1-3 1.1-1.1 3-3.1-.6-2.4 2-2.4-2-3.1.6-1.1-3-3-1.1.6-3.1-2-2.4 2-2.4L3.4 7l3-1.1 1.1-3 3.1.6z"
      />
      <path
        fill="#fff"
        d="M10.7 15.9l-3.1-3.1 1.5-1.5 1.6 1.6 4.5-4.5 1.5 1.5z"
      />
    </svg>
  )
}

function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'U'
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase()
}

/** Default profile picture shown until the user picks their own. */
export const DEFAULT_AVATAR_URL = '/img/3d-avatar.png'

/**
 * Circular profile avatar with a gold ring. Always a PICTURE: the user's
 * chosen avatar image, or the default 3D avatar picture when they have
 * not picked one yet. Initials appear only as a last resort if the image
 * fails to load. A small verified badge overlaps the bottom-right when
 * verified.
 */
export function Avatar({
  name,
  imageUrl,
  size = 'md',
  verified = false,
}: {
  name?: string | null
  imageUrl?: string | null
  size?: 'sm' | 'md' | 'lg' | 'xl'
  verified?: boolean
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const src = imageUrl || DEFAULT_AVATAR_URL
  return (
    <span className={`avatar avatar-${size} avatar-has-img`} aria-hidden="true">
      {!imgFailed ? (
        <img
          className="avatar-img"
          src={src}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="avatar-face">{initialsOf(name)}</span>
      )}
      {verified ? (
        <span className="avatar-badge">
          <VerifiedBadge size={size === 'sm' ? 14 : size === 'md' ? 16 : 20} />
        </span>
      ) : null}
    </span>
  )
}

export interface MemberLevel {
  name: string
  emoji: string
  min: number
  next: { name: string; emoji: string; min: number } | null
  /** 0..1 progress toward the next level (1 at the top level). */
  progress: number
}

const MEMBER_LEVELS: { name: string; emoji: string; min: number }[] = [
  { name: 'Starter', emoji: 'icon:trophy', min: 0 },
  { name: 'Bronze', emoji: 'icon:bronze-medal', min: 100 },
  { name: 'Silver', emoji: 'icon:silver-medal', min: 500 },
  { name: 'Gold', emoji: 'icon:gold-medal', min: 2000 },
  { name: 'Diamond', emoji: 'icon:gem', min: 10000 },
  { name: 'Legend', emoji: 'icon:crown', min: 50000 },
]

/**
 * Sequential member levels (William 2026-12-13): levels complete strictly
 * in order. The TARGET is the first level not yet claimed — e.g. a new user
 * must first complete Starter (earn its threshold, get its reward) before
 * Bronze becomes the target. Nobody is "already" on a level they have not
 * completed, and no level can be skipped.
 */
export function memberLevel(
  totalEarned: number,
  levels?: { id?: string; name: string; emoji: string; threshold: number; reward?: number }[],
  claimedIds?: string[],
): MemberLevel & {
  reward: number
  nextReward: number
  completed: { name: string; emoji: string; min: number; reward: number } | null
  target: { name: string; emoji: string; min: number; reward: number } | null
  targetIndex: number
  remaining: number
  allDone: boolean
} {
  const list = (levels && levels.length > 0
    ? levels.map((l) => ({ id: l.id ?? '', name: l.name, emoji: l.emoji, min: Number(l.threshold), reward: Number(l.reward ?? 0) }))
    : MEMBER_LEVELS.map((l) => ({ id: '', ...l, reward: 0 }))
  ).sort((a, b) => a.min - b.min)
  const earned = Number.isFinite(totalEarned) ? Math.max(0, totalEarned) : 0
  const claimed = new Set(claimedIds ?? [])
  // First unclaimed level is the target; everything before it is completed.
  let targetIndex = list.findIndex((l) => !claimed.has(l.id))
  if (targetIndex === -1) targetIndex = list.length
  const target = targetIndex < list.length ? list[targetIndex] : null
  const completed = targetIndex > 0 ? list[targetIndex - 1] : null
  const prevMin = completed ? completed.min : 0
  const progress = target
    ? target.min <= prevMin
      ? 1
      : Math.min(1, Math.max(0, (earned - prevMin) / (target.min - prevMin)))
    : 1
  const shown = completed ?? target ?? list[list.length - 1]
  return {
    name: shown.name,
    emoji: shown.emoji,
    min: shown.min,
    next: target ? { name: target.name, emoji: target.emoji, min: target.min } : null,
    progress,
    reward: shown.reward,
    nextReward: target?.reward ?? 0,
    completed,
    target,
    targetIndex,
    remaining: target ? Math.max(0, target.min - earned) : 0,
    allDone: !target,
  }
}

/** Pill showing the member's level. Before the first level is completed it
 *  shows the level being worked on, e.g. "Level 1 · Starter". */
export function LevelChip({ totalEarned, levels, claimedIds }: { totalEarned: number; levels?: { id?: string; name: string; emoji: string; threshold: number; reward?: number }[]; claimedIds?: string[] }) {
  const level = memberLevel(totalEarned, levels, claimedIds)
  return (
    <span className="level-chip">
      <LevelIcon value={level.emoji} size={20} />{' '}
      {level.completed ? `${level.completed.name} member` : `Level ${level.targetIndex + 1} · ${level.target?.name ?? level.name}`}
    </span>
  )
}

/** Confirm popup (bottom sheet) for destructive actions — publisher
 *  deleting own campaign/task. Backdrop tap / X / Cancel closes;
 *  confirm button is danger-toned and disabled while busy. */
export function ConfirmSheet({
  title,
  body,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: {
  title: string
  body: ReactNode
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={busy ? undefined : onClose}>
      <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3 className="h-ico"><Icon3D icon={Trash2} tone="red" size="sm" /> {title}</h3>
          <button type="button" className="sheet-close" aria-label="Close" disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="confirm-sheet-body">{body}</div>
        <div className="sheet-actions">
          <Button tone="ghost" block disabled={busy} onClick={onClose}>Cancel</Button>
          <Button tone="danger" block disabled={busy} onClick={onConfirm}>
            <Trash2 size={16} className="inline-ico" /> {busy ? 'Deleting…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
