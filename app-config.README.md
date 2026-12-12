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
| `admob.enabled` | `true` = AdMob banner ads ON in the app. `false` = ads completely OFF. |
| `admob.testMode` | `true` = Google TEST ads (safe, no real money). Set `false` ONLY when real ad unit IDs are put in below. |
| `admob.bannerTopUnitId` | AdMob banner ad unit ID for the TOP banner (Home page). |
| `admob.bannerBottomUnitId` | AdMob banner ad unit ID for the BOTTOM banner (other pages). |
| `features.videos` | `false` hides the Videos tab. |
| `features.tasks` | `false` hides the Tasks tab. |
| `features.videoCampaigns` | `false` hides video campaigns (Videos page shows "coming soon"). |
| `features.referrals` | `false` hides the Refer & earn section in Account. |
| `features.publisherMode` | `false` hides the Worker/Publisher switch; everyone stays Worker. |

## AdMob notes (গুরুত্বপূর্ণ)

- The IDs in the file now are **Google's official TEST IDs** — they show
  "Test Ad" banners and earn no money. Safe for testing.
- When your real AdMob account is ready: paste your real **banner ad unit IDs**
  into `bannerTopUnitId` / `bannerBottomUnitId` and set `"testMode": false`.
  This works live, no rebuild.
- ⚠️ The AdMob **App ID** (the one with `~`, like `ca-app-pub-xxxx~yyyy`) lives
  inside the Android app manifest. Changing the App ID needs ONE new APK build.
  Banner unit IDs (with `/`) change live from this file.
- Never click your own ads — Google can ban the AdMob account.

## Version notes

- Version format is always `"MAJOR.MINOR.PATCH"`, e.g. `"1.0.0"`, `"1.1.0"`, `"2.0.0"`.
- To force an update: build the new APK, put its download link in `updateUrl`,
  set `appVersion` to the new version, and raise `minVersion` to it.
  Old apps then show the update popup and cannot continue until updated.
