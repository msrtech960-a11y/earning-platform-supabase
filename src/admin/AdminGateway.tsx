import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Notice,
  PageHead,
  Spinner,
  formatDate,
  statusBadge,
} from '../components/ui'
import type { GatewayConfig, GatewayDevice } from '../lib/types'

async function audit(
  userId: string | undefined,
  role: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
) {
  if (!userId) return
  await supabase
    .from('audit_logs')
    .insert({ actor_id: userId, actor_role: role, action, entity_type: entityType, entity_id: entityId, details })
}

function randomKey(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const arr = new Uint32Array(32)
  crypto.getRandomValues(arr)
  let key = ''
  for (let i = 0; i < 32; i++) key += chars[arr[i] % chars.length]
  return key
}

async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function isOnline(lastSeen: string | null): boolean {
  if (!lastSeen) return false
  return Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000
}

// The plaintext gateway key is never stored in the database (only its
// SHA-256 hash is). It is saved in this browser's localStorage so a page
// refresh does not lose it. On load it is shown again only when its hash
// still matches the stored gateway_config key_hash, so a key regenerated
// from another browser is never shown as if it were current.
const GATEWAY_KEY_STORAGE = 'earning-platform-gateway-key'

function readSavedKey(): string | null {
  try {
    return localStorage.getItem(GATEWAY_KEY_STORAGE)
  } catch {
    return null
  }
}

function saveKeyLocally(key: string): void {
  try {
    localStorage.setItem(GATEWAY_KEY_STORAGE, key)
  } catch {
    // storage unavailable (private mode) — the key is still shown this once
  }
}

function forgetSavedKey(): void {
  try {
    localStorage.removeItem(GATEWAY_KEY_STORAGE)
  } catch {
    // ignore
  }
}

