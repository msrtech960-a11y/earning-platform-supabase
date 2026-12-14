// ---------------------------------------------------------------------------
// OfflineOverlay — APP ONLY (William 2026-12-14).
//
// When the internet drops while the user is INSIDE the Android app, a
// beautiful animated "No Internet Connection" page covers the app until
// the connection returns, then it disappears by itself. This never shows
// on the website — it renders only on the native platform. (Opening the
// app with no internet at all is handled by app-shell/index.html, which
// shows the same design before the website even loads. Net back = the
// page lifts by itself; the user never has to restart the app.)
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { AndroidSettings, NativeSettings } from '@capgo/capacitor-native-settings'
import { RefreshCw, Wifi, WifiOff } from 'lucide-react'

async function probeOnline(): Promise<boolean> {
  try {
    await fetch(`${window.location.origin}/?probe=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
    })
    return true
  } catch {
    return false
  }
}

export function OfflineOverlay() {
  const [offline, setOffline] = useState(false)
  const [checking, setChecking] = useState(false)
  const [settingsNote, setSettingsNote] = useState(false)
  const timer = useRef<number | null>(null)

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current)
      timer.current = null
    }
  }, [])

  // While the offline page is up, quietly re-check every 3 seconds so it
  // lifts by itself the moment the internet comes back.
  const startTimer = useCallback(() => {
    stopTimer()
    timer.current = window.setInterval(async () => {
      if (await probeOnline()) {
        stopTimer()
        setOffline(false)
      }
    }, 3000)
  }, [stopTimer])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const goOffline = () => {
      setOffline(true)
      startTimer()
    }
    const goOnline = async () => {
      // The 'online' event can fire before data actually flows, so
      // confirm with a real probe before lifting the page.
      if (await probeOnline()) {
        stopTimer()
        setOffline(false)
      }
    }
    if (!navigator.onLine) goOffline()
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
      stopTimer()
    }
  }, [startTimer, stopTimer])

  if (!Capacitor.isNativePlatform() || !offline) return null

  const retry = async () => {
    setChecking(true)
    const ok = await probeOnline()
    setChecking(false)
    if (ok) {
      stopTimer()
      setOffline(false)
    }
  }

  // Open the phone's Wi-Fi / mobile-data settings so the user can
  // connect without leaving to hunt through the phone (William
  // 2026-12-14). Wireless settings shows Wi-Fi and mobile networks
  // together; fall back to the Wi-Fi page, and on old APKs without
  // the plugin, show a short instruction instead.
  const openSettings = async () => {
    try {
      const res = await NativeSettings.openAndroid({ option: AndroidSettings.Wireless })
      if (res?.status) return
      const wifi = await NativeSettings.openAndroid({ option: AndroidSettings.Wifi })
      if (!wifi?.status) setSettingsNote(true)
    } catch {
      setSettingsNote(true)
    }
  }

  return (
    <div className="offline-overlay" role="alertdialog" aria-label="No Internet Connection">
      <div className="offline-card">
        <div className="offline-icon-wrap">
          <span className="offline-ring offline-ring-1" />
          <span className="offline-ring offline-ring-2" />
          <span className="offline-ring offline-ring-3" />
          <div className="ico-3d ico-3d-gold offline-icon">
            <WifiOff />
          </div>
          <span className="offline-dot offline-dot-1" />
          <span className="offline-dot offline-dot-2" />
          <span className="offline-dot offline-dot-3" />
        </div>
        <h1>No Internet Connection</h1>
        <p>
          Your internet connection was lost. Please turn on mobile data or
          Wi-Fi — TazUp will continue automatically when you are back online.
        </p>
        <div className="offline-bars" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <button type="button" className="offline-connect" onClick={openSettings}>
          <Wifi size={19} />
          Connect Internet
        </button>
        <button type="button" className="offline-tryagain" onClick={retry} disabled={checking}>
          <RefreshCw className={checking ? 'offline-spin' : undefined} size={17} />
          {checking ? 'Checking…' : 'Try Again'}
        </button>
        {settingsNote && (
          <p className="offline-note">
            Please turn on Wi-Fi or mobile data from your phone settings,
            then come back to TazUp.
          </p>
        )}
        <div className="offline-brand">
          Taz<span>Up</span>
        </div>
      </div>
    </div>
  )
}
