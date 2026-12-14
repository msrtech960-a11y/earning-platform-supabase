-- 0035_admin_app_control.sql — Admin App Control (William 2026-12-14)
-- marker: admin app control ad network unity admob settings
-- App reads platform_settings 'app_control' live (ads, features,
-- maintenance, version). Seed from current app-config.json values;
-- anon may read ONLY this key (needed before login); admin writes.

insert into public.platform_settings (key, value) values (
  'app_control',
  '{
    "appVersion": "1.0.0",
    "minVersion": "1.0.0",
    "updateUrl": "",
    "maintenance": {"enabled": false, "message": ""},
    "adNetwork": "unity",
    "unity": {"enabled": true, "testMode": false, "gameId": "5594660",
      "bannerEnabled": true, "bannerPlacement": "Banner_Android",
      "interstitialEnabled": true, "interstitialPlacement": "Interstitial_Android",
      "rewardedEnabled": true, "rewardedPlacement": "Rewarded_Android"},
    "admob": {"enabled": false, "testMode": false,
      "appId": "ca-app-pub-4847935678614446~6678638033",
      "bannerEnabled": true,
      "bannerTopUnitId": "ca-app-pub-4847935678614446/2568323430",
      "bannerBottomUnitId": "ca-app-pub-4847935678614446/2568323430",
      "interstitialEnabled": false,
      "interstitialUnitId": "ca-app-pub-4847935678614446/5037032111",
      "rewardedEnabled": false,
      "rewardedUnitId": "ca-app-pub-4847935678614446/7290167070"},
    "features": {"videos": true, "tasks": true, "videoCampaigns": true,
      "referrals": true, "publisherMode": true}
  }'::jsonb
)
on conflict (key) do nothing;

drop policy if exists "platform_settings_app_control_anon_read" on public.platform_settings;
create policy "platform_settings_app_control_anon_read"
  on public.platform_settings for select
  using (key = 'app_control');