export function AdminGateway() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [config, setConfig] = useState<GatewayConfig | null>(null)
  const [devices, setDevices] = useState<GatewayDevice[]>([])
  const [plainKey, setPlainKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const { data: cfg, error: err1 } = await supabase
      .from('gateway_config')
      .select('*')
      .eq('id', 'default')
      .maybeSingle()
    if (err1) {
      setError(err1.message)
      setLoading(false)
      return
    }
    setConfig((cfg ?? null) as GatewayConfig | null)
    // Restore the saved plaintext key only when it still matches the
    // stored hash, so a refresh does not lose it and a stale key from
    // another browser is never shown as current.
    const saved = readSavedKey()
    if (saved && cfg?.key_hash) {
      const savedHash = await sha256Hex(saved)
      if (savedHash === cfg.key_hash) {
        setPlainKey(saved)
      } else {
        forgetSavedKey()
        setPlainKey(null)
      }
    } else if (!cfg?.key_hash) {
      forgetSavedKey()
      setPlainKey(null)
    }
    const { data: devData, error: err2 } = await supabase
      .from('gateway_devices')
      .select('*')
      .order('last_seen_at', { ascending: false })
    if (err2) setError(err2.message)
    setDevices((devData ?? []) as GatewayDevice[])
    setLoading(false)
  }

  async function generateKey(regenerate: boolean) {
    if (regenerate && !window.confirm('Regenerate the gateway key? The old key stops working and all devices must re-activate.')) return
    setBusy(true)
    setError('')
    setNotice('')
    setPlainKey(null)
    const key = randomKey()
    const hash = await sha256Hex(key)
    const { error: err } = await supabase.from('gateway_config').upsert({
      id: 'default',
      key_hash: hash,
      active: true,
      generated_at: new Date().toISOString(),
      generated_by: user?.id ?? null,
    })
    if (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    // Sync the reader_settings registry (Strict Verify): the hash — never
    // the plaintext key — is stored there so the reader app's
    // "Verify Site & Key" check can find this site's key. A sync failure
    // does not invalidate the key itself (poll/verify/ingest/presence
    // still work); it only breaks Strict Verify until the sync succeeds.
    const { error: rsErr } = await supabase.from('reader_settings').upsert({
      reader_key: hash,
      site_name: 'Earning Platform',
      active: true,
    })
    if (rsErr) {
      setError(`Gateway key generated, but reader_settings sync failed: ${rsErr.message} — Strict Verify will fail until the key is regenerated.`)
    }
    setPlainKey(key)
    saveKeyLocally(key)
    setNotice(
      regenerate
        ? 'New key generated. Old devices must re-activate with the new key.'
        : 'Gateway key generated.',
    )
    await audit(user?.id, profile?.role ?? 'admin', regenerate ? 'gateway_key_regenerate' : 'gateway_key_generate', 'gateway_config', 'default', 'Key hash stored; plaintext shown once only.')
    await load()
    setBusy(false)
  }

  async function revokeKey() {
    if (!window.confirm('Revoke the gateway key? The reader will stop working until a new key is generated.')) return
    setBusy(true)
    setError('')
    setNotice('')
    // Capture the current hash BEFORE revoking (the revoke clears it), so
    // the reader_settings row for this key can be deactivated too.
    const oldHash = config?.key_hash ?? null
    const { error: err } = await supabase
      .from('gateway_config')
      .update({ active: false, key_hash: null })
      .eq('id', 'default')
    if (err) {
      setError(err.message)
      setBusy(false)
      return
    }
    if (oldHash) {
      const { error: rsErr } = await supabase
        .from('reader_settings')
        .update({ active: false })
        .eq('reader_key', oldHash)
      if (rsErr) {
        setError(`Gateway key revoked, but reader_settings sync failed: ${rsErr.message}`)
      }
    }
    setPlainKey(null)
    forgetSavedKey()
    setNotice('Gateway key revoked. The reader cannot send payments until a new key is generated.')
    await audit(user?.id, profile?.role ?? 'admin', 'gateway_key_revoke', 'gateway_config', 'default', 'Key revoked.')
    await load()
    setBusy(false)
  }

  async function copyKey() {
    if (!plainKey) return
    try {
      await navigator.clipboard.writeText(plainKey)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy — select the key and copy it manually.')
    }
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Payment Gateway" sub="Reader gateway key and activated devices" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Gateway status</h2>
        {config ? (
          <div className="kv">
            <div>
              Status: {config.active ? <Badge tone="green">active</Badge> : <Badge tone="red">revoked</Badge>}
            </div>
            <div>Key hash set: {config.key_hash ? 'yes' : 'no'}</div>
            <div>Generated at: {formatDate(config.generated_at)}</div>
          </div>
        ) : (
          <EmptyState title="No gateway config yet" body="Generate a key below to activate the reader gateway." />
        )}
        <div className="row-actions mt">
          <Button disabled={busy} onClick={() => void generateKey(false)}>
            Generate key
          </Button>
          <Button tone="navy" disabled={busy || !config} onClick={() => void generateKey(true)}>
            Regenerate key
          </Button>
          <Button tone="danger" disabled={busy || !config || !config.active} onClick={() => void revokeKey()}>
            Revoke key
          </Button>
        </div>
        {plainKey ? (
          <div className="mt">
            <Notice tone="warn">
              <strong>Save it now — it is saved in this browser so a refresh will not lose it, but it is never stored in the database (only its hash is).</strong>
              <div className="mono mt">{plainKey}</div>
              <div className="mt">
                <Button tone="navy" className="btn-sm" onClick={() => void copyKey()}>
                  {copied ? 'Copied!' : 'Copy key'}
                </Button>{' '}
                <Button
                  tone="danger"
                  className="btn-sm"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Forget the saved key on this device? The reader keeps working (the hash is stored), but this key will no longer be shown here — to see a key again you must regenerate one, which deactivates all devices.',
                      )
                    ) {
                      forgetSavedKey()
                      setPlainKey(null)
                    }
                  }}
                >
                  Forget key on this device
                </Button>
              </div>
            </Notice>
          </div>
        ) : null}
        <p className="muted small mt">
          Regenerating replaces the stored hash — old devices must re-activate with the new key.
          Device rows cannot be deleted from this panel (no client delete policy); they stop
          working once the key changes.
        </p>
      </Card>

      <Card>
        <h2>Activated devices ({devices.length})</h2>
        {devices.length === 0 ? (
          <EmptyState title="No activated devices yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Device ID</th>
                  <th>App version</th>
                  <th>Active</th>
                  <th>Activated</th>
                  <th>Last seen</th>
                  <th>Online</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.device_id}>
                    <td className="mono small">{d.device_id}</td>
                    <td className="small">{d.app_version ?? '—'}</td>
                    <td>{d.active ? <Badge tone="green">active</Badge> : <Badge tone="grey">inactive</Badge>}</td>
                    <td className="small">{formatDate(d.activated_at)}</td>
                    <td className="small">{formatDate(d.last_seen_at)}</td>
                    <td>{isOnline(d.last_seen_at) ? <Badge tone="green">Online</Badge> : <Badge tone="grey">Offline</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2>Live reader payments</h2>
        <p className="muted">
          The live reader payment count and records are on the Reader Payments page.
        </p>
        <Button tone="navy" onClick={() => (window.location.hash = '#/admin/reader-payments')}>
          Open Reader Payments
        </Button>
        <div className="mt">{statusBadge(config?.active ? 'active' : 'revoked')}</div>
      </Card>
    </div>
  )
}
