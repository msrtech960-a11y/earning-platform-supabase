// ---------------------------------------------------------------------------
// Inject the custom Unity Ads Capacitor plugin into the generated
// Android project (CI runs `npx cap add android`, so android/ is not
// committed). No reliable Capacitor 9 community plugin covers Unity
// banner+interstitial+rewarded, so this writes a small native plugin
// using the official Unity Ads Android SDK and registers it in
// MainActivity. JS side: src/services/admob.service.ts (UnityAds).
// IDs/placements/testMode come from app-config.json at runtime.
// ---------------------------------------------------------------------------
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const UNITY_SDK = '4.22.0'

const javaDir = path.join(root, 'android', 'app', 'src', 'main', 'java', 'com', 'tazup', 'app')
const pluginPath = path.join(javaDir, 'UnityAdsPlugin.java')
const mainActivityPath = path.join(javaDir, 'MainActivity.java')
const gradlePath = path.join(root, 'android', 'app', 'build.gradle')
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')

const JAVA = `package com.tazup.app;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import java.util.ArrayList;
import java.util.List;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.unity3d.ads.IUnityAdsInitializationListener;
import com.unity3d.ads.IUnityAdsLoadListener;
import com.unity3d.ads.IUnityAdsShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.services.banners.BannerErrorInfo;
import com.unity3d.services.banners.BannerView;
import com.unity3d.services.banners.UnityBannerSize;

@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {

    private static final String TAG = "TazUpUnityAds";
    private BannerView bannerView;
    private String initializedKey = "";
    private final Handler retryHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingRetry;
    private int bannerGeneration = 0;
    private List<String> bannerCandidates = new ArrayList<>();
    private String bannerPosition = "bottom";
    private int bannerMarginBottomDp = 0;

    @PluginMethod
    public void initialize(PluginCall call) {
        String gameId = call.getString("gameId", "");
        boolean testMode = Boolean.TRUE.equals(call.getBoolean("testMode", false));
        if (gameId == null || gameId.isEmpty()) {
            call.reject("Missing Unity gameId");
            return;
        }
        String key = gameId + "|" + testMode;
        if (key.equals(initializedKey) && UnityAds.isInitialized()) {
            call.resolve();
            return;
        }
        Activity activity = getActivity();
        UnityAds.initialize(activity.getApplicationContext(), gameId, testMode,
            new IUnityAdsInitializationListener() {
                @Override
                public void onInitializationComplete() {
                    initializedKey = key;
                    call.resolve();
                }
                @Override
                public void onInitializationFailed(UnityAds.UnityAdsInitializationError error, String message) {
                    Log.e(TAG, "Unity Ads init failed: " + error + " " + message);
                    call.reject("Unity Ads init failed: " + message);
                }
            });
    }

    @PluginMethod
    public void showBanner(PluginCall call) {
        String placement = call.getString("placement", "Banner_Android");
        bannerPosition = call.getString("position", "bottom");
        Integer margin = call.getInt("marginBottom", 0);
        bannerMarginBottomDp = margin != null ? Math.max(0, margin) : 0;
        // William created banner placement "Banner_Android" in Unity dashboard.
        // A wrong name fails silently with no fill, so try the
        // configured name first, then the known defaults as fallback.
        bannerCandidates = new ArrayList<>();
        for (String candidate : new String[]{placement, "Banner_Android", "Banner_Android_Bidding", "Banner"}) {
            if (candidate != null && !candidate.isEmpty() && !bannerCandidates.contains(candidate)) {
                bannerCandidates.add(candidate);
            }
        }
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            bannerGeneration++;
            cancelRetry();
            destroyBanner();
            if (!UnityAds.isInitialized()) {
                Log.w(TAG, "showBanner before Unity Ads initialized; JS should initialize first");
            }
            loadBannerCandidate(activity, 0, bannerGeneration);
            call.resolve();
        });
    }

    private void loadBannerCandidate(Activity activity, int index, int generation) {
        if (generation != bannerGeneration || index >= bannerCandidates.size()) return;
        String placement = bannerCandidates.get(index);
        Log.d(TAG, "Loading Unity banner placement=" + placement + " position=" + bannerPosition);
        destroyBanner();
        bannerView = new BannerView(activity, placement, new UnityBannerSize(320, 50));
        bannerView.setVisibility(View.INVISIBLE);
        bannerView.setListener(new BannerView.IListener() {
            @Override public void onBannerLoaded(BannerView view) {
                Log.d(TAG, "Unity banner loaded placement=" + view.getPlacementId());
                activity.runOnUiThread(() -> {
                    if (generation != bannerGeneration) return;
                    view.setVisibility(View.VISIBLE);
                    view.bringToFront();
                });
            }
            @Override public void onBannerShown(BannerView view) {
                Log.d(TAG, "Unity banner shown placement=" + view.getPlacementId());
            }
            @Override public void onBannerClick(BannerView view) {}
            @Override public void onBannerFailedToLoad(BannerView view, BannerErrorInfo errorInfo) {
                String msg = errorInfo != null ? errorInfo.errorMessage : "unknown";
                Log.w(TAG, "Unity banner failed placement=" + placement + " error=" + msg);
                activity.runOnUiThread(() -> {
                    if (generation != bannerGeneration) return;
                    if (index + 1 < bannerCandidates.size()) {
                        loadBannerCandidate(activity, index + 1, generation);
                    } else {
                        // No fill right now: retry the whole chain in 30s
                        // while this banner spot stays active.
                        cancelRetry();
                        pendingRetry = () -> loadBannerCandidate(activity, 0, generation);
                        retryHandler.postDelayed(pendingRetry, 30000);
                    }
                });
            }
            @Override public void onBannerLeftApplication(BannerView view) {}
        });
        float density = activity.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
            Math.round(320 * density), Math.round(50 * density));
        params.gravity = ("top".equals(bannerPosition) ? Gravity.TOP : Gravity.BOTTOM) | Gravity.CENTER_HORIZONTAL;
        // Bottom banner sits ABOVE the web bottom nav (William
        // 2026-12-14): JS passes the nav height as marginBottom (dp),
        // so the banner is fully visible and never cut/under the nav.
        if (!"top".equals(bannerPosition)) {
            params.bottomMargin = Math.round(bannerMarginBottomDp * density);
        }
        // Attach as the last child of the content frame (above the
        // Capacitor WebView), not the decor view.
        ViewGroup parent = activity.findViewById(android.R.id.content);
        if (parent == null) parent = (ViewGroup) activity.getWindow().getDecorView();
        parent.addView(bannerView, params);
        bannerView.bringToFront();
        bannerView.load();
    }

    private void cancelRetry() {
        if (pendingRetry != null) {
            retryHandler.removeCallbacks(pendingRetry);
            pendingRetry = null;
        }
    }

    private void destroyBanner() {
        if (bannerView != null) {
            ViewGroup parent = (ViewGroup) bannerView.getParent();
            if (parent != null) parent.removeView(bannerView);
            bannerView.destroy();
            bannerView = null;
        }
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            bannerGeneration++;
            cancelRetry();
            destroyBanner();
            call.resolve();
        });
    }

    private void loadAndShow(PluginCall call, String placement, boolean rewarded) {
        Activity activity = getActivity();
        UnityAds.load(placement, new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedPlacement) {
                UnityAds.show(activity, loadedPlacement, new IUnityAdsShowListener() {
                    private boolean earned = false;
                    @Override public void onUnityAdsShowFailure(String p, UnityAds.UnityAdsShowError error, String message) {
                        Log.w(TAG, "Unity show failed placement=" + p + " error=" + error + " " + message);
                        JSObject ret = new JSObject();
                        ret.put("rewarded", false);
                        if (rewarded) call.resolve(ret); else call.reject("Unity show failed: " + message);
                    }
                    @Override public void onUnityAdsShowStart(String p) {}
                    @Override public void onUnityAdsShowClick(String p) {}
                    @Override
                    public void onUnityAdsShowComplete(String p, UnityAds.UnityAdsShowCompletionState state) {
                        earned = state == UnityAds.UnityAdsShowCompletionState.COMPLETED;
                        JSObject ret = new JSObject();
                        ret.put("rewarded", earned);
                        call.resolve(ret);
                    }
                });
            }
            @Override
            public void onUnityAdsFailedToLoad(String p, UnityAds.UnityAdsLoadError error, String message) {
                Log.w(TAG, "Unity load failed placement=" + p + " error=" + error + " " + message);
                JSObject ret = new JSObject();
                ret.put("rewarded", false);
                if (rewarded) call.resolve(ret); else call.reject("Unity load failed: " + message);
            }
        });
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        loadAndShow(call, call.getString("placement", "Interstitial_Android"), false);
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        loadAndShow(call, call.getString("placement", "Rewarded_Android"), true);
    }
}
`

