import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { Capacitor } from '@capacitor/core'
import { initCurrencyRate } from './lib/currency'

// Desktop layout is WEB-only: the native app always keeps the mobile
// shape (480px column + bottom nav), whatever the screen width.
document.body.classList.toggle('is-native', Capacitor.isNativePlatform())

// Deep-link fix: the app uses HashRouter, so a direct link like
// /login loads index.html with an empty hash and shows the landing
// page instead of the form. If the path itself names an app route,
// move it into the hash before React mounts, so /login opens the
// login form (and /register?ref=CODE keeps its referral code).
const KNOWN_FIRST_SEGMENTS = new Set([
  'about', 'how-it-works', 'terms', 'privacy', 'login', 'register',
  'home', 'tasks', 'create-task', 'videos', 'wallet', 'transactions',
  'withdraw', 'deposit', 'account', 'support', 'admin',
])
const deepPath = window.location.pathname.replace(/\/+$/, '')
if (!window.location.hash && deepPath) {
  const first = deepPath.slice(1).split('/')[0]
  if (KNOWN_FIRST_SEGMENTS.has(first)) {
    window.location.hash = `#${deepPath}${window.location.search}`
  }
}

void initCurrencyRate()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// build trigger: app shell offline-flash fix

// splash
// 2026-12-14: Admin App Control + new APK build trigger.

// auth clean design live
