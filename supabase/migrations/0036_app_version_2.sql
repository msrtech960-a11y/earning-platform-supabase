-- 0036_app_version_2.sql — TazUp app version 2.0 (William 2026-12-14)
-- marker: app version 2.0 admin app control
-- Admin App Control is the live config source, so bump appVersion
-- there too. minVersion stays 1.0.0 (no forced update yet).

update public.platform_settings
set value = jsonb_set(value, '{appVersion}', '"2.0.0"'::jsonb)
where key = 'app_control';
