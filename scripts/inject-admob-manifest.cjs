// ---------------------------------------------------------------------------
// Inject the AdMob App ID into the Android manifest.
//
// The Android project is generated in CI by `npx cap add android`, so the
// manifest edit cannot live in a committed android/ folder — this script
// does it on every build instead. It reads the App ID from
// src/services/admob.service.ts (ADMOB_APP_ID) so there is one source
// of truth, and inserts the meta-data before </application> if missing.
//
// Usage: node scripts/inject-admob-manifest.js
// ---------------------------------------------------------------------------
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const servicePath = path.join(root, 'src', 'services', 'admob.service.ts')
const manifestPath = path.join(
  root,
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml',
)

const service = fs.readFileSync(servicePath, 'utf8')
const match = service.match(/ADMOB_APP_ID\s*=\s*'([^']+)'/)
if (!match) {
  console.error('ADMOB_APP_ID not found in src/services/admob.service.ts')
  process.exit(1)
}
const appId = match[1]

let manifest = fs.readFileSync(manifestPath, 'utf8')
if (manifest.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  console.log('AdMob App ID already in AndroidManifest.xml — nothing to do.')
  require('./inject-unity-ads.cjs')
  process.exit(0)
}

const meta = [
  '        <meta-data',
  '            android:name="com.google.android.gms.ads.APPLICATION_ID"',
  `            android:value="${appId}" />`,
  '',
].join('\n')

if (!manifest.includes('</application>')) {
  console.error('</application> not found in AndroidManifest.xml')
  process.exit(1)
}
manifest = manifest.replace('    </application>', `${meta}    </application>`)
fs.writeFileSync(manifestPath, manifest)
console.log(`Injected AdMob App ID ${appId} into AndroidManifest.xml`)

// Also inject the custom Unity Ads plugin (same CI step, no workflow
// edit needed). Unity IDs/placements come from app-config.json.
require('./inject-unity-ads.cjs')
