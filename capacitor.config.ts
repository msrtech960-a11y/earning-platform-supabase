// ---------------------------------------------------------------------------
// Capacitor config — the Android app.
//
// The app loads the LIVE website from the Cloudflare Pages auto-deploy
// link, so every website update appears in the app automatically — no
// app rebuild is needed when the website changes. Only a domain change
// or a native change (AdMob IDs, app name/icon) needs a new APK.
//
// When the custom domain is ready, change server.url to the custom
// domain and rebuild the APK once. The pages.dev link keeps working
// either way, so already-installed apps never break.
// ---------------------------------------------------------------------------
import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.earningplatform.app',
  appName: 'Earning Platform',
  webDir: 'dist',
  server: {
    url: 'https://earning-platform-supabase.pages.dev/',
    cleartext: false,
  },
}

export default config
