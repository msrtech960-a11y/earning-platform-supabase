-- =============================================================================
-- 0004_reader_settings.sql — reader_settings table (guide's "Strict Verify").
-- =============================================================================
-- NOT APPLIED YET. Apply in the Supabase dashboard SQL Editor
-- (project "earning-platform", ref tqcglkcnmusjdrtwkjvo) BEFORE deploying
-- the reader-verify-site Edge Function in supabase/functions/
-- (reader-verify-site reads this table; it fails without it).
--
-- Why this table exists:
--   The reader-api-guide's new Rule 3 "Strict Verify (URL + Key Check)"
--   has the reader app verify the database URL, the API Key AND the
--   Reader Key. For Supabase the guide checks the reader_requests,
--   payments and reader_settings tables + RLS permissions, and adds a
--   reader_settings table holding the site's reader key.
--
-- SECURITY — we deliberately do NOT copy the guide's version:
--   - The guide stores the PLAINTEXT reader key in reader_settings and
--     adds open RLS policies (reader_settings_read: select using true).
--     Anyone with the public anon key could read the plaintext key and
--     then call our Edge Functions to verify/credit deposits.
--   - Here, reader_settings.reader_key holds the SHA-256 HASH of the
--     reader key (never plaintext), exactly like gateway_config.key_hash.
--   - RLS is enabled. The ONLY client policy is admin-only
--     (public.is_admin()), mirroring gateway_config_admin_only: the admin
--     panel syncs this table when a gateway key is generated / regenerated
--     / revoked. There is NO open/anon policy — the public anon key cannot
--     read the hash.
--   - The reader app verifies through the reader-verify-site Edge
--     Function (service role), which checks the hash server-side. It
--     never reads this table directly.
--   - Our payments table is named reader_payments (not the guide's
--     "payments") — the verify function reports our real table names.
-- =============================================================================

create table public.reader_settings (
  reader_key text primary key,
  site_name text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table public.reader_settings is 'Reader key registry for Strict Verify (guide Rule 3). reader_key holds the SHA-256 HASH of the reader key — never plaintext. Admin-only policy (mirrors gateway_config); the app verifies via the reader-verify-site Edge Function, never by reading this table.';
comment on column public.reader_settings.reader_key is 'SHA-256 hex of the reader key. The PLAINTEXT key is NEVER stored in this database.';
comment on column public.reader_settings.site_name is 'Site name shown by the reader app on a successful verify (Earning Platform).';

alter table public.reader_settings enable row level security;

-- Admin-only (mirrors gateway_config_admin_only): the admin panel syncs
-- this table when a gateway key is generated / regenerated / revoked.
-- No anon/public policy: the public anon key cannot read the hash.
create policy "reader_settings_admin_only"
  on public.reader_settings for all
  using (public.is_admin())
  with check (public.is_admin());

-- Seed from the current gateway config: the active gateway key hash
-- becomes the reader_settings row, so Strict Verify works immediately
-- without generating a new key. (The "and key_hash is not null" guard
-- keeps this a no-op if no key has been generated yet.)
insert into public.reader_settings (reader_key, site_name, active)
select key_hash, 'Earning Platform', active
from public.gateway_config
where id = 'default' and key_hash is not null
on conflict (reader_key) do nothing;
