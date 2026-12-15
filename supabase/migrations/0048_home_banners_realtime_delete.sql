-- 0048 (William 2026-12-15): banner deleted in Admin must disappear from
-- the app Home instantly. Ensure home_banners DELETE events reach
-- Realtime subscribers: publication membership + replica identity full
-- (old row in payload, RLS evaluated on it) + public read policy.
alter table public.home_banners replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'home_banners'
  ) then
    alter publication supabase_realtime add table public.home_banners;
  end if;
end $$;

alter table public.home_banners enable row level security;
drop policy if exists "home_banners_public_read_active" on public.home_banners;
create policy "home_banners_public_read_active"
  on public.home_banners for select
  to anon, authenticated
  using (is_active = true or public.is_admin());

notify pgrst, 'reload schema';
select
  (select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'home_banners') as banner_realtime,
  (select relreplident from pg_class
    where oid = 'public.home_banners'::regclass) as replica_identity;
