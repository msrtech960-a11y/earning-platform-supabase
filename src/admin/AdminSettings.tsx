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
  const [binanceDepositRate, setBinanceDepositRate] = useState('120')
  const [binanceWithdrawRate, setBinanceWithdrawRate] = useState('125')
  const [usdDisplayRate, setUsdDisplayRate] = useState('127')
  const [forgotEnabled, setForgotEnabled] = useState(true)
  const [spendFeePercent, setSpendFeePercent] = useState('0')
  const [minDeposit, setMinDeposit] = useState('10')
  const [minWithdrawal, setMinWithdrawal] = useState('100')
  const [minBinanceWithdrawUsd, setMinBinanceWithdrawUsd] = useState('1')
  const [forgotSaving, setForgotSaving] = useState(false)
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
    setBinanceDepositRate(String(settingNum(settings, 'binance_deposit_rate', 120)))
    setBinanceWithdrawRate(String(settingNum(settings, 'binance_withdraw_rate', 125)))
    setUsdDisplayRate(String(settingNum(settings, 'usd_display_rate', 127)))
    setSpendFeePercent(String(settingNum(settings, 'publisher_spend_fee_percent', 0)))
    setMinDeposit(String(settingNum(settings, 'min_deposit', 10)))
    setMinWithdrawal(String(settingNum(settings, 'min_withdrawal', 100)))
    setMinBinanceWithdrawUsd(String(settingNum(settings, 'min_binance_withdraw_usd', 1)))
    const ac = settings['app_control'] as Record<string, unknown> | undefined
    setForgotEnabled(typeof ac?.forgotPasswordEnabled === 'boolean' ? ac.forgotPasswordEnabled : settingBool(settings, 'forgot_password_enabled', true))
    setLoading(false)
  }

  async function toggleForgot() {
    const next = !forgotEnabled
    setForgotSaving(true); setError(''); setNotice('')
    // app_control row is anon-readable, so logged-out Login sees OFF live;
    // the separate key keeps the setting explicit in platform_settings.
    const { data: acRow } = await supabase.from('platform_settings').select('value').eq('key', 'app_control').maybeSingle()
    const ac = (acRow?.value && typeof acRow.value === 'object' ? acRow.value : {}) as Record<string, unknown>
    const { error: err } = await supabase.from('platform_settings')
      .upsert({ key: 'app_control', value: { ...ac, forgotPasswordEnabled: next }, updated_by: user?.id ?? null })
    if (!err) {
      await supabase.from('platform_settings')
        .upsert({ key: 'forgot_password_enabled', value: next, updated_by: user?.id ?? null })
    }
    setForgotSaving(false)
    if (err) { setError(err.message); return }
    setForgotEnabled(next)
    setNotice(next ? 'Forgot password ON — users can reset password from Login (live).' : 'Forgot password OFF — Login-এ forgot password বন্ধ (live).')
    await audit(user?.id, profile?.role ?? 'admin', 'forgot_password_toggle', 'platform_settings', 'forgot_password_enabled', next ? 'ON' : 'OFF')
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
      ['binance_deposit_rate', Math.max(0, Number(binanceDepositRate))],
      ['binance_withdraw_rate', Math.max(0, Number(binanceWithdrawRate))],
      ['usd_display_rate', Math.max(0, Number(usdDisplayRate))],
      ['publisher_spend_fee_percent', Math.min(100, Math.max(0, Number(spendFeePercent)))],
      ['min_deposit', Math.max(0, Number(minDeposit))],
      ['min_withdrawal', Math.max(0, Number(minWithdrawal))],
      ['min_binance_withdraw_usd', Math.max(0, Number(minBinanceWithdrawUsd))],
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
        <Field label="Binance withdraw dollar rate — ? Tk = 1 USD (Binance-এ $1 তুলতে user-এর balance থেকে এই Tk কাটবে; যেমন rate 125 হলে 100 Tk balance-এ $1 তোলা যাবে না)">
          <TextInput type="number" min="0" step="0.01" value={binanceWithdrawRate} onChange={(e) => setBinanceWithdrawRate(e.target.value)} />
        </Field>
        <h3 className="mt">Deposit / Withdraw limits</h3>
        <Field label="Minimum deposit (Tk) — এর কম deposit credit হবে না">
          <TextInput type="number" min="0" step="0.01" value={minDeposit} onChange={(e) => setMinDeposit(e.target.value)} />
        </Field>
        <Field label="Minimum withdraw (Tk) — এর কম withdraw করা যাবে না (bKash/Nagad/Binance সব)">
          <TextInput type="number" min="0" step="0.01" value={minWithdrawal} onChange={(e) => setMinWithdrawal(e.target.value)} />
        </Field>
        <Field label="Minimum Binance withdraw (USD $) — Binance-এ এর কম dollar withdraw করা যাবে না">
          <TextInput type="number" min="0" step="0.01" value={minBinanceWithdrawUsd} onChange={(e) => setMinBinanceWithdrawUsd(e.target.value)} />
        </Field>
        <h3 className="mt">Display currency rate</h3>
        <Field label="USD display rate — 1 USD = ? Tk (সব user-এর Account currency switch)">
          <TextInput type="number" min="0" step="0.01" value={usdDisplayRate} onChange={(e) => setUsdDisplayRate(e.target.value)} />
        </Field>
        <h3 className="mt">Publisher spend fee</h3>
        <Field label="Publisher spend fee (%) — Publisher যত spend করবে তার সাথে এই percent extra কাটবে (user শুধু total দেখবে)">
          <TextInput type="number" min="0" max="100" step="0.01" value={spendFeePercent} onChange={(e) => setSpendFeePercent(e.target.value)} />
        </Field>
        <h3 className="mt">Forgot password</h3>
        <button type="button" className={`vc-vpn-toggle${forgotEnabled ? ' vc-vpn-on' : ''}`} disabled={forgotSaving} onClick={() => void toggleForgot()}>
          <span className="vc-vpn-toggle-text"><span><b>Forgot password {forgotEnabled ? 'ON' : 'OFF'}</b><small>{forgotEnabled ? 'User Login থেকে forgot password করতে পারবে (live).' : 'User forgot password করতে পারবে না — Login-এ button থাকবে না (live).'}</small></span></span>
          <span className="vc-switch"><span /></span>
        </button>
        <div className="mt">
          <Button disabled={saving} onClick={() => void saveSettings()}>
            Save settings
          </Button>
        </div>
      </Card>
    </div>
  )
}
