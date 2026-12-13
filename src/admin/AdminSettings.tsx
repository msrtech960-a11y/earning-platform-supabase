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

  const [appName, setAppName] = useState('TazUp')
  const [welcomeBonus, setWelcomeBonus] = useState('100')
  const [minWithdrawal, setMinWithdrawal] = useState('100')
  const [coinRate, setCoinRate] = useState('100')
  const [referralReward, setReferralReward] = useState('50')
  const [videoPostFee, setVideoPostFee] = useState('10')
  const [autoPayment, setAutoPayment] = useState(false)
  const [verifyPrice, setVerifyPrice] = useState('100')
  const [verifyEnabled, setVerifyEnabled] = useState(true)
  const [apkDownloadUrl, setApkDownloadUrl] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void load()
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    const settings = await fetchSettings()
    const appNameVal = settings['app_name']
    setAppName(typeof appNameVal === 'string' ? appNameVal : 'TazUp')
    setWelcomeBonus(String(settingNum(settings, 'welcome_bonus', 100)))
    setMinWithdrawal(String(settingNum(settings, 'min_withdrawal', 100)))
    setCoinRate(String(settingNum(settings, 'coin_rate', 100)))
    setReferralReward(String(settingNum(settings, 'referral_reward', 50)))
    setVideoPostFee(String(settingNum(settings, 'video_post_fee', 10)))
    setAutoPayment(settingBool(settings, 'auto_payment', false))
    setVerifyPrice(String(settingNum(settings, 'verify_price', 100)))
    setVerifyEnabled(settingBool(settings, 'verify_enabled', true))
    const apkVal = settings['apk_download_url']
    setApkDownloadUrl(typeof apkVal === 'string' ? apkVal : '')
    setLoading(false)
  }

  async function saveSettings() {
    setSaving(true)
    setError('')
    setNotice('')
    const entries: Array<[string, unknown]> = [
      ['app_name', appName.trim() || 'TazUp'],
      ['welcome_bonus', Number(welcomeBonus)],
      ['min_withdrawal', Number(minWithdrawal)],
      ['coin_rate', Number(coinRate)],
      ['referral_reward', Number(referralReward)],
      ['video_post_fee', Number(videoPostFee)],
      ['auto_payment', autoPayment],
      ['verify_price', Math.max(0, Number(verifyPrice))],
      ['verify_enabled', verifyEnabled],
      ['apk_download_url', apkDownloadUrl.trim()],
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
        <h3 className="mt">✅ Paid profile verification (lifetime)</h3>
        <p className="small muted">Users pay this amount once from their wallet balance to get the verified badge forever. Change the price anytime — it applies immediately. Needs migration 0011 applied in Supabase.</p>
        <Field label="Verification price (Tk)">
          <TextInput type="number" min="0" value={verifyPrice} onChange={(e) => setVerifyPrice(e.target.value)} />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={verifyEnabled} onChange={(e) => setVerifyEnabled(e.target.checked)} />
          Verification purchase enabled
        </label>
        <h3 className="mt">📱 Android app download link</h3>
        <p className="small muted">Direct APK download link shown in the website download popup and banner (website only, never inside the app). Leave empty to use the GitHub releases page.</p>
        <Field label="APK download URL">
          <TextInput value={apkDownloadUrl} onChange={(e) => setApkDownloadUrl(e.target.value)} placeholder="https://…/tazup.apk" />
        </Field>
        <div className="mt">
          <Button disabled={saving} onClick={() => void saveSettings()}>
            Save settings
          </Button>
        </div>
      </Card>
    </div>
  )
}
