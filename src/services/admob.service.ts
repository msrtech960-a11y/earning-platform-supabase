// ---------------------------------------------------------------------------
// AdMob banners for the Android app.
//
// The app shows a banner ad at the TOP on Home, and at the BOTTOM on the
// other app pages (Tasks, Videos, Wallet, Deposit, Withdraw, Account).
// No ads on Login / Register / the public landing page.
//
// Ads are controlled from GitHub: `app-config.json` at the repo root
// (admob.enabled / admob.testMode / banner unit IDs per position).
// Editing that file changes ads live — no APK rebuild. Defaults are
// Google's official TEST IDs ("Test Ad" banners, no real money) until
// the owner puts real banner unit IDs in app-config.json and sets
// testMode false. The AdMob App ID (with `~`) lives in the Android
// manifest (scripts/inject-admob-manifest.cjs) — changing THAT one
// needs one APK rebuild.
//
// This service does NOTHING on the website (only inside the native app).
// Users are never paid for clicking ads — that would break AdMob policy.
// ---------------------------------------------------------------------------
import {
  AdMob,
  BannerAdPosition,
  BannerAdSize,
  RewardAdPluginEvents,
} from '@capacitor-community/admob'
import { getAppConfig, loadAppConfig, subscribeAppConfig } from '../lib/appConfig'
import type { AppConfig } from '../lib/appConfig'

// The owner's real AdMob App ID (manifest, baked in at APK build by
// scripts/inject-admob-manifest.cjs). Ad UNIT IDs (with `/`) come from
// app-config.json on GitHub and change live; defaults are Google's
// official TEST unit IDs until the owner pastes real ones + testMode false.
export const ADMOB_APP_ID = 'ca-app-pub-4847935678614446~6678638033'
export const ADMOB_BANNER_AD_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111'

export function isNativeApp(): boolean {
  // NOTE: window.Capacitor exists on the WEBSITE too (the bundled
  // @capacitor/core registers it), so presence alone is not enough —
  // isNativePlatform() is only true inside the real Android/iOS app.
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean }
    }
  ).Capacitor
  return cap?.isNativePlatform?.() === true
}

type BannerSpot = 'none' | 'top' | 'bottom'

function spotForRoute(path: string): BannerSpot {
  if (path === '/login' || path === '/register' || path === '/') return 'none'
  if (path === '/home') return 'top'
  return 'bottom'
}

let lastRoute = '/'
let appliedAdmobKey = ''
let watchingConfig = false
let initialized = false
let initializedForTesting: boolean | null = null
let currentSpot: BannerSpot = 'none'
let currentKey = ''
let initPromise: Promise<void> | null = null

function applyBodyClass(spot: BannerSpot) {
  document.body.classList.toggle('has-ad-top', spot === 'top')
  document.body.classList.toggle('has-ad-bottom', spot === 'bottom')
}

async function hideBanners() {
  try {
    await AdMob.removeBanner()
  } catch {
    // No banner was showing — nothing to remove.
  }
  currentSpot = 'none'
  currentKey = ''
  applyBodyClass('none')
}

async function showSpot(spot: BannerSpot) {
  const { admob } = getAppConfig()
  if (!admob.enabled || spot === 'none') {
    if (currentSpot !== 'none') await hideBanners()
    return
  }
  const adId = spot === 'top' ? admob.bannerTopUnitId : admob.bannerBottomUnitId
  // Re-show when the spot, unit ID or test mode changed via app-config.
  const key = `${spot}|${adId}|${admob.testMode}`
  if (key === currentKey) return
  await hideBanners()
  await AdMob.showBanner({
    adId,
    adSize: BannerAdSize.BANNER,
    position:
      spot === 'top' ? BannerAdPosition.TOP_CENTER : BannerAdPosition.BOTTOM_CENTER,
    margin: 0,
    isTesting: admob.testMode,
  })
  currentSpot = spot
  currentKey = key
  applyBodyClass(spot)
}

function admobKey(cfg: AppConfig): string {
  const a = cfg.admob
  return [a.enabled, a.testMode, a.bannerTopUnitId, a.bannerBottomUnitId].join('|')
}

/**
 * Re-apply ads when the GitHub config changes under us (testMode flip,
 * new unit IDs, enabled toggle): re-initialise AdMob and re-show the
 * current route's banner with the NEW values, no navigation needed.
 */
export async function refreshAds(): Promise<void> {
  if (!isNativeApp()) return
  const cfg = getAppConfig()
  if (admobKey(cfg) === appliedAdmobKey) return
  appliedAdmobKey = admobKey(cfg)
  if (!cfg.admob.enabled) {
    if (currentSpot !== 'none') await hideBanners()
    return
  }
  await AdMob.initialize({ initializeForTesting: cfg.admob.testMode })
  initialized = true
  initializedForTesting = cfg.admob.testMode
  currentKey = '' // force re-show with new unit/testMode
  await showSpot(spotForRoute(lastRoute))
}

/** Watch config for changes (idempotent; call once at app start). */
export function watchConfigForAds(): void {
  if (watchingConfig || !isNativeApp()) return
  watchingConfig = true
  subscribeAppConfig(() => {
    void refreshAds().catch(() => {})
  })
}

