# TazUp App Control File — `app-config.json`

**This ONE file controls the TazUp app.** Edit it on the GitHub website and the
change reaches every user's app automatically within a few minutes.
No app rebuild (no new APK) is needed for anything in this file.

**এই একটা ফাইল দিয়েই পুরো অ্যাপ কন্ট্রোল করা যায়।** GitHub ওয়েবসাইটে এই ফাইলটা
এডিট করলেই কয়েক মিনিটের মধ্যে সব ইউজারের অ্যাপে পরিবর্তন পৌঁছে যাবে।
নতুন APK বানানো লাগবে না।

## How to edit (কীভাবে এডিট করবেন)

1. Open this file on GitHub: `app-config.json`
2. Click the ✏️ pencil icon (top right of the file).
3. Change the value you want (keep the quotes `" "` and commas `,` exactly as they are).
4. Click **Commit changes** → **Commit changes** again.
5. Done. Users get the change next time they open the app (max ~5 minutes delay).

⚠️ Only change the values. Do not delete lines, quotes or commas — if the file
breaks, the app safely falls back to the built-in defaults, but your change
will not apply until the file is fixed.

## Fields (প্রতিটা ফিল্ড কী করে)

| Field | What it does |
|---|---|
| `appVersion` | The current app version shown in Account page footer: "TazUp v1.0.0". Change it when you release a new APK. |
| `minVersion` | Minimum allowed app version. If a user's installed app is OLDER than this, they see a blocking "Update required" popup. Example: set `"1.1.0"` to force everyone below 1.1.0 to update. |
| `updateUrl` | Download link for the new APK (e.g. the GitHub Release link). The update popup button opens this link. |
| `maintenance.enabled` | `true` = show a maintenance banner on top of every page. `false` = hide it. |
| `maintenance.message` | The banner text, e.g. `"We are updating TazUp. Back in 1 hour."` |
| `adNetwork` | `"unity"` = Unity Ads, `"admob"` = AdMob. Switch anytime, no new APK (Unity needs the new APK once; old APKs fall back to AdMob if enabled). |
| `unity.enabled` | `true` = Unity Ads ON. `false` = Unity completely OFF. |
| `unity.testMode` | `true` = Unity TEST ads. `false` = REAL ads. |
| `unity.gameId` | Unity Game ID (Android), e.g. `5594660`. |
| `unity.bannerEnabled` / `unity.interstitialEnabled` / `unity.rewardedEnabled` | Per-format on/off for Unity. |
| `unity.bannerPlacement` / `unity.interstitialPlacement` / `unity.rewardedPlacement` | Unity placement IDs, e.g. `Banner`, `Interstitial_Android`, `Rewarded_Android`. |
| `admob.enabled` | `true` = ALL AdMob ads ON in the app. `false` = ads completely OFF. |
| `admob.testMode` | `true` = Google TEST ads (safe, no real money). `false` = REAL ads. Set `false` ONLY after real ad unit IDs are put in below. |
| `admob.appId` | Your AdMob **App ID** (with `~`). For reference only — see warning below. |
| `admob.bannerTopUnitId` | Banner ad **unit ID** (with `/`) for the TOP banner (Home page). |
| `admob.bannerBottomUnitId` | Banner ad **unit ID** (with `/`) for the BOTTOM banner (other pages). |
| `admob.bannerEnabled` | `true` = AdMob banners ON. |
| `admob.interstitialEnabled` | `true` = full-screen ad after a successful task/video submission (max once per 3 minutes). `false` = never show it. |
| `admob.interstitialUnitId` | Interstitial ad **unit ID** (with `/`). |
| `admob.rewardedEnabled` | `true` = show the "🎁 Watch ad" button on Home (Worker mode). `false` = button hidden. Watching gives no Taka by itself. |
| `admob.rewardedUnitId` | Rewarded ad **unit ID** (with `/`). |
| `features.videos` | `false` hides the Videos tab. |
| `features.tasks` | `false` hides the Tasks tab. |
| `features.videoCampaigns` | `false` hides video campaigns (Videos page shows "coming soon"). |
| `features.referrals` | `false` hides the Refer & earn section in Account. |
| `features.publisherMode` | `false` hides the Worker/Publisher switch; everyone stays Worker. |

## AdMob notes (গুরুত্বপূর্ণ)

### App ID (`~`) vs Unit ID (`/`) — দুটো আলাদা জিনিস!

- **App ID** has a `~` in the middle, e.g. `ca-app-pub-4847935678614446~6678638033`.
  There is ONE App ID for the whole app. It is already set inside the app.
- **Ad unit ID** has a `/` in the middle, e.g. `ca-app-pub-4847935678614446/1234567890`.
  Each ad type (Banner, Interstitial, Rewarded) needs its OWN unit ID.
- ⚠️ Do NOT paste the App ID (`~`) into the unit ID fields — ads will not load.
  In AdMob, create ad units first: **Apps → TazUp → Ad units → Add ad unit**
  (Banner / Interstitial / Rewarded), then copy each unit ID (with `/`).

### Where to paste what (কোথায় কী বসাবেন)

| AdMob gives you | Paste it in `app-config.json` |
|---|---|
| App ID (`~`) | `admob.appId` — reference only, see below |
| Banner unit ID (`/`) | `admob.bannerTopUnitId` and `admob.bannerBottomUnitId` (same ID in both is OK, or two different units) |
| Interstitial unit ID (`/`) | `admob.interstitialUnitId` |
| Rewarded unit ID (`/`) | `admob.rewardedUnitId` |

### Test ads vs real ads (টেস্ট অ্যাড / আসল অ্যাড)

- `"testMode": true` → Google TEST ads everywhere (safe, earn no money).
  Keep this ON while testing the app yourself.
- `"testMode": false` → REAL ads. Do this ONLY after real unit IDs (with `/`)
  are pasted above. Never click your own real ads — Google can ban the account.
- The unit IDs in the file right now are **Google's official TEST unit IDs**.

### On/off switches (true/false)

- `"enabled": false` turns ALL ads off instantly.
- `"interstitialEnabled": false` turns off only the full-screen ad.
- `"rewardedEnabled": true` shows the "🎁 Watch ad" button on Home.
  Watching it credits NO Taka — it only supports TazUp.

### App ID change = new APK

- ⚠️ The App ID (`~`) is baked into the Android app at build time.
  Editing `admob.appId` in this file alone changes NOTHING in the app —
  a new APK must be built for a new App ID. Unit IDs (`/`) and all
  true/false switches change live from this file, no rebuild.

## Version notes

- Version format is always `"MAJOR.MINOR.PATCH"`, e.g. `"1.0.0"`, `"1.1.0"`, `"2.0.0"`.
- To force an update: build the new APK, put its download link in `updateUrl`,
  set `appVersion` to the new version, and raise `minVersion` to it.
  Old apps then show the update popup and cannot continue until updated.
