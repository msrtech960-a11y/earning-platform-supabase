// ---------------------------------------------------------------------------
// AppDownloadPrompt — website-only prompts to download the TazUp Android app.
// William (2026-12-13): landing page shows a download popup; logged-in web
// users (computer + mobile browser) see a slim banner at the top. NEVER
// inside the native app (isNativeApp guard). Dismissal remembered 7 days;
// landing popup also only once per browser session.
// Download URL: platform_settings.apk_download_url (Admin -> Settings),
// fallback = direct APK asset from latest GitHub release. William
// (2026-12-14): the downloaded file must be named tazup.apk, not
// app-debug.apk. The release asset is renamed by the Android workflow;
// until the first release carrying tazup.apk exists, that URL 404s, so
// resolve against the GitHub API and only switch once the asset is
// really there — the download never breaks in between.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Download, Smartphone, X } from 'lucide-react'
import { fetchSettings } from '../lib/data'
import { isNativeApp } from '../services/admob.service'

const RELEASE_BASE =
  'https://github.com/msrtech960-a11y/earning-platform-supabase/releases/latest/download'
const TAZUP_URL = `${RELEASE_BASE}/tazup.apk`
const FALLBACK_URL = `${RELEASE_BASE}/app-debug.apk`

/** True for our own latest-release URLs (either asset name) — those are
 *  auto-resolved to tazup.apk as soon as the asset exists, even if an
 *  old app-debug.apk link was saved in Admin settings. */
export function isAutoApkUrl(url: string): boolean {
  return url.trim() === FALLBACK_URL || url.trim() === TAZUP_URL
}

async function resolveReleaseApkUrl(): Promise<string> {
  try {
    const res = await fetch(
      'https://api.github.com/repos/msrtech960-a11y/earning-platform-supabase/releases/latest',
      { headers: { Accept: 'application/vnd.github+json' } },
    )
    if (!res.ok) return FALLBACK_URL
    const data = (await res.json()) as { assets?: { name?: string }[] }
    const names = (data.assets ?? []).map((a) => a.name)
    return names.includes('tazup.apk') ? TAZUP_URL : FALLBACK_URL
  } catch {
    return FALLBACK_URL
  }
}
const LOGO =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png'
const DISMISS_KEY = 'tazup-apk-prompt-dismissed-at'
const SESSION_KEY = 'tazup-apk-popup-shown'
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000

let cachedUrl: string | null = null

export function useApkUrl(): string {
  const [url, setUrl] = useState(cachedUrl ?? FALLBACK_URL)
  useEffect(() => {
    if (cachedUrl) return
    let cancelled = false
    void (async () => {
      const settings = await fetchSettings()
      const v = settings['apk_download_url']
      const adminUrl = typeof v === 'string' ? v.trim() : ''
      cachedUrl =
        adminUrl && !isAutoApkUrl(adminUrl)
          ? adminUrl
          : await resolveReleaseApkUrl()
      if (!cancelled) setUrl(cachedUrl)
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return url
}

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0)
    return Number.isFinite(at) && at > 0 && Date.now() - at < SEVEN_DAYS
  } catch {
    return false
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()))
  } catch {
    /* storage unavailable — prompt just shows again next time */
  }
}

/** Landing page popup — once per session, dismissible for 7 days. */
export function AppDownloadPopup() {
  const url = useApkUrl()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (isNativeApp() || dismissedRecently()) return
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return
      sessionStorage.setItem(SESSION_KEY, '1')
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(() => setOpen(true), 1200)
    return () => window.clearTimeout(t)
  }, [])

  if (!open || isNativeApp()) return null

  const close = () => {
    rememberDismissal()
    setOpen(false)
  }

  return (
    <div className="apk-popup-backdrop" role="dialog" aria-modal="true" aria-label="Download the TazUp app">
      <div className="apk-popup">
        <button className="apk-popup-close" type="button" onClick={close} aria-label="Close">
          <X size={18} />
        </button>
        <img className="apk-popup-logo" src={LOGO} alt="TazUp logo" />
        <h2>Get the TazUp app</h2>
        <p>
          Earn faster on your phone — tasks, videos and withdrawals in the
          TazUp Android app. Free download, same account.
        </p>
        <a
          className="apk-popup-btn"
          href={url}
          onClick={close}
        >
          <Download size={18} /> Download App
        </a>
        <button className="apk-popup-later" type="button" onClick={close}>
          Maybe later
        </button>
      </div>
    </div>
  )
}

/** Slim top banner for logged-in web users (desktop + mobile browser). */
export function AppDownloadBanner() {
  const url = useApkUrl()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (isNativeApp() || dismissedRecently()) return
    setVisible(true)
  }, [])

  if (!visible || isNativeApp()) return null

  const close = () => {
    rememberDismissal()
    setVisible(false)
  }

  return (
    <div className="apk-banner">
      <img src={LOGO} alt="" />
      <span className="apk-banner-text">
        <strong>TazUp app</strong>
        <small>Earn on your phone — free Android app</small>
      </span>
      <a
        className="apk-banner-btn"
        href={url}
        onClick={close}
      >
        <Smartphone size={15} /> Download
      </a>
      <button className="apk-banner-close" type="button" onClick={close} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  )
}
