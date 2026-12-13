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
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;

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

    private BannerView bannerView;
    private String initializedKey = "";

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
                    call.reject("Unity Ads init failed: " + message);
                }
            });
    }

    @PluginMethod
    public void showBanner(PluginCall call) {
        String placement = call.getString("placement", "Banner");
        String position = call.getString("position", "bottom");
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            destroyBanner();
            bannerView = new BannerView(activity, placement, new UnityBannerSize(320, 50));
            bannerView.setListener(new BannerView.IListener() {
                @Override public void onBannerLoaded(BannerView view) {}
                @Override public void onBannerShown(BannerView view) {}
                @Override public void onBannerClick(BannerView view) {}
                @Override public void onBannerFailedToLoad(BannerView view, BannerErrorInfo errorInfo) {}
                @Override public void onBannerLeftApplication(BannerView view) {}
            });
            float density = activity.getResources().getDisplayMetrics().density;
            FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
                Math.round(320 * density), Math.round(50 * density));
            params.gravity = ("top".equals(position) ? Gravity.TOP : Gravity.BOTTOM) | Gravity.CENTER_HORIZONTAL;
            ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
            decor.addView(bannerView, params);
            bannerView.load();
            call.resolve();
        });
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
