-- Publisher spend fee live sync: platform_settings in realtime publication,
-- replica identity full, signed-in read policy (idempotent).
alter table public.platform_settings replica identity full;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='platform_settings') then
    alter publication supabase_realtime add table public.platform_settings;
  end if;
end $$;
drop policy if exists "platform_settings_select_signed_in" on public.platform_settings;
create policy "platform_settings_select_signed_in"
  on public.platform_settings for select
  using (auth.role() = 'authenticated');
insert into public.platform_settings (key, value)
values ('publisher_spend_fee_percent', '0'::jsonb)
on conflict (key) do nothing;
select
  (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='platform_settings') as settings_realtime,
  (select relreplident from pg_class where oid='public.platform_settings'::regclass) as replica_identity,
  (select value from public.platform_settings where key='publisher_spend_fee_percent') as fee_percent;
