// ---------------------------------------------------------------------------
// Shared UI primitives — navy/gold professional 3D design (matches the
// live Firebase app). Keep class names stable: pages use them directly.
// ---------------------------------------------------------------------------
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import type { LucideIcon } from 'lucide-react'

export type IconTone = 'navy' | 'gold' | 'green' | 'red' | 'blue' | 'grey'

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
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 2 })} Tk`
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

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card-3d ${className}`.trim()}>{children}</div>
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
      <div className="empty-title">{title}</div>
      {body ? <p className="empty-body">{body}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ small }: { small?: boolean }) {
  return <div className={small ? 'spinner spinner-sm' : 'spinner'} aria-label="Loading" />
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  return <div className={`notice notice-${tone}`}>{children}</div>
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
