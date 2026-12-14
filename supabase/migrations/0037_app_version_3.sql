-- 0037_app_version_3.sql — TazUp app version 3.0 test (William 2026-12-14)
-- marker: app version 3.0 admin app control update popup test
-- Run AFTER the 3.0 APK release (app-v5) is on the website download,
-- so old 1.x/2.0 apps see the update popup and download 3.0.
-- minVersion stays 1.0.0 (optional popup, not forced).

update public.platform_settings
set value = jsonb_set(value, '{appVersion}', '"3.0.0"'::jsonb)
where key = 'app_control';
