// AdminAppControl — control the app from Admin (William 2026-12-14):
// ad network Unity/AdMob, banner/interstitial/rewarded, test mode,
// ad IDs, feature toggles, maintenance, version/update. Saved to
// Supabase platform_settings key 'app_control'; app reads it live,
// GitHub app-config.json is only a fallback. No GitHub edit needed.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, Card, Field, Notice, SelectInput, Spinner, TextInput } from '../components/ui'
import { DEFAULT_APP_CONFIG, mergeAppConfig, refreshAppConfig } from '../lib/appConfig'
import type { AppConfig } from '../lib/appConfig'

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="checkbox-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

export function AdminAppControl() {
  const { user } = useAuth()
  const [cfg, setCfg] = useState<AppConfig>(DEFAULT_APP_CONFIG)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('platform_settings').select('value').eq('key', 'app_control').maybeSingle()
      if (data?.value) setCfg(mergeAppConfig(data.value))
      else setCfg(await refreshAppConfig())
      setLoading(false)
    })()
  }, [])

  const set = (patch: Partial<AppConfig>) => setCfg((p) => ({ ...p, ...patch }))
  const setUnity = (patch: Partial<AppConfig['unity']>) => setCfg((p) => ({ ...p, unity: { ...p.unity, ...patch } }))
  const setAdmob = (patch: Partial<AppConfig['admob']>) => setCfg((p) => ({ ...p, admob: { ...p.admob, ...patch } }))
  const setFeat = (patch: Partial<AppConfig['features']>) => setCfg((p) => ({ ...p, features: { ...p.features, ...patch } }))

  async function save() {
    setSaving(true); setError(''); setNotice('')
    const { error: e } = await supabase.from('platform_settings').upsert(
      { key: 'app_control', value: cfg, updated_by: user?.id ?? null, updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    )
    setSaving(false)
    if (e) { setError(e.message); return }
    void refreshAppConfig()
    setNotice('Saved — the app now uses these settings live. No GitHub edit, no new APK needed.')
  }

  if (loading) return <Spinner />
  return (
    <div className="page">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}

      <Card>
        <h3>Ad network</h3>
        <Field label="Active network">
          <SelectInput value={cfg.adNetwork} onChange={(e) => set({ adNetwork: e.target.value as AppConfig['adNetwork'] })}>
            <option value="unity">Unity Ads</option>
            <option value="admob">AdMob</option>
          </SelectInput>
        </Field>
      </Card>

      <Card className="mt">
        <h3>Unity Ads</h3>
        <Toggle label="Unity ads on" checked={cfg.unity.enabled} onChange={(v) => setUnity({ enabled: v })} />
        <Toggle label="Test mode" checked={cfg.unity.testMode} onChange={(v) => setUnity({ testMode: v })} />
        <Toggle label="Banner" checked={cfg.unity.bannerEnabled} onChange={(v) => setUnity({ bannerEnabled: v })} />
        <Toggle label="Interstitial" checked={cfg.unity.interstitialEnabled} onChange={(v) => setUnity({ interstitialEnabled: v })} />
        <Toggle label="Rewarded" checked={cfg.unity.rewardedEnabled} onChange={(v) => setUnity({ rewardedEnabled: v })} />
        <Field label="Game ID"><TextInput value={cfg.unity.gameId} onChange={(e) => setUnity({ gameId: e.target.value })} /></Field>
        <Field label="Banner placement"><TextInput value={cfg.unity.bannerPlacement} onChange={(e) => setUnity({ bannerPlacement: e.target.value })} /></Field>
        <Field label="Interstitial placement"><TextInput value={cfg.unity.interstitialPlacement} onChange={(e) => setUnity({ interstitialPlacement: e.target.value })} /></Field>
        <Field label="Rewarded placement"><TextInput value={cfg.unity.rewardedPlacement} onChange={(e) => setUnity({ rewardedPlacement: e.target.value })} /></Field>
      </Card>

      <Card className="mt">
        <h3>AdMob</h3>
        <Toggle label="AdMob ads on" checked={cfg.admob.enabled} onChange={(v) => setAdmob({ enabled: v })} />
        <Toggle label="Test mode" checked={cfg.admob.testMode} onChange={(v) => setAdmob({ testMode: v })} />
        <Toggle label="Banner" checked={cfg.admob.bannerEnabled} onChange={(v) => setAdmob({ bannerEnabled: v })} />
        <Toggle label="Interstitial" checked={cfg.admob.interstitialEnabled} onChange={(v) => setAdmob({ interstitialEnabled: v })} />
        <Toggle label="Rewarded" checked={cfg.admob.rewardedEnabled} onChange={(v) => setAdmob({ rewardedEnabled: v })} />
        <Field label="App ID (new APK needed to change)"><TextInput value={cfg.admob.appId} onChange={(e) => setAdmob({ appId: e.target.value })} /></Field>
        <Field label="Banner unit ID (top)"><TextInput value={cfg.admob.bannerTopUnitId} onChange={(e) => setAdmob({ bannerTopUnitId: e.target.value })} /></Field>
        <Field label="Banner unit ID (bottom)"><TextInput value={cfg.admob.bannerBottomUnitId} onChange={(e) => setAdmob({ bannerBottomUnitId: e.target.value })} /></Field>
        <Field label="Interstitial unit ID"><TextInput value={cfg.admob.interstitialUnitId} onChange={(e) => setAdmob({ interstitialUnitId: e.target.value })} /></Field>
        <Field label="Rewarded unit ID"><TextInput value={cfg.admob.rewardedUnitId} onChange={(e) => setAdmob({ rewardedUnitId: e.target.value })} /></Field>
      </Card>

      <Card className="mt">
        <h3>Features</h3>
        <Toggle label="Videos" checked={cfg.features.videos} onChange={(v) => setFeat({ videos: v })} />
        <Toggle label="Tasks" checked={cfg.features.tasks} onChange={(v) => setFeat({ tasks: v })} />
        <Toggle label="Video campaigns" checked={cfg.features.videoCampaigns} onChange={(v) => setFeat({ videoCampaigns: v })} />
        <Toggle label="Referrals" checked={cfg.features.referrals} onChange={(v) => setFeat({ referrals: v })} />
        <Toggle label="Publisher mode" checked={cfg.features.publisherMode} onChange={(v) => setFeat({ publisherMode: v })} />
      </Card>

      <Card className="mt">
        <h3>Maintenance & version</h3>
        <Toggle label="Maintenance message on" checked={cfg.maintenance.enabled} onChange={(v) => set({ maintenance: { ...cfg.maintenance, enabled: v } })} />
        <Field label="Maintenance message"><TextInput value={cfg.maintenance.message} onChange={(e) => set({ maintenance: { ...cfg.maintenance, message: e.target.value } })} /></Field>
        <Field label="App version"><TextInput value={cfg.appVersion} onChange={(e) => set({ appVersion: e.target.value })} /></Field>
        <Field label="Minimum version (older apps must update)"><TextInput value={cfg.minVersion} onChange={(e) => set({ minVersion: e.target.value })} /></Field>
        <Field label="Update URL"><TextInput value={cfg.updateUrl} onChange={(e) => set({ updateUrl: e.target.value })} /></Field>
      </Card>

      <div className="row-actions mt">
        <Button tone="gold" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save app control'}</Button>
      </div>
    </div>
  )
}
