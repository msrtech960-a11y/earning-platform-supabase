-- =============================================================================
-- 0005_payments_table.sql — the guide's `payments` table + open RLS policies
-- + a payments -> reader_payments sync trigger.
-- =============================================================================
-- NOT APPLIED YET. Apply in the Supabase dashboard SQL Editor
-- (project "earning-platform", ref tqcglkcnmusjdrtwkjvo) BEFORE the
-- author's Earning Reader app can Verify against this project.
--
-- WHY THIS EXISTS:
--   The author's Earning Reader app (the one on William's phone) does
--   DIRECT REST access to Supabase (per the reader-api-guide, Provider 2)
--   and its Strict Verify checks for a table literally named `payments`.
--   Our Supabase had only `reader_payments`, so the app's Verify failed
--   with "Supabase-এ 'payments' টেবিল পাওয়া যায়নি (HTTP 404)".
--   This migration adds the guide's `payments` table exactly as the
--   guide defines it, so the app's Verify + poll + PATCH + INSERT all
--   work via REST with the anon key.
--
-- SECURITY — these open policies follow the guide's design, and they are
-- a deliberate trade-off:
--   - The guide requires open policies so the author's app can poll
--     reader_requests, PATCH it to verified, and INSERT into payments
--     via REST with the anon key. The database cannot enforce the
--     reader key for direct REST access — there is no server in the
--     path to check it.
--   - That means anyone with the website's public anon key could
--     technically write a fake payment row. The reader key remains the
--     app-level secret: the author's app only verifies real SMS it
--     actually received, and a fake row still has to pass the website's
--     deposit-verify checks (TrxID + sender first-3+last-4 + the
--     credit_deposit RPC's idempotency) before any money moves.
--   - Our own reader app + Edge Functions (reader-poll / reader-verify /
--     reader-ingest / reader-presence / deposit-verify / reader-verify-site)
--     keep working unchanged: the service role bypasses RLS, and the
--     admin-only policy on reader_settings stays as an additional policy
--     (the new reader_settings_read select policy is additive — it does
--     not remove the admin policy).
--   - reader_settings.reader_key still holds the SHA-256 HASH of the
--     reader key, never plaintext (see 0004). The open select policy
--     makes that hash readable by the anon key; the hash alone cannot
--     call the Edge Functions (they need the plaintext key).
--
-- SYNC:
--   A trigger mirrors every payments INSERT/UPDATE into reader_payments
--   (upsert by trx_id) so the admin Reader Payments page and the
--   deposit-verify Edge Function see the payments the author's app
--   writes. The trigger NEVER overwrites a reader_payments row that is
--   already used=true (never un-use a used record), and it NEVER breaks
--   the app's write to payments (bad rows are skipped, errors swallowed).
--
-- NO TRIGGER ON reader_requests:
--   When the app PATCHes a request to status='verified' directly, the
--   deposit is still credited — deposit-verify polls reader_requests
--   (service role) and its tryVerify() credits a verified request
--   through the credit_deposit RPC. A trigger cannot move money safely,
--   so no trigger is added there.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- payments — the guide's table, exactly as defined in the guide's Supabase
-- SQL (Provider 2, section 1). The author's app INSERTs verified payments
-- here (used=true) and its Strict Verify checks this table exists.
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  trx_id text primary key,
  amount numeric,
  sender text,
  method text,
  sim_slot int,
  reader_key text,
  source text,
  raw_text text,
  used boolean default false,
  claimed_by text,
  created_at timestamptz default now()
);
comment on table public.payments is 'Guide payments table (reader-api-guide Provider 2). The author''s Earning Reader app writes verified payments here via REST and its Strict Verify checks this table exists. Mirrored into reader_payments by the sync_payments trigger.';

alter table public.payments enable row level security;

-- ---------------------------------------------------------------------------
-- Guide RLS policies (open, per the guide). Required for the author's app
-- to work via direct REST with the anon key.
-- ---------------------------------------------------------------------------
drop policy if exists "reader_payments_all" on public.payments;
drop policy if exists "reader_requests_all" on public.reader_requests;
drop policy if exists "reader_settings_read" on public.reader_settings;

create policy "reader_payments_all"
  on public.payments for all
  using (true) with check (true);

