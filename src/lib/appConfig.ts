// ---------------------------------------------------------------------------
// App config — ONE file on GitHub controls the TazUp app.
//
// The owner edits `app-config.json` at the repo root on the GitHub
// website (feature on/off, AdMob banner unit IDs, app version,
// maintenance banner) and every app picks it up on next open (and within ~5 minutes while open).
// No APK rebuild is needed for config changes. See app-config.README.md.
//
// Safety: built-in defaults below are identical to the file. If the
// fetch fails (offline, GitHub down, broken JSON), the app keeps working
// exactly as before with defaults / the last cached config.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface AppConfig {
  appVersion: string
  minVersion: string
  updateUrl: string
  /** Message inside update popup, old-version native app users only. */
  updateMessage: string
  maintenance: { enabled: boolean; message: string }
  /** Which ad network the app uses: 'unity' or 'admob'. Old APKs
   *  without the Unity plugin fall back to AdMob automatically. */
  adNetwork: 'unity' | 'admob'
  /** Minimum seconds between full-screen interstitial ads (Admin App Control). 0 = every eligible submit. */
  interstitialIntervalSeconds: number
  /** Admin Settings Forgot password ON/OFF — stored in app_control so
   *  logged-out Login can read it live (anon-readable row). */
  forgotPasswordEnabled: boolean
  unity: {
    enabled: boolean
    testMode: boolean
    gameId: string
    bannerEnabled: boolean
    bannerPlacement: string
    interstitialEnabled: boolean
    interstitialPlacement: string
    rewardedEnabled: boolean
    rewardedPlacement: string
  }
  admob: {
    enabled: boolean
    testMode: boolean
    /** AdMob App ID (with `~`). Informational here — the real one is
     *  baked into the Android manifest at build time; changing it in
     *  this file alone does nothing until a new APK is built. */
    appId: string
    bannerEnabled: boolean
    bannerTopUnitId: string
    bannerBottomUnitId: string
    interstitialEnabled: boolean
    interstitialUnitId: string
    rewardedEnabled: boolean
    rewardedUnitId: string
  }
  features: {
    videos: boolean
    tasks: boolean
    videoCampaigns: boolean
    referrals: boolean
    publisherMode: boolean
  }
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  appVersion: '3.0.0',
  minVersion: '1.0.0',
  updateUrl: '',
  updateMessage: '',
  maintenance: { enabled: false, message: '' },
  adNetwork: 'unity',
  interstitialIntervalSeconds: 180,
  forgotPasswordEnabled: true,
  unity: {
    enabled: true,
    testMode: false,
    gameId: '5594660',
    bannerEnabled: true,
    bannerPlacement: 'Banner_Android',
    interstitialEnabled: true,
    interstitialPlacement: 'Interstitial_Android',
    rewardedEnabled: true,
    rewardedPlacement: 'Rewarded_Android',
  },
  admob: {
    enabled: false,
    testMode: false,
    appId: 'ca-app-pub-4847935678614446~6678638033',
    bannerEnabled: true,
    bannerTopUnitId: 'ca-app-pub-4847935678614446/2568323430',
    bannerBottomUnitId: 'ca-app-pub-4847935678614446/2568323430',
    interstitialEnabled: true,
    interstitialUnitId: 'ca-app-pub-4847935678614446/5037032111',
    rewardedEnabled: false,
    rewardedUnitId: 'ca-app-pub-4847935678614446/7290167070',
  },
  features: {
    videos: true,
    tasks: true,
    videoCampaigns: true,
    referrals: true,
    publisherMode: true,
  },
}

const CONFIG_URL =
  'https://raw.githubusercontent.com/msrtech960-a11y/earning-platform-supabase/main/app-config.json'
const CACHE_KEY = 'tazup-app-config'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function intervalSeconds(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.min(3600, Math.max(0, Math.round(n))) : fallback
}