fs.mkdirSync(javaDir, { recursive: true })
fs.writeFileSync(pluginPath, JAVA)
console.log('Wrote UnityAdsPlugin.java')

// Register plugin in MainActivity (Capacitor 9 generated template).
let main = fs.readFileSync(mainActivityPath, 'utf8')
if (!main.includes('UnityAdsPlugin')) {
  if (!main.includes('import android.os.Bundle;')) {
    main = main.replace(/package [^;]+;/, (m) => `${m}\n\nimport android.os.Bundle;`)
  }
  if (main.includes('super.onCreate(savedInstanceState);')) {
    // Template already has onCreate — register before super, do NOT
    // add a second onCreate (duplicate method compile error).
    main = main.replace(
      'super.onCreate(savedInstanceState);',
      'registerPlugin(UnityAdsPlugin.class);\n        super.onCreate(savedInstanceState);',
    )
  } else if (main.includes('class MainActivity extends BridgeActivity {')) {
    main = main.replace(
      'class MainActivity extends BridgeActivity {',
      `class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(UnityAdsPlugin.class);
        super.onCreate(savedInstanceState);
    }
`,
    )
  } else {
    console.error('MainActivity template not recognized — cannot register UnityAdsPlugin')
    process.exit(1)
  }
  fs.writeFileSync(mainActivityPath, main)
  console.log('Registered UnityAdsPlugin in MainActivity')
}

