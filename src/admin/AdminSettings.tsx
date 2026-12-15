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
  const [videoPostFee, setVideoPostFee] = useState('10')
  const [autoPayment, setAutoPayment] = useState(false)
  const [verifyPrice, setVerifyPrice] = useState('100')
  const [verifyEnabled, setVerifyEnabled] = useState(true)
  const [apkDownloadUrl, setApkDownloadUrl] = useState('')
  const [binanceDepositRate, setBinanceDepositRate] = useState('120')
  const [binanceWithdrawRate, setBinanceWithdrawRate] = useState('125')
  const [usdDisplayRate, setUsdDisplayRate] = useState('127')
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
    setVideoPostFee(String(settingNum(settings, 'video_post_fee', 10)))
    setAutoPayment(settingBool(settings, 'auto_payment', false))
    setVerifyPrice(String(settingNum(settings, 'verify_price', 100)))
    setVerifyEnabled(settingBool(settings, 'verify_enabled', true))
    const apkVal = settings['apk_download_url']
    setApkDownloadUrl(typeof apkVal === 'string' ? apkVal : '')
    setBinanceDepositRate(String(settingNum(settings, 'binance_deposit_rate', 120)))
    setBinanceWithdrawRate(String(settingNum(settings, 'binance_withdraw_rate', 125)))
    setUsdDisplayRate(String(settingNum(settings, 'usd_display_rate', 127)))
    setLoading(false)
  }

  async function saveSettings() {
    setSaving(true)
    setError('')
    setNotice('')
    const entries: Array<[string, unknown]> = [
      ['app_name', appName.trim() || 'TazUp'],
      ['video_post_fee', Number(videoPostFee)],
      ['auto_payment', autoPayment],
      ['verify_price', Math.max(0, Number(verifyPrice))],
      ['verify_enabled', verifyEnabled],
      ['apk_download_url', apkDownloadUrl.trim()],
      ['binance_deposit_rate', Math.max(0, Number(binanceDepositRate))],
      ['binance_withdraw_rate', Math.max(0, Number(binanceWithdrawRate))],
      ['usd_display_rate', Math.max(0, Number(usdDisplayRate))],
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
      <PageHead title="Settings" />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <Field label="App name">
          <TextInput value={appName} onChange={(e) => setAppName(e.target.value)} />
        </Field>
        <Field label="Video post fee (Tk)">
          <TextInput type="number" min="0" value={videoPostFee} onChange={(e) => setVideoPostFee(e.target.value)} />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={autoPayment} onChange={(e) => setAutoPayment(e.target.checked)} />
          Auto payment (auto-credit verified deposits)
        </label>
        <h3 className="mt">Paid profile verification</h3>
        <Field label="Verification price (Tk)">
          <TextInput type="number" min="0" value={verifyPrice} onChange={(e) => setVerifyPrice(e.target.value)} />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={verifyEnabled} onChange={(e) => setVerifyEnabled(e.target.checked)} />
          Verification purchase enabled
        </label>
        <h3 className="mt">Binance rates (Tk per 1 USD)</h3>
        <Field label="Binance deposit rate — 1 USD = ? Tk (user পাবে)">
          <TextInput type="number" min="0" step="0.01" value={binanceDepositRate} onChange={(e) => setBinanceDepositRate(e.target.value)} />
        </Field>
        <Field label="Binance withdraw rate — ? Tk = 1 USD (user দেবে)">
          <TextInput type="number" min="0" step="0.01" value={binanceWithdrawRate} onChange={(e) => setBinanceWithdrawRate(e.target.value)} />
        </Field>
        <h3 className="mt">Display currency rate</h3>
        <Field label="USD display rate — 1 USD = ? Tk (সব user-এর Account currency switch)">
          <TextInput type="number" min="0" step="0.01" value={usdDisplayRate} onChange={(e) => setUsdDisplayRate(e.target.value)} />
        </Field>
        <h3 className="mt">Android app download link</h3>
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
