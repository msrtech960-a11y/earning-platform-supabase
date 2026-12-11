-- Seed: platform settings. Values mirror the Firebase DEFAULT_SETTINGS
-- seed (src/mock-data/seed.ts). The data migration will overwrite these
-- with the LIVE settings/app values; the seeds only keep a fresh project
-- usable before that runs. welcome_bonus is seeded but NOT wired — new
-- users start at 0 Tk until a signup Edge Function exists.
-- ---------------------------------------------------------------------------
insert into public.platform_settings (key, value) values
  ('app_name', '"Earning Platform"'),
  ('welcome_bonus', '100'),
  ('min_withdrawal', '100'),
  ('coin_rate', '100'),
  ('referral_reward', '50'),
  ('video_post_fee', '10'),
  ('auto_payment', 'false'),
  ('legacy_payment_number', '""')
on conflict (key) do nothing;

-- =============================================================================
-- END OF DRAFT. Not applied to any project.
-- Next steps (separate work, not this file):
--   1. Review this schema with William and get approval.
--   2. Data-migration script (Firebase Admin SDK read -> Supabase service
--      role write): auth users (password reset by email), profiles,
--      wallets, transactions, deposits, withdrawals, tasks, boosts,
--      reader payments (RTDB -> reader_payments), settings, audit logs.
--   3. Edge Functions: deposit verify / auto-credit, reader activation,
--      reader payment ingest, admin money operations (all with the
--      service role key — never in the frontend or APK).
--   4. Website data-layer rewrite to Supabase + Cloudflare Pages.
--   5. Reader app rewrite to Supabase REST / Edge Functions.
-- =============================================================================
