// ---------------------------------------------------------------------------
// DeviceTarget — which device a task is for (William 2026-12-15).
// Publisher optionally picks ONE in video/task create AND edit:
//   mobile   — do it on a mobile phone only
//   computer — do it on a computer only
//   both     — mobile or computer, either works (default)
// Workers see a clear symbol badge on the card + detail, so they know
// before starting. Stored in device_target (migration 0044); null or
// missing (old rows) reads as 'both'.
// ---------------------------------------------------------------------------
import { Check, Monitor, MonitorSmartphone, Smartphone } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Icon3D } from './ui'

export type DeviceTarget = 'mobile' | 'computer' | 'both'

export interface DeviceMeta {
  target: DeviceTarget
  label: string
  hint: string
  icon: LucideIcon
  tone: 'blue' | 'violet' | 'teal'
  badge: string
  detail: string
}

export const DEVICE_TARGETS: DeviceMeta[] = [
  {
    target: 'mobile',
    label: 'Mobile only',
    hint: 'Phone needed',
    icon: Smartphone,
    tone: 'blue',
    badge: 'Mobile only',
    detail: 'Complete this task on a mobile phone',
  },
  {
    target: 'computer',
    label: 'Computer only',
    hint: 'Computer needed',
    icon: Monitor,
    tone: 'violet',
    badge: 'Computer only',
    detail: 'Complete this task on a computer',
  },
  {
    target: 'both',
    label: 'Mobile + Computer',
    hint: 'Either device',
    icon: MonitorSmartphone,
    tone: 'teal',
    badge: 'Mobile + Computer',
    detail: 'Mobile or computer — either device works',
  },
]

export function deviceMeta(target: DeviceTarget): DeviceMeta {
  return DEVICE_TARGETS.find((d) => d.target === target) ?? DEVICE_TARGETS[2]
}

/** Read the target back from a stored row (null/old = both). */
export function rowDeviceTarget(row: { device_target?: string | null }): DeviceTarget {
  return row.device_target === 'mobile' || row.device_target === 'computer'
    ? row.device_target
    : 'both'
}

/** Clear symbol badge workers see on the card / detail. */
export function DeviceBadge({ row }: { row: { device_target?: string | null } }) {
  const meta = deviceMeta(rowDeviceTarget(row))
  const Icon = meta.icon
  return (
    <span className={`vc-vpn-chip dev-chip dev-chip-${meta.target}`}>
      <Icon size={14} strokeWidth={2.7} /> {meta.badge}
    </span>
  )
}

/** One-line explanation box on the detail page. */
export function DeviceNote({ row }: { row: { device_target?: string | null } }) {
  const meta = deviceMeta(rowDeviceTarget(row))
  const Icon = meta.icon
  return (
    <div className={`vc-vpn-note conn-note dev-note dev-note-${meta.target}`}>
      <Icon size={16} strokeWidth={2.4} />
      <span>
        <strong>{meta.badge}</strong>
        <small className="conn-note-hint">{meta.detail}</small>
      </span>
    </div>
  )
}

/** Publisher picker: three professional icon tiles. Optional — the
 *  default 'both' means the publisher does not have to choose.
 *  Used in video/task create AND edit. */
export function DeviceTargetPicker({ target, onTarget }: {
  target: DeviceTarget
  onTarget: (target: DeviceTarget) => void
}) {
  return (
    <div className="conn-picker">
      <div className="conn-grid" role="radiogroup" aria-label="Device">
        {DEVICE_TARGETS.map((d) => (
          <button
            key={d.target}
            type="button"
            role="radio"
            aria-checked={target === d.target}
            className={`conn-tile dev-tile-${d.target}${target === d.target ? ' conn-tile-active' : ''}`}
            onClick={() => onTarget(d.target)}
          >
            <Icon3D icon={d.icon} tone={d.tone} size="md" className="conn-tile-icon" />
            <span className="conn-tile-label">{d.label}</span>
            <span className="conn-tile-hint">{d.hint}</span>
            {target === d.target ? (
              <span className="conn-tile-check" aria-hidden="true"><Check size={13} strokeWidth={3.2} /></span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="conn-preview">
        <span>Worker will see</span>
        <DeviceBadge row={{ device_target: target }} />
      </div>
    </div>
  )
}
