-- ---------------------------------------------------------------------------
-- 0016_home_banners_live_message.sql
-- William 2026-12-13: Home top = admin-managed banner slider + live message.
--   * home_banners: image (upload or link), title, optional click link,
--     sort order, active flag. Public reads ACTIVE banners only; admin
--     manages everything.
--   * storage bucket home-banners (public read, admin write) for uploads.
--   * platform_settings keys live_message / live_message_enabled.
-- Payment/deposit logic untouched.
-- ---------------------------------------------------------------------------

create table if not exists public.home_banners (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  image_url text not null,
  link_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.home_banners is
  'Admin-managed Home banner slider (William 2026-12-13). link_url null/empty = banner not clickable.';

create index if not exists home_banners_active_order_idx
  on public.home_banners (is_active, sort_order, created_at);

alter table public.home_banners enable row level security;

drop policy if exists "home_banners_public_read_active" on public.home_banners;
create policy "home_banners_public_read_active"
  on public.home_banners for select
  using (is_active = true or public.is_admin());

drop policy if exists "home_banners_admin_write" on public.home_banners;
create policy "home_banners_admin_write"
  on public.home_banners for all
  using (public.is_admin())
  with check (public.is_admin());

-- updated_at trigger (reuse existing helper if present)
do $$
begin
  if exists (select 1 from pg_proc where proname = 'set_updated_at') then
    drop trigger if exists set_updated_at_home_banners on public.home_banners;
    create trigger set_updated_at_home_banners
      before update on public.home_banners
      for each row execute function public.set_updated_at();
  end if;
end $$;

-- Storage bucket for banner image uploads (public read, admin write).
insert into storage.buckets (id, name, public)
values ('home-banners', 'home-banners', true)
on conflict (id) do nothing;

drop policy if exists "home_banners_storage_public_read" on storage.objects;
create policy "home_banners_storage_public_read"
  on storage.objects for select
  using (bucket_id = 'home-banners');

drop policy if exists "home_banners_storage_admin_insert" on storage.objects;
create policy "home_banners_storage_admin_insert"
  on storage.objects for insert
  with check (bucket_id = 'home-banners' and public.is_admin());

drop policy if exists "home_banners_storage_admin_update" on storage.objects;
create policy "home_banners_storage_admin_update"
  on storage.objects for update
  using (bucket_id = 'home-banners' and public.is_admin())
  with check (bucket_id = 'home-banners' and public.is_admin());

drop policy if exists "home_banners_storage_admin_delete" on storage.objects;
create policy "home_banners_storage_admin_delete"
  on storage.objects for delete
  using (bucket_id = 'home-banners' and public.is_admin());

-- Live message settings (admin edits text + on/off from Admin panel).
insert into public.platform_settings (key, value)
values
  ('live_message', '""'::jsonb),
  ('live_message_enabled', 'false'::jsonb)
on conflict (key) do nothing;