/** Initialise AdMob once (native app only), then show the banner for the
 *  current route. Waits for the GitHub app-config first so the owner's
 *  enabled/testMode/unit IDs apply from the very first banner. Safe to
 *  call repeatedly — it no-ops after the first run. */
export function initAds(path: string): Promise<void> {
  lastRoute = path
  if (!isNativeApp()) return Promise.resolve()
  if (!initPromise) {
    initPromise = (async () => {
      const cfg = await loadAppConfig()
      if (!cfg.admob.enabled) return
      await AdMob.initialize({ initializeForTesting: cfg.admob.testMode })
      initialized = true
      initializedForTesting = cfg.admob.testMode
      appliedAdmobKey = admobKey(cfg)
      await showSpot(spotForRoute(path))
    })().catch(() => {
      initPromise = null
    })
  }
  return initPromise
}

/** Switch the banner for a new route (native app only). Re-reads the
 *  loaded config each time, so disabling ads / changing unit IDs in
 *  app-config.json takes effect on the next navigation. */
export async function updateAdsForRoute(path: string): Promise<void> {
  lastRoute = path
  if (!isNativeApp()) return
  const cfg = await loadAppConfig()
  if (initialized && admobKey(cfg) !== appliedAdmobKey) {
    await refreshAds()
    return
  }
  if (!cfg.admob.enabled) {
    if (currentSpot !== 'none') await hideBanners()
    return
  }
  if (!initialized || initializedForTesting !== cfg.admob.testMode) {
    // First run, or testMode flipped in config — (re)initialise.
    initialized = false
    initPromise = null
    await initAds(path)
    return
  }
  await showSpot(spotForRoute(path))
}

// ---------------------------------------------------------------------------
// Interstitial (full-screen) + rewarded ads.
//
// Unit IDs + on/off switches come from app-config.json on GitHub
// (admob.interstitialUnitId / interstitialEnabled, rewardedUnitId /
// rewardedEnabled, testMode). Native app only; every failure is caught
// so ads can NEVER break the app flow or block a submission.
// ---------------------------------------------------------------------------

const INTERSTITIAL_MIN_GAP_MS = 3 * 60 * 1000
let lastInterstitialAt = 0
let interstitialBusy = false

/** Make sure AdMob is initialised (config loaded first). */
async function ensureInitialized(): Promise<boolean> {
  const cfg = await loadAppConfig()
  if (!cfg.admob.enabled) return false
  if (!initialized || initializedForTesting !== cfg.admob.testMode) {
    await AdMob.initialize({ initializeForTesting: cfg.admob.testMode })
    initialized = true
    initializedForTesting = cfg.admob.testMode
  }
  return true
}

/**
 * Show a full-screen interstitial, at most once per 3 minutes.
 * Fire-and-forget: call AFTER a successful submission's UI feedback;
 * it never throws and never blocks the caller.
 */
export function showInterstitialAd(): void {
  if (!isNativeApp() || interstitialBusy) return
  if (Date.now() - lastInterstitialAt < INTERSTITIAL_MIN_GAP_MS) return
  interstitialBusy = true
  void (async () => {
    try {
      const { admob } = await loadAppConfig()
      if (!admob.enabled || !admob.interstitialEnabled) return
      if (!(await ensureInitialized())) return
      await AdMob.prepareInterstitial({
        adId: admob.interstitialUnitId,
        isTesting: admob.testMode,
      })
      await AdMob.showInterstitial()
      lastInterstitialAt = Date.now()
    } catch {
      // No ad filled / offline / dismissed early — silently skip.
    } finally {
      interstitialBusy = false
    }
  })()
}

let rewardedBusy = false

/**
 * Show a rewarded ad. Resolves true if the user watched enough to earn
 * the reward, false otherwise (closed early, no fill, disabled, web).
 * NOTE: watching credits NO Taka by itself — any reward is a separate
 * owner decision wired elsewhere.
 */
export async function showRewardedAd(): Promise<boolean> {
  if (!isNativeApp() || rewardedBusy) return false
  rewardedBusy = true
  try {
    const { admob } = await loadAppConfig()
    if (!admob.enabled || !admob.rewardedEnabled) return false
    if (!(await ensureInitialized())) return false
    await AdMob.prepareRewardVideoAd({
      adId: admob.rewardedUnitId,
      isTesting: admob.testMode,
    })
    return await new Promise<boolean>((resolve) => {
      let settled = false
      const handles: { remove: () => Promise<void> }[] = []
      const finish = (watched: boolean) => {
        if (settled) return
        settled = true
        handles.forEach((h) => void h.remove().catch(() => {}))
        resolve(watched)
      }
      const timer = setTimeout(() => finish(false), 180000)
      void AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
        clearTimeout(timer)
        finish(true)
      }).then((h) => handles.push(h))
      void AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
        clearTimeout(timer)
        // Give a Rewarded event that fires just before dismiss a beat.
        setTimeout(() => finish(false), 500)
      }).then((h) => handles.push(h))
      AdMob.showRewardVideoAd()
        .then(() => {
          clearTimeout(timer)
          finish(true)
        })
        .catch(() => {
          clearTimeout(timer)
          finish(false)
        })
    })
  } catch {
    return false
  } finally {
    rewardedBusy = false
  }
}