/** Merge a (possibly partial / broken) fetched config over the defaults. */
export function mergeAppConfig(raw: unknown): AppConfig {
  const d = DEFAULT_APP_CONFIG
  if (!isRecord(raw)) return d
  const maintenance = isRecord(raw.maintenance) ? raw.maintenance : {}
  const admob = isRecord(raw.admob) ? raw.admob : {}
  const unity = isRecord(raw.unity) ? raw.unity : {}
  const features = isRecord(raw.features) ? raw.features : {}
  return {
    appVersion: str(raw.appVersion, d.appVersion),
    minVersion: str(raw.minVersion, d.minVersion),
    updateUrl: typeof raw.updateUrl === 'string' ? raw.updateUrl.trim() : d.updateUrl,
    // Backward compat: pre-rework Admin saved this text as maintenance.message.
    updateMessage:
      typeof raw.updateMessage === 'string'
        ? raw.updateMessage
        : typeof maintenance.message === 'string'
          ? maintenance.message
          : d.updateMessage,
    maintenance: {
      enabled: bool(maintenance.enabled, d.maintenance.enabled),
      message:
        typeof maintenance.message === 'string' ? maintenance.message : d.maintenance.message,
    },
    adNetwork: raw.adNetwork === 'admob' ? 'admob' : 'unity',
    interstitialIntervalSeconds: intervalSeconds(raw.interstitialIntervalSeconds, d.interstitialIntervalSeconds),
    forgotPasswordEnabled: bool(raw.forgotPasswordEnabled, d.forgotPasswordEnabled),
    unity: {
      enabled: bool(unity.enabled, d.unity.enabled),
      testMode: bool(unity.testMode, d.unity.testMode),
      gameId: str(unity.gameId, d.unity.gameId),
      bannerEnabled: bool(unity.bannerEnabled, d.unity.bannerEnabled),
      bannerPlacement: str(unity.bannerPlacement, d.unity.bannerPlacement),
      interstitialEnabled: bool(unity.interstitialEnabled, d.unity.interstitialEnabled),
      interstitialPlacement: str(unity.interstitialPlacement, d.unity.interstitialPlacement),
      rewardedEnabled: bool(unity.rewardedEnabled, d.unity.rewardedEnabled),
      rewardedPlacement: str(unity.rewardedPlacement, d.unity.rewardedPlacement),
    },
    admob: {
      enabled: bool(admob.enabled, d.admob.enabled),
      testMode: bool(admob.testMode, d.admob.testMode),
      appId: str(admob.appId, d.admob.appId),
      bannerEnabled: bool(admob.bannerEnabled, d.admob.bannerEnabled),
      bannerTopUnitId: str(admob.bannerTopUnitId, d.admob.bannerTopUnitId),
      bannerBottomUnitId: str(admob.bannerBottomUnitId, d.admob.bannerBottomUnitId),
      interstitialEnabled: bool(admob.interstitialEnabled, d.admob.interstitialEnabled),
      interstitialUnitId: str(admob.interstitialUnitId, d.admob.interstitialUnitId),
      rewardedEnabled: bool(admob.rewardedEnabled, d.admob.rewardedEnabled),
      rewardedUnitId: str(admob.rewardedUnitId, d.admob.rewardedUnitId),
    },
    features: {
      videos: bool(features.videos, d.features.videos),
      tasks: bool(features.tasks, d.features.tasks),
      videoCampaigns: bool(features.videoCampaigns, d.features.videoCampaigns),
      referrals: bool(features.referrals, d.features.referrals),
      publisherMode: bool(features.publisherMode, d.features.publisherMode),
    },
  }
}

function readCache(): AppConfig {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) return mergeAppConfig(JSON.parse(raw))
  } catch {
    // Storage unavailable / corrupt — defaults below.
  }
  return DEFAULT_APP_CONFIG
}

let current: AppConfig = readCache()
let loadPromise: Promise<AppConfig> | null = null
const listeners = new Set<(cfg: AppConfig) => void>()

export function getAppConfig(): AppConfig {
  return current
}

function publish(cfg: AppConfig) {
  current = cfg
  listeners.forEach((fn) => {
    try {
      fn(cfg)
    } catch {
      // A broken listener must never break config loading.
    }
  })
}

/**
 * Fetch the GitHub control file FRESH on every app start (per-load
 * cache-bust, no bucket) so owner edits — e.g. testMode true -> false —
 * apply on the next open, not minutes later. localStorage is only an
 * offline fallback; a successful fetch always wins. Never throws and
 * never blocks the app: failures keep cache/defaults.
 */
async function fetchAppConfig(): Promise<AppConfig> {
  // Admin App Control (Supabase platform_settings 'app_control') wins;
  // GitHub app-config.json is only a fallback (William 2026-12-14).
  try {
    const { data } = await supabase.from('platform_settings').select('value').eq('key', 'app_control').maybeSingle()
    if (data?.value) {
      const cfg = mergeAppConfig(data.value)
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cfg)) } catch { /* best-effort */ }
      publish(cfg)
      return cfg
    }
  } catch { /* fall through to GitHub file */ }
  try {
    const res = await fetch(`${CONFIG_URL}?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return current
    const cfg = mergeAppConfig(await res.json())
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cfg))
    } catch {
      // Cache write is best-effort only.
    }
    publish(cfg)
    return cfg
  } catch {
    return current
  }
}

export function loadAppConfig(): Promise<AppConfig> {
  if (!loadPromise) loadPromise = fetchAppConfig()
  return loadPromise
}

/** Force a fresh fetch (e.g. periodic refresh while the app stays open). */
export function refreshAppConfig(): Promise<AppConfig> {
  loadPromise = fetchAppConfig()
  return loadPromise
}

/** Subscribe to config changes. Returns an unsubscribe function. */
export function subscribeAppConfig(fn: (cfg: AppConfig) => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** React hook: current config, re-renders when the GitHub file loads. */
export function useAppConfig(): AppConfig {
  const [cfg, setCfg] = useState<AppConfig>(current)
  useEffect(() => {
    const fn = (next: AppConfig) => setCfg(next)
    listeners.add(fn)
    void loadAppConfig()
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return cfg
}

/** Compare "1.2.3" style versions. Returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff < 0 ? -1 : 1
  }
  return 0
}

/** True when `version` is older than `minVersion`. */
export function isVersionBelow(version: string, minVersion: string): boolean {
  return compareVersions(version, minVersion) < 0
}

/**
 * Exact version lock (William 2026-12-14): only the exact version set
 * in Admin App Control (Latest version) may run. Higher OR lower is
 * blocked — e.g. Admin 4.0.0 blocks 5.0.0, 3.0.0, 2.0.0 and 1.0.0.
 */
export function isVersionMismatch(version: string, requiredVersion: string): boolean {
  return compareVersions(version, requiredVersion) !== 0
}