// Disable Android/Google password-save autofill in the native app
// (William 2026-12-15): the save prompt reveals the hosted domain.
// Website autofill is untouched; this only marks the app WebView and
// all descendants as not important for autofill.
{
  let activity = fs.readFileSync(mainActivityPath, 'utf8')
  if (!activity.includes('IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS')) {
    if (!activity.includes('import android.view.View;')) {
      activity = activity.replace(/package [^;]+;/, (m) => `${m}\n\nimport android.view.View;`)
    }
    if (!activity.includes('super.onCreate(savedInstanceState);')) {
      console.error('MainActivity onCreate not found — cannot disable autofill')
      process.exit(1)
    }
    activity = activity.replace(
      'super.onCreate(savedInstanceState);',
      `super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setImportantForAutofill(
                View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }`,
    )
    fs.writeFileSync(mainActivityPath, activity)
    console.log('Disabled Android autofill/password-save prompt in MainActivity')
  }
}

// Unity Ads SDK dependency.
let gradle = fs.readFileSync(gradlePath, 'utf8')
if (!gradle.includes('com.unity3d.ads:unity-ads')) {
  gradle = gradle.replace(
    /dependencies\s*\{/,
    `dependencies {\n    implementation 'com.unity3d.ads:unity-ads:${UNITY_SDK}'`,
  )
  fs.writeFileSync(gradlePath, gradle)
  console.log(`Added Unity Ads SDK ${UNITY_SDK} to build.gradle`)
}

// Advertising ID permission (Android 13+).
let manifest = fs.readFileSync(manifestPath, 'utf8')
if (!manifest.includes('com.google.android.gms.permission.AD_ID')) {
  manifest = manifest.replace(
    '<application',
    '<uses-permission android:name="com.google.android.gms.permission.AD_ID" />\n\n    <application',
  )
  fs.writeFileSync(manifestPath, manifest)
  console.log('Added AD_ID permission to AndroidManifest.xml')
}

// Android version (William 2026-12-14): versionName 3.0, versionCode 3.
// android/ is generated in CI, so set it here on every build.
{
  let g = fs.readFileSync(gradlePath, 'utf8')
  const before = g
  g = g.replace(/versionCode\s+\d+/, 'versionCode 3')
  g = g.replace(/versionName\s+"[^"]*"/, 'versionName "3.0"')
  if (g !== before) {
    fs.writeFileSync(gradlePath, g)
    console.log('Set Android versionName 3.0 / versionCode 3')
  } else if (!g.includes('versionName "3.0"')) {
    console.error('versionName/versionCode not found in build.gradle')
    process.exit(1)
  }
}
