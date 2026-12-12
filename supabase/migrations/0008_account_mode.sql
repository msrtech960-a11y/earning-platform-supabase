-- ---------------------------------------------------------------------------
-- 0008_account_mode.sql — Worker / Publisher account mode.
--
-- account_mode: 'worker' (earn by tasks & videos, withdraw) or
--   'publisher' (deposit, boost links/videos, analytics). Default
--   'worker' so every existing account keeps working unchanged. The
--   app also mirrors the mode into auth user_metadata, so switching
--   works even before this migration runs.
--
-- Also adds read policies so a publisher can see completions on their
-- OWN tasks/boosts (task_submissions / boost_claims were own-or-admin
-- only, which hid other users' completions from the creator).
--
-- Idempotent: safe to run more than once.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists account_mode text not null default 'worker';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_account_mode_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_account_mode_check
      check (account_mode in ('worker', 'publisher'));
  end if;
end $$;

-- Publisher analytics: creator may read submissions on their own tasks.
drop policy if exists "task_submissions_select_task_creator" on public.task_submissions;
create policy "task_submissions_select_task_creator"
  on public.task_submissions for select
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_submissions.task_id
        and t.created_by = auth.uid()
    )
  );

-- Publisher analytics: boost owner may read claims on their own boosts.
drop policy if exists "boost_claims_select_boost_owner" on public.boost_claims;
create policy "boost_claims_select_boost_owner"
  on public.boost_claims for select
  using (
    exists (
      select 1 from public.boosts b
      where b.id = boost_claims.boost_id
        and b.user_id = auth.uid()
    )
  );
