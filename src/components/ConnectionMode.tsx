// ---------------------------------------------------------------------------
// ConnectionMode — task connection rule (William 2026-12-15).
// Publisher picks ONE of three, in create AND edit:
//   vpn   — worker must use VPN; publisher can give VPN country / name
//   proxy — worker must use proxy; publisher can give proxy country / name
//   none  — NO VPN / proxy; real IP only, VPN/proxy will not work
// Workers see the rule as a clear coloured badge on the card + detail,
// so they understand before starting. Stored in existing columns
// (no migration): vpn_required=true → vpn; proxy=true (and not vpn) →
// proxy; both false → none. The country/name note lives in vpn_note.
// Legacy rows where both were true read as VPN (vpn wins).
// ---------------------------------------------------------------------------
import { Ban, Check, Network, ShieldCheck } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Field, Icon3D, TextInput } from './ui'

export type ConnectionMode = 'vpn' | 'proxy' | 'none'

export interface ConnectionMeta {
  mode: ConnectionMode
  label: string
  hint: string
  icon: LucideIcon
  tone: 'green' | 'violet' | 'red'
  noteLabel: string
  notePlaceholder: string
  badge: string
  detail: string
}

export const CONNECTION_MODES: ConnectionMeta[] = [
  {
    mode: 'vpn',
    label: 'VPN required',
    hint: 'Worker must use VPN',
    icon: ShieldCheck,
    tone: 'green',
    noteLabel: 'VPN country / name',
    notePlaceholder: 'e.g. USA VPN',
    badge: 'VPN required',
    detail: 'Use VPN to complete this task',
  },
  {
    mode: 'proxy',
    label: 'Proxy required',
    hint: 'Worker must use proxy',
    icon: Network,
    tone: 'violet',
    noteLabel: 'Proxy country / name',
    notePlaceholder: 'e.g. USA proxy',
    badge: 'Proxy required',
    detail: 'Use proxy to complete this task',
  },
  {
    mode: 'none',
    label: 'No VPN / Proxy',
    hint: 'Real IP only',
    icon: Ban,
    tone: 'red',
    noteLabel: '',
    notePlaceholder: '',
    badge: 'No VPN / Proxy',
    detail: 'Do not use VPN or proxy — real IP only',
  },
]

export function connectionMeta(mode: ConnectionMode): ConnectionMeta {
  return CONNECTION_MODES.find((m) => m.mode === mode) ?? CONNECTION_MODES[2]
}

/** Read the mode back from a stored task row. */
export function taskConnectionMode(task: {
  vpn_required?: boolean | null
  proxy?: boolean | null
}): ConnectionMode {
  if (task.vpn_required) return 'vpn'
  if (task.proxy) return 'proxy'
  return 'none'
}

/** Columns to store for a mode + note. */
export function connectionColumns(mode: ConnectionMode, note: string) {
  return {
    vpn_required: mode === 'vpn',
    proxy: mode === 'proxy',
    vpn_note: mode === 'none' ? '' : note.trim(),
  }
}

/** Clear coloured badge workers see on the task card / detail. */
export function ConnectionBadge({ task }: {
  task: { vpn_required?: boolean | null; proxy?: boolean | null; vpn_note?: string | null }
}) {
  const meta = connectionMeta(taskConnectionMode(task))
  const Icon = meta.icon
  const note = meta.mode === 'none' ? '' : (task.vpn_note ?? '').trim()
  return (
    <span className={`vc-vpn-chip conn-chip conn-chip-${meta.mode}`}>
      <Icon size={14} strokeWidth={2.7} /> {meta.badge}{note ? `: ${note}` : ''}
    </span>
  )
}

/** One-line explanation box on the task detail page. */
export function ConnectionNote({ task }: {
  task: { vpn_required?: boolean | null; proxy?: boolean | null; vpn_note?: string | null }
}) {
  const meta = connectionMeta(taskConnectionMode(task))
  const Icon = meta.icon
  const note = meta.mode === 'none' ? '' : (task.vpn_note ?? '').trim()
  return (
    <div className={`vc-vpn-note conn-note conn-note-${meta.mode}`}>
      <Icon size={16} strokeWidth={2.4} />
      <span>
        <strong>{meta.badge}</strong>
        {note ? <> — {note}</> : null}
        <small className="conn-note-hint">{meta.detail}</small>
      </span>
    </div>
  )
}

/** Publisher picker: three professional icon tiles + country/name
 *  input for VPN/proxy. Used in task create AND task edit. */
export function ConnectionModePicker({ mode, note, onMode, onNote }: {
  mode: ConnectionMode
  note: string
  onMode: (mode: ConnectionMode) => void
  onNote: (note: string) => void
}) {
  const meta = connectionMeta(mode)
  return (
    <div className="conn-picker">
      <div className="conn-grid" role="radiogroup" aria-label="Connection rule">
        {CONNECTION_MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            role="radio"
            aria-checked={mode === m.mode}
            className={`conn-tile conn-tile-${m.mode}${mode === m.mode ? ' conn-tile-active' : ''}`}
            onClick={() => onMode(m.mode)}
          >
            <Icon3D icon={m.icon} tone={m.tone} size="md" className="conn-tile-icon" />
            <span className="conn-tile-label">{m.label}</span>
            <span className="conn-tile-hint">{m.hint}</span>
            {mode === m.mode ? (
              <span className="conn-tile-check" aria-hidden="true"><Check size={13} strokeWidth={3.2} /></span>
            ) : null}
          </button>
        ))}
      </div>
      {mode !== 'none' ? (
        <Field label={meta.noteLabel}>
          <TextInput
            value={note}
            onChange={(e) => onNote(e.target.value)}
            placeholder={meta.notePlaceholder}
            maxLength={200}
          />
        </Field>
      ) : (
        <p className="conn-none-hint">
          <Ban size={14} strokeWidth={2.6} /> Workers will see: this task will not complete with VPN or proxy.
        </p>
      )}
      <div className="conn-preview">
        <span>Worker will see</span>
        <ConnectionBadge task={connectionColumns(mode, note)} />
      </div>
    </div>
  )
}
