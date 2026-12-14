// AdminPolicies — edit Privacy / Terms / Refund texts; app shows them live.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, Card, Notice, Spinner, TextArea } from '../components/ui'
import { fetchSettings } from '../lib/data'
import { DEFAULT_POLICIES, POLICY_KEYS } from '../lib/policies'
import type { PolicyKind } from '../lib/policies'

const TABS: { kind: PolicyKind; label: string }[] = [
  { kind: 'privacy', label: 'Privacy Policy' },
  { kind: 'terms', label: 'Terms of Service' },
  { kind: 'refund', label: 'Refund & Withdrawal' },
]

export function AdminPolicies() {
  const { user } = useAuth()
  const [kind, setKind] = useState<PolicyKind>('privacy')
  const [texts, setTexts] = useState<Record<PolicyKind, string>>({ ...DEFAULT_POLICIES })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void (async () => {
      const settings = await fetchSettings()
      setTexts((prev) => {
        const next = { ...prev }
        for (const t of TABS) {
          const v = settings[POLICY_KEYS[t.kind]]
          if (typeof v === 'string' && v.trim()) next[t.kind] = v
        }
        return next
      })
      setLoading(false)
    })()
  }, [])

  async function save() {
    setSaving(true); setError(''); setNotice('')
    const { error: e } = await supabase
      .from('platform_settings')
      .upsert(
        { key: POLICY_KEYS[kind], value: texts[kind], updated_by: user?.id ?? null, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      )
    setSaving(false)
    if (e) { setError(e.message); return }
    setNotice('Saved — the app now shows this text live.')
  }

  if (loading) return <Spinner />
  return (
    <div className="page">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.kind} type="button" className={`tab${kind === t.kind ? ' active' : ''}`} onClick={() => setKind(t.kind)}>
            {t.label}
          </button>
        ))}
      </div>
      <Card className="mt">
        <p className="small muted">Lines starting with ## become headings in the app.</p>
        <TextArea
          rows={22}
          value={texts[kind]}
          onChange={(e) => setTexts((prev) => ({ ...prev, [kind]: e.target.value }))}
        />
        <div className="row-actions mt">
          <Button tone="gold" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save policy'}
          </Button>
          <Button tone="ghost" onClick={() => setTexts((prev) => ({ ...prev, [kind]: DEFAULT_POLICIES[kind] }))}>
            Restore default text
          </Button>
        </div>
      </Card>
    </div>
  )
}
