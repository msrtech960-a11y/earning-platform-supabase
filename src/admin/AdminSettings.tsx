import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import {
  Button,
  Card,
  Field,
  Notice,
  PageHead,
  Spinner,
  TextInput,
} from '../components/ui'
import { fetchSettings, settingBool, settingNum } from '../lib/data'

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

export function AdminSettings() {
  const { user, profile } = useAuth()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [appName, setAppName] = useState('Earning Platform')
  const [welcomeBonus, setWelcomeBonus] = useState('100')
  const [minWithdrawal, setMinWithdrawal] = useState('100')
  const [coinRate, setCoinRate] = useState('100')
  const [referralReward, setReferralReward] = useState('50')
  const [videoPostFee, setVideoPostFee] = useState('10')
  const [autoPayment, setAutoPayment] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const settings = await fetchSettings()
    const appNameVal = settings['app_name']
    setAppName(typeof appNameVal === 'string' ? appNameVal : 'Earning Platform')
    setWelcomeBonus(String(settingNum(settings, 'welcome_bonus', 100)))
    setMinWithdrawal(String(settingNum(settings, 'min_withdrawal', 100)))
    setCoinRate(String(settingNum(settings, 'coin_rate', 100)))
    setReferralReward(String(settingNum(settings, 'referral_reward', 50)))
    setVideoPostFee(String(settingNum(settings, 'video_post_fee', 10)))
    setAutoPayment(settingBool(settings, 'auto_payment', false))
    setLoading(false)
  }

  async function saveSettings() {
    setSaving(true)
    setError('')
    setNotice('')
    const entries: Array<[string, unknown]> = [
      ['app_name', appName.trim() || 'Earning Platform'],
      ['welcome_bonus', Number(welcomeBonus)],
      ['min_withdrawal', Number(minWithdrawal)],
      ['coin_rate', Number(coinRate)],
      ['referral_reward', Number(referralReward)],
      ['video_post_fee', Number(videoPostFee)],
      ['auto_payment', autoPayment],
    ]
    for (const [key, value] of entries) {
      if (typeof value === 'number' && !Number.isFinite(value)) {
        setError(`"${key}" must be a number.`)
        setSaving(false)
        return
      }
      const { error: err } = await supabase
        .from('platform_settings')
        .upsert({ key, value, updated_by: user?.id ?? null })
      if (err) {
        setError(err.message)
        setSaving(false)
        return
      }
    }
    setNotice('Platform settings saved.')
    await audit(user?.id, profile?.role ?? 'admin', 'settings_update', 'platform_settings', 'all', 'Platform settings saved.')
    setSaving(false)
  }

  if (loading) return <Spinner />

  return (
    <div className="page">
      <PageHead title="Settings" sub="Platform settings" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h2>Platform settings</h2>
        <Field label="App name">
          <TextInput value={appName} onChange={(e) => setAppName(e.target.value)} />
        </Field>
        <Field label="Welcome bonus (Tk)">
          <TextInput type="number" min="0" value={welcomeBonus} onChange={(e) => setWelcomeBonus(e.target.value)} />
        </Field>
        <Field label="Minimum withdrawal (Tk)">
          <TextInput type="number" min="0" value={minWithdrawal} onChange={(e) => setMinWithdrawal(e.target.value)} />
        </Field>
        <Field label="Coin rate">
          <TextInput type="number" min="0" value={coinRate} onChange={(e) => setCoinRate(e.target.value)} />
        </Field>
        <Field label="Referral reward (Tk)">
          <TextInput type="number" min="0" value={referralReward} onChange={(e) => setReferralReward(e.target.value)} />
        </Field>
        <Field label="Video post fee (Tk)">
          <TextInput type="number" min="0" value={videoPostFee} onChange={(e) => setVideoPostFee(e.target.value)} />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={autoPayment} onChange={(e) => setAutoPayment(e.target.checked)} />
          Auto payment (auto-credit verified deposits)
        </label>
        <div className="mt">
          <Button disabled={saving} onClick={() => void saveSettings()}>
            Save settings
          </Button>
        </div>
      </Card>
    </div>
  )
}
