// ---------------------------------------------------------------------------
// AppDownloadPrompt — website-only prompts to download the TazUp Android app.
// William (2026-12-13): landing page shows a download popup; logged-in web
// users (computer + mobile browser) see a slim banner at the top. NEVER
// inside the native app (isNativeApp guard). Dismissal remembered 7 days;
// landing popup also only once per browser session.
// Download URL: platform_settings.apk_download_url (Admin -> Settings),
// fallback = GitHub releases latest page.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react'
import { Download, Smartphone, X } from 'lucide-react'
import { fetchSettings } from '../lib/data'
import { isNativeApp } from '../services/admob.service'

const FALLBACK_URL =
  'https://github.com/msrtech960-a11y/earning-platform-supabase/releases/latest'
const LOGO =
  'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/site-images/tazup-icon.png'
const DISMISS_KEY = 'tazup-apk-prompt-dismissed-at'
const SESSION_KEY = 'tazup-apk-popup-shown'
const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000

let cachedUrl: string | null = null

function useApkUrl(): string {
  const [url, setUrl] = useState(cachedUrl ?? FALLBACK_URL)
  useEffect(() => {
    if (cachedUrl) return
    let cancelled = false
    void fetchSettings().then((settings) => {
      const v = settings['apk_download_url']
      cachedUrl = typeof v === 'string' && v.trim() ? v.trim() : FALLBACK_URL
      if (!cancelled) setUrl(cachedUrl)
    })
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
          target="_blank"
          rel="noopener noreferrer"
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
        target="_blank"
        rel="noopener noreferrer"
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
