// ---------------------------------------------------------------------------
// AdMob banners for the Android app.
//
// The app shows a banner ad at the TOP on Home, and at the BOTTOM on the
// other app pages (Tasks, Videos, Wallet, Deposit, Withdraw, Account).
// No ads on Login / Register / the public landing page.
//
// TEST ADS for now: these are Google's official test IDs, so the app
// shows test banners ("Test Ad") and no real money is involved.
// To switch on REAL ads, replace the two IDs below with the real ones
// from William's AdMob account (App ID + banner ad unit ID) and rebuild
// the APK. The AdMob App ID also lives in the Android manifest — see
// scripts/inject-admob-manifest.js (it uses the same test ID for now).
//
// This service does NOTHING on the website (only inside the native app).
// Users are never paid for clicking ads — that would break AdMob policy.
// ---------------------------------------------------------------------------
import { AdMob, BannerAdPosition, BannerAdSize } from '@capacitor-community/admob'

// Google's official test IDs — safe to ship, show "Test Ad" banners.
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
let currentSpot: BannerSpot = 'none'
let initPromise: Promise<void> | null = null

function applyBodyClass(spot: BannerSpot) {
  document.body.classList.toggle('has-ad-top', spot === 'top')
  document.body.classList.toggle('has-ad-bottom', spot === 'bottom')
}

async function showBannerAt(spot: 'top' | 'bottom') {
  await AdMob.showBanner({
    adId: ADMOB_BANNER_AD_UNIT_ID,
    adSize: BannerAdSize.BANNER,
    position:
      spot === 'top' ? BannerAdPosition.TOP_CENTER : BannerAdPosition.BOTTOM_CENTER,
    margin: 0,
    isTesting: true,
  })
  currentSpot = spot
  applyBodyClass(spot)
}

async function hideBanners() {
  try {
    await AdMob.removeBanner()
  } catch {
    // No banner was showing — nothing to remove.
  }
  currentSpot = 'none'
  applyBodyClass('none')
}

async function showSpot(spot: BannerSpot) {
  if (spot === currentSpot) return
  if (spot === 'none') {
    await hideBanners()
    return
  }
  await hideBanners()
  await showBannerAt(spot)
}

/** Initialise AdMob once (native app only), then show the banner for the
 *  current route. Safe to call repeatedly — it no-ops after the first run. */
export function initAds(path: string): Promise<void> {
  if (!isNativeApp()) return Promise.resolve()
  if (!initPromise) {
    initPromise = AdMob.initialize({ initializeForTesting: true })
      .then(async () => {
        initialized = true
        await showSpot(spotForRoute(path))
      })
      .catch(() => {
        initPromise = null
      })
  }
  return initPromise
}

/** Switch the banner for a new route (native app only). */
export async function updateAdsForRoute(path: string): Promise<void> {
  if (!isNativeApp()) return
  if (!initialized) {
    await initAds(path)
    return
  }
  await showSpot(spotForRoute(path))
}
