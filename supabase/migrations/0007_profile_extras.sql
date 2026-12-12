-- ---------------------------------------------------------------------------
-- 0007_profile_extras.sql — profile avatar emoji + verified badge.
--
-- avatar_emoji: the emoji the user picked as their profile avatar
--   (NULL = show initials instead). The app also mirrors it into the
--   auth user_metadata, so the picker works even before this runs.
-- is_verified: admin-granted verified badge shown next to the user's
--   name and avatar. Admins/super_admins always show as verified in
--   the UI regardless of this flag.
--
-- Idempotent: safe to run more than once.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists avatar_emoji text;

alter table public.profiles
  add column if not exists is_verified boolean not null default false;
