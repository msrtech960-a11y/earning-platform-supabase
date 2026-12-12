// ---------------------------------------------------------------------------
// App config — ONE file on GitHub controls the TazUp app.
//
// The owner edits `app-config.json` at the repo root on the GitHub
// website (feature on/off, AdMob banner unit IDs, app version,
// maintenance banner) and every app picks it up within ~5 minutes.
// No APK rebuild is needed for config changes. See app-config.README.md.
//
// Safety: built-in defaults below are identical to the file. If the
// fetch fails (offline, GitHub down, broken JSON), the app keeps working
// exactly as before with defaults / the last cached config.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'

export interface AppConfig {
  appVersion: string
  minVersion: string
  updateUrl: string
  maintenance: { enabled: boolean; message: string }
  admob: {
    enabled: boolean
    testMode: boolean
    /** AdMob App ID (with `~`). Informational here — the real one is
     *  baked into the Android manifest at build time; changing it in
     *  this file alone does nothing until a new APK is built. */
    appId: string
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
  appVersion: '1.0.0',
  minVersion: '1.0.0',
  updateUrl: '',
  maintenance: { enabled: false, message: '' },
  admob: {
    enabled: true,
    testMode: true,
    appId: 'ca-app-pub-4847935678614446~6678638033',
    bannerTopUnitId: 'ca-app-pub-3940256099942544/6300978111',
    bannerBottomUnitId: 'ca-app-pub-3940256099942544/6300978111',
    interstitialEnabled: true,
    interstitialUnitId: 'ca-app-pub-3940256099942544/1033173712',
    rewardedEnabled: false,
    rewardedUnitId: 'ca-app-pub-3940256099942544/5224354917',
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

/** Merge a (possibly partial / broken) fetched config over the defaults. */
export function mergeAppConfig(raw: unknown): AppConfig {
  const d = DEFAULT_APP_CONFIG
  if (!isRecord(raw)) return d
  const maintenance = isRecord(raw.maintenance) ? raw.maintenance : {}
  const admob = isRecord(raw.admob) ? raw.admob : {}
  const features = isRecord(raw.features) ? raw.features : {}
  return {
    appVersion: str(raw.appVersion, d.appVersion),
    minVersion: str(raw.minVersion, d.minVersion),
    updateUrl: typeof raw.updateUrl === 'string' ? raw.updateUrl.trim() : d.updateUrl,
    maintenance: {
      enabled: bool(maintenance.enabled, d.maintenance.enabled),
      message:
        typeof maintenance.message === 'string' ? maintenance.message : d.maintenance.message,
    },
    admob: {
      enabled: bool(admob.enabled, d.admob.enabled),
      testMode: bool(admob.testMode, d.admob.testMode),
      appId: str(admob.appId, d.admob.appId),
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
 * Fetch the GitHub control file once per app start. Cache-bust bucketed
 * to 5 minutes so edits appear quickly without hammering GitHub.
 * Never throws and never blocks the app: failures keep cache/defaults.
 */
export function loadAppConfig(): Promise<AppConfig> {
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const bucket = Math.floor(Date.now() / (5 * 60 * 1000))
        const res = await fetch(`${CONFIG_URL}?t=${bucket}`, { cache: 'no-store' })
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
    })()
  }
  return loadPromise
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
