-- =============================================================================
-- 0002_auth_trigger.sql — auto-create profile + wallet on signup.
-- =============================================================================
-- NOT APPLIED YET. Apply in the Supabase dashboard SQL Editor
-- (project "earning-platform", ref tqcglkcnmusjdrtwkjvo) before cutover.
--
-- Why this exists: the client must NEVER write wallets directly (there is
-- deliberately no client INSERT policy on `wallets` — money moves only
-- server-side). So a new Supabase Auth user needs a server-side trigger
-- that creates their `profiles` row and their `wallets` row the moment
-- their auth.users row appears. Without this trigger, the app creates the
-- profile on first sign-in and treats a missing wallet as balance 0.
--
-- This trigger is the ONLY writer of these two rows at signup time. It
-- runs as SECURITY DEFINER (postgres) so it bypasses RLS.
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    'user'
  )
  on conflict (id) do nothing;

  insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
  values (new.id, 0, 0, 0)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
