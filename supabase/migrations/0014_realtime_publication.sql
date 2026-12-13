-- ===========================================================================
-- 0014 — Realtime publication for live sync (William, 2026-12-13).
-- Same account on two devices: mode switch / task & video completion /
-- balance changes appear live on the other device. The app already
-- falls back to 15s polling; running this makes sync instant.
-- Idempotent: safe to run more than once. Payment logic untouched.
-- ===========================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles',
    'wallets',
    'task_submissions',
    'video_campaign_submissions'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Full old-row images so UPDATE/DELETE payloads carry the user filter columns.
alter table public.profiles replica identity full;
alter table public.wallets replica identity full;
alter table public.task_submissions replica identity full;
alter table public.video_campaign_submissions replica identity full;
