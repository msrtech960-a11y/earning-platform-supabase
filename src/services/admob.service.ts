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
import { AdMob, BannerAdPosition, BannerAdSize } from '@capacitor-community/admob'
import { getAppConfig, loadAppConfig } from '../lib/appConfig'

// Google's official test App ID (manifest) — banner unit IDs come from
// app-config.json, whose defaults are Google's test banner ID.
export const ADMOB_APP_ID = 'ca-app-pub-3940256099942544~3347511713'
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

/** Initialise AdMob once (native app only), then show the banner for the
 *  current route. Waits for the GitHub app-config first so the owner's
 *  enabled/testMode/unit IDs apply from the very first banner. Safe to
 *  call repeatedly — it no-ops after the first run. */
export function initAds(path: string): Promise<void> {
  if (!isNativeApp()) return Promise.resolve()
  if (!initPromise) {
    initPromise = (async () => {
      const cfg = await loadAppConfig()
      if (!cfg.admob.enabled) return
      await AdMob.initialize({ initializeForTesting: cfg.admob.testMode })
      initialized = true
      initializedForTesting = cfg.admob.testMode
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
  if (!isNativeApp()) return
  const cfg = await loadAppConfig()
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
