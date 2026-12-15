-- Forgot password ON/OFF (William 2026-12-15): Admin Settings toggle in
-- platform_settings. Logged-out Login must read it live, so allow anon
-- select of only this key (same pattern as app_control, migration 0035).
-- The app also mirrors the flag into app_control.forgotPasswordEnabled,
-- so it works live even before this migration is run.
insert into public.platform_settings (key, value)
values ('forgot_password_enabled', 'true'::jsonb)
on conflict (key) do nothing;

drop policy if exists "platform_settings_forgot_password_anon_read" on public.platform_settings;
create policy "platform_settings_forgot_password_anon_read"
  on public.platform_settings for select
  using (key = 'forgot_password_enabled');

select count(*) as forgot_anon_policy from pg_policies
where schemaname = 'public' and tablename = 'platform_settings'
  and policyname = 'platform_settings_forgot_password_anon_read';
