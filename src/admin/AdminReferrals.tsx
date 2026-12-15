// ---------------------------------------------------------------------------
// AdminReferrals — referral system (Admin → Refer).
// The admin sets the commission percent: every time a referred user makes
// a verified deposit, the referrer earns that % as a platform bonus
// (paid by credit_deposit via pay_referral_commission — never deducted
// from the depositor). Below: every referral, who referred whom, and how
// much commission each referrer has earned.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHead,
  Spinner,
  TextInput,
  formatDate,
  formatTaka,
} from '../components/ui'
import { fetchSettings, settingBool, settingNum } from '../lib/data'
import type { Profile, Referral } from '../lib/types'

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

export function AdminReferrals() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [percent, setPercent] = useState('5')
  const [earnPercent, setEarnPercent] = useState('1')
  const [earnSaving, setEarnSaving] = useState(false)
  const [linkEnabled, setLinkEnabled] = useState(true)
  const [linkSaving, setLinkSaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [referrals, setReferrals] = useState<Referral[]>([])
  const [names, setNames] = useState<Record<string, Profile>>({})

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const [settings, refRes] = await Promise.all([
      fetchSettings(),
      supabase.from('referrals').select('*').order('created_at', { ascending: false }).limit(200),
    ])
    setPercent(String(settingNum(settings, 'referral_commission_percent', 5)))
    setEarnPercent(String(settingNum(settings, 'worker_earning_commission_percent', 1)))
    setLinkEnabled(settingBool(settings, 'referral_link_enabled', true))
    if (refRes.error) {
      setError(refRes.error.message)
      setLoading(false)
      return
    }
    const refs = (refRes.data ?? []) as Referral[]
    setReferrals(refs)
    const ids = [...new Set(refs.flatMap((r) => [r.referrer_id, r.referred_user_id]))]
    if (ids.length > 0) {
      const { data } = await supabase.from('profiles').select('*').in('id', ids)
      const map: Record<string, Profile> = {}
      for (const p of (data ?? []) as Profile[]) map[p.id] = p
      setNames(map)
    }
    setLoading(false)
  }

  async function savePercent() {
    const n = Number(percent)
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError('Commission percent must be a number between 0 and 100.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { error: err } = await supabase
      .from('platform_settings')
      .upsert({ key: 'referral_commission_percent', value: n, updated_by: user?.id ?? null })
    setSaving(false)
    if (err) {
      setError(err.message)
      return
    }
    setNotice(`Deposit refer commission saved: ${n}% — referrers now get ${n}% of every verified deposit by their referrals, instantly in Earning balance.`)
    await audit(user?.id, profile?.role ?? 'admin', 'referral_commission_update', 'platform_settings', 'referral_commission_percent', `${n}%`)
  }

  async function saveEarnPercent() {
    const n = Number(earnPercent)
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      setError('Worker earning commission percent must be a number between 0 and 100.')
      return
    }
    setEarnSaving(true); setError(''); setNotice('')
    const { error: err } = await supabase
      .from('platform_settings')
      .upsert({ key: 'worker_earning_commission_percent', value: n, updated_by: user?.id ?? null })
    setEarnSaving(false)
    if (err) { setError(err.message); return }
    setNotice(`Worker earning commission saved: ${n}% — referrers now get ${n}% of every task/video earning by their referrals, instantly in Earning balance.`)
    await audit(user?.id, profile?.role ?? 'admin', 'worker_earning_commission_update', 'platform_settings', 'worker_earning_commission_percent', `${n}%`)
  }

  async function toggleLink() {
    const next = !linkEnabled
    setLinkSaving(true); setError(''); setNotice('')
    const { error: err } = await supabase.from('platform_settings')
      .upsert({ key: 'referral_link_enabled', value: next, updated_by: user?.id ?? null })
    setLinkSaving(false)
    if (err) { setError(err.message); return }
    setLinkEnabled(next)
    setNotice(next ? 'Referral link ON — users see their referral link + code.' : 'Referral link OFF — users see only their referral code, no link.')
    await audit(user?.id, profile?.role ?? 'admin', 'referral_link_toggle', 'platform_settings', 'referral_link_enabled', next ? 'ON' : 'OFF')
  }

  const totalCommission = referrals.reduce((s, r) => s + Number(r.reward_paid ?? 0), 0)
  const who = (id: string) => {
    const p = names[id]
    if (!p) return id.slice(0, 8)
    return `${p.name ?? p.email ?? 'User'} (${p.email ?? ''})`
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Refer" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Referral link</h2>
        <button type="button" className={`vc-vpn-toggle${linkEnabled ? ' vc-vpn-on' : ''}`} disabled={linkSaving} onClick={() => void toggleLink()}>
          <span className="vc-vpn-toggle-text"><span><b>Referral link {linkEnabled ? 'ON' : 'OFF'}</b><small>{linkEnabled ? 'Users see referral link + code (Share & Earn, Account).' : 'Users see ONLY their referral code — no link anywhere.'}</small></span></span>
          <span className="vc-switch"><span /></span>
        </button>
      </Card>

      <Card>
        <h2>Deposit refer commission</h2>
        <p className="small">When a referred user makes a verified deposit, the referrer instantly gets this % in their Earning balance. Example: 100 Tk deposit at {percent || 0}% = {formatTaka((Number(percent)||0))} commission. Paid by TazUp — never deducted from the depositor.</p>
        <Field label="Deposit commission (%)">
          <TextInput type="number" min="0" max="100" step="0.5" value={percent} onChange={(e) => setPercent(e.target.value)} />
        </Field>
        <Button disabled={saving} onClick={() => void savePercent()}>
          Save deposit commission
        </Button>
      </Card>

      <Card>
        <h2>Worker earning commission</h2>
        <p className="small">When a referred worker earns from a task or video (approved, credited to their account), the referrer instantly gets this % in their Earning balance. Example: worker earns 1000 Tk at {earnPercent || 0}% = {formatTaka((Number(earnPercent)||0) * 10)} commission. Paid by TazUp — never deducted from the worker.</p>
        <Field label="Worker earning commission (%)">
          <TextInput type="number" min="0" max="100" step="0.5" value={earnPercent} onChange={(e) => setEarnPercent(e.target.value)} />
        </Field>
        <Button disabled={earnSaving} onClick={() => void saveEarnPercent()}>
          Save worker earning commission
        </Button>
      </Card>

      <Card>
        <h2>
          Referrals ({referrals.length}) · Total commission paid {formatTaka(totalCommission)}
        </h2>
        {referrals.length === 0 ? (
          <EmptyState title="No referrals yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Referrer</th>
                  <th>Referred user</th>
                  <th>Status</th>
                  <th>Commission paid</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {referrals.map((r) => (
                  <tr key={r.id}>
                    <td className="small">{who(r.referrer_id)}</td>
                    <td className="small">{who(r.referred_user_id)}</td>
                    <td>
                      <Badge tone={r.status === 'active' ? 'green' : 'gold'}>{r.status}</Badge>
                    </td>
                    <td>{formatTaka(r.reward_paid)}</td>
                    <td className="small">{formatDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
