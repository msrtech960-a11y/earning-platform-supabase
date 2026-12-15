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
  appId: 'com.tazup.app',
  appName: 'TazUp',
  // Bundled shell: checks internet FIRST. Offline = straight to the
  // "No Internet Connection" page (website link never flashes).
  // Online = opens the live website inside the app.
  webDir: 'app-shell',
  server: {
    cleartext: false,
    allowNavigation: [
      'tazup.pages.dev',
      'earning-platform-supabase.pages.dev',
      'earning-platform.pages.dev',
    ],
    errorPath: 'offline.html',
  },
  plugins: {
    // Keyboard must not resize/push the layout (bottom nav stays at
    // the bottom). Takes effect in an APK that includes
    // @capacitor/keyboard; the website CSS keyboard guard already
    // handles it in the current app without a rebuild.
    Keyboard: {
      resize: 'none',
    },
  },
}

export default config
