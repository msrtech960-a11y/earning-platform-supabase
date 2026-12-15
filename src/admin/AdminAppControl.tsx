// AdminAppControl — control the app from Admin (William 2026-12-14):
// ad network Unity/AdMob, banner/interstitial/rewarded, test mode,
// ad IDs, feature toggles, app-update popup/version/download link. Saved to
// Supabase platform_settings key 'app_control'; app reads it live,
// GitHub app-config.json is only a fallback. No GitHub edit needed.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Button, Card, Field, Notice, SelectInput, Spinner, TextArea, TextInput } from '../components/ui'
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
        <Field
          label="Full-screen ad interval (seconds)"
          hint="Minimum gap between interstitial ads after task/video submission. 180 = 3 minutes, 60 = 1 minute, 0 = every eligible submit. Applies live to the app — no APK update needed."
        >
          <TextInput
            type="number"
            min={0}
            max={3600}
            step={1}
            value={cfg.interstitialIntervalSeconds}
            onChange={(e) => set({ interstitialIntervalSeconds: Math.min(3600, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
          />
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
        <h3>App update</h3>
        <Field
          label="Update popup message"
          hint="Only blocked app users (version does not match Latest) see this inside the update popup. It never shows as a top banner on the website or in the app. Leave blank for the default message."
        >
          <TextArea
            value={cfg.updateMessage}
            placeholder="Example: New TazUp update is ready. Please download the latest version."
            onChange={(e) => set({ updateMessage: e.target.value })}
          />
        </Field>
        <Field
          label="Latest version"
          hint="Exact version lock: ONLY this version runs, for example 4.0.0. Higher (5.0.0) and lower (3.0.0, 2.0.0, 1.0.0) are all blocked full-screen with Download — no Later button."
        >
          <TextInput value={cfg.appVersion} onChange={(e) => set({ appVersion: e.target.value })} />
        </Field>
        <Field
          label="Minimum version"
          hint="Kept for reference only. Exact version lock uses Latest version above — any mismatch is blocked."
        >
          <TextInput value={cfg.minVersion} onChange={(e) => set({ minVersion: e.target.value })} />
        </Field>
        <Field
          label="Download link (Update URL)"
          hint="Where the popup Download button goes. Leave blank to download tazup.apk from the latest release automatically."
        >
          <TextInput value={cfg.updateUrl} placeholder="Blank = website APK download" onChange={(e) => set({ updateUrl: e.target.value })} />
        </Field>
      </Card>

      <div className="row-actions mt">
        <Button tone="gold" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save app control'}</Button>
      </div>
    </div>
  )
}