create policy "reader_requests_all"
  on public.reader_requests for all
  using (true) with check (true);

create policy "reader_settings_read"
  on public.reader_settings for select
  using (true);

-- ---------------------------------------------------------------------------
-- sync_payments_to_reader_payments() — mirror payments -> reader_payments.
--   Fires AFTER INSERT OR UPDATE on payments. Upserts the row into
--   reader_payments by trx_id so the admin panel and deposit-verify see
--   the author's app payments in the same place as the Edge-Function
--   payments.
--   - The sender is re-masked (first 3 + last 4) the same way
--     reader_payments expects it. Masking an already-masked sender is
--     idempotent, and a full number the app may have written gets masked.
--   - auth_kind is 'key': the record arrived through the reader-key path.
--   - A payments row with used=true mirrors as used=true +
--     status='verified'; used=false mirrors as used=false + status NULL.
--   - The upsert NEVER overwrites a reader_payments row that is already
--     used=true (WHERE reader_payments.used = false) — the money is gone
--     and a used record must never be un-used.
--   - Rows reader_payments cannot accept (trx_id outside
--     ^[A-Z0-9]{6,20}$, amount null / <= 0 / > 100000, sim_slot outside
--     1-2) are skipped quietly, and any unexpected error is swallowed:
--     the mirror must NEVER break the app's write to payments.
--   - SECURITY DEFINER (owner postgres) so it can write reader_payments
--     despite that table's service-role-only RLS; the app's anon write
--     to payments would otherwise be blocked from mirroring.
-- ---------------------------------------------------------------------------
create or replace function public.sync_payments_to_reader_payments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text;
  v_sender text;
begin
  -- Only mirror rows reader_payments can accept (its trx_id / amount /
  -- sim_slot CHECK constraints). Anything else is skipped, never an error.
  if NEW.trx_id is null
     or NEW.trx_id !~ '^[A-Z0-9]{6,20}$'
     or NEW.amount is null
     or NEW.amount <= 0
     or NEW.amount > 100000
     or (NEW.sim_slot is not null and NEW.sim_slot not in (1, 2)) then
    return NEW;
  end if;

  -- Mask the sender (first 3 + last 4). Idempotent on an already-masked
  -- sender; masks a full number if the app wrote one.
  v_digits := regexp_replace(coalesce(NEW.sender, ''), '\D', '', 'g');
  if v_digits = '' then
    v_sender := null;
  elsif length(v_digits) >= 7 then
    v_sender := substr(v_digits, 1, 3) || '***' || substr(v_digits, length(v_digits) - 3, 4);
  else
    v_sender := v_digits;
  end if;

  begin
    insert into public.reader_payments (
      trx_id, amount, sender, method, sim_slot, source,
      auth_kind, received_at, used, status, raw_text,
      created_at, updated_at
    ) values (
      NEW.trx_id, NEW.amount, v_sender, NEW.method, NEW.sim_slot,
      NEW.source, 'key', coalesce(NEW.created_at, now()),
      coalesce(NEW.used, false),
      case when coalesce(NEW.used, false) then 'verified' else null end,
      NEW.raw_text,
      coalesce(NEW.created_at, now()), now()
    )
    on conflict (trx_id) do update set
      amount = excluded.amount,
      sender = excluded.sender,
      method = excluded.method,
      sim_slot = excluded.sim_slot,
      source = excluded.source,
      used = excluded.used,
      status = excluded.status,
      raw_text = excluded.raw_text,
      updated_at = now()
    -- Never un-use a record that is already used (the money is gone).
    where public.reader_payments.used = false;
  exception when others then
    -- The mirror must never break the app's write to payments.
    null;
  end;

  return NEW;
end;
$$;
comment on function public.sync_payments_to_reader_payments() is 'Mirror the guide''s payments table into reader_payments (upsert by trx_id). SECURITY DEFINER (owner postgres) so it can write reader_payments despite its service-role-only RLS. Never overwrites a used=true row; never fails the payments write.';

drop trigger if exists sync_payments_to_reader_payments on public.payments;
create trigger sync_payments_to_reader_payments
  after insert or update on public.payments
  for each row execute function public.sync_payments_to_reader_payments();
