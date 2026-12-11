-- =============================================================================
-- 0003_reader_requests.sql — verification request queue + atomic credit RPC.
-- =============================================================================
-- NOT APPLIED YET. Apply in the Supabase dashboard SQL Editor
-- (project "earning-platform", ref tqcglkcnmusjdrtwkjvo) BEFORE deploying
-- the Edge Functions in supabase/functions/ (reader-poll, reader-verify,
-- reader-ingest, reader-presence, deposit-verify).
--
-- What this adds:
--   1. reader_requests — the queue the website writes when a user submits
--      a TrxID (Auto) or a phone number (QR), and the reader app polls
--      (reader-poll) and answers (reader-verify). The reader app NEVER
--      talks to the website directly; it only reads/writes this table
--      through the Edge Functions.
--   2. credit_deposit(p_deposit_id, p_amount) — the ONE atomic money
--      move. It locks the deposit row, inserts the ledger row
--      (idempotency key dep-{trxId}), moves the wallet balance and marks
--      the deposit approved/verified + the reader payment used, all in a
--      single transaction. A retry after a crash or a concurrent call
--      returns already_credited and never moves money twice. Only the
--      service role may execute it (Edge Functions only).
--
-- Security:
--   - reader_requests has RLS enabled and NO client/user policies.
--     Only the Edge Functions (service role) read/write it. The website
--     polls deposit-verify for status; it never reads this table.
--   - The plaintext gateway/reader key is NEVER stored here or anywhere
--     in this database. Only gateway_config.key_hash (SHA-256) exists.
--     The Edge Functions validate a reader key by hashing it and
--     comparing to that hash.
--   - Sender numbers are MASKED (first 3 + last 4) in reader_requests
--     and reader_payments. The full payer number is never stored in
--     these tables (reader_payments.raw_text may contain full SMS text
--     and is admin-only).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- reader_requests — verification requests from the website to the reader.
--   Auto (TrxID): deposit_id is set at creation (the deposit row is
--     created first, id = 'dep-' || trx_id). The reader answers with the
--     real amount/sender; deposit-verify credits the wallet.
--   QR (phone): deposit_id is NULL at creation — there is no TrxID yet.
--     The reader matches by phone (first 3 + last 4 digits), answers
--     with the real trx_id + amount, and reader-verify / deposit-verify
--     creates the deposit row (real TrxID) and credits it. user_id is
--     always set so the credit knows whose wallet to pay.
-- ---------------------------------------------------------------------------
create table public.reader_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete cascade,
  trx_id text,
  phone text,
  last4 text,
  amount numeric(12,2),
  sender text,
  method text,
  sim_slot integer check (sim_slot is null or sim_slot in (1, 2)),
  reader_key text,
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'not_found', 'already_used', 'not_matched', 'invalid_key')),
  found boolean not null default false,
  used boolean not null default false,
  claimed_by text,
  message text,
  deposit_id text references public.deposits (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reader_requests is 'Verification request queue: website -> reader app (via Edge Functions). RLS: service role only, no client policies.';
comment on column public.reader_requests.sender is 'MASKED sender (first 3 + last 4). Never the full payer number.';
comment on column public.reader_requests.deposit_id is 'Linked deposit (Auto only). NULL for QR until the reader matches a payment and the deposit is created.';
comment on column public.reader_requests.user_id is 'Who to credit when this request verifies. Always set by deposit-verify at creation.';

alter table public.reader_requests enable row level security;
-- No policies on purpose: only the Edge Functions (service role, which
-- bypasses RLS) read/write this table. The website polls deposit-verify.

create index reader_requests_status_idx on public.reader_requests (status);
create index reader_requests_trx_id_idx on public.reader_requests (trx_id);
create index reader_requests_reader_key_status_idx on public.reader_requests (reader_key, status);
create index reader_requests_user_id_idx on public.reader_requests (user_id);
create index reader_requests_deposit_id_idx on public.reader_requests (deposit_id);

-- ---------------------------------------------------------------------------
-- credit_deposit(p_deposit_id, p_amount) — atomic deposit credit.
-- One transaction: lock the deposit row, insert the ledger row
-- (idempotency key dep-{trxId}), move the wallet balance, mark the
-- deposit approved/verified with the real amount, lock the reader
-- payment (used = true, status = 'verified'). A concurrent or retried
-- call sees the deposit already approved (or the ledger row already
-- present) and returns already_credited without moving money again.
-- Only the service role may execute it.
-- ---------------------------------------------------------------------------
create or replace function public.credit_deposit(p_deposit_id text, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.deposits%rowtype;
  v_txn_id text;
  v_inserted boolean;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  end if;

  select * into v_dep from public.deposits where id = p_deposit_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_found');
  end if;
  if v_dep.status = 'approved' and v_dep.verified then
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', v_dep.amount);
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_pending', 'status', v_dep.status);
  end if;

  v_txn_id := 'dep-' || v_dep.trx_id;

  -- Ledger row. The UNIQUE idempotency_key is the duplicate-payment guard.
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_dep.user_id, 'deposit', p_amount, 'completed', v_dep.trx_id, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;

  if not v_inserted then
    -- A ledger row already exists: a previous credit committed the money.
    -- Converge the deposit + reader payment to the credited state without
    -- moving money again.
    update public.deposits
       set status = 'approved', verified = true,
           verified_at = coalesce(verified_at, now()),
           verified_method = coalesce(verified_method, 'auto'),
           amount = p_amount, updated_at = now()
     where id = p_deposit_id;
    update public.reader_payments
       set used = true, status = 'verified', updated_at = now()
     where trx_id = v_dep.trx_id;
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', p_amount);
  end if;

  -- Move the money (create the wallet row if it is missing).
  insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
  values (v_dep.user_id, p_amount, p_amount, 0)
  on conflict (user_id) do update
    set balance = public.wallets.balance + p_amount,
        total_earned = public.wallets.total_earned + p_amount,
        updated_at = now();

  -- Mark the deposit approved/verified with the real amount.
  update public.deposits
     set status = 'approved', verified = true, verified_at = now(),
         verified_method = 'auto', amount = p_amount, updated_at = now()
   where id = p_deposit_id;

  -- Lock the reader payment so it can never be used again.
  update public.reader_payments
     set used = true, status = 'verified', updated_at = now()
   where trx_id = v_dep.trx_id;

  return jsonb_build_object('ok', true, 'already_credited', false, 'amount', p_amount);
end;
$$;
comment on function public.credit_deposit(text, numeric) is 'Atomic deposit credit (single transaction, idempotent via dep-{trxId}). Service role only.';

revoke all on function public.credit_deposit(text, numeric) from public;
grant execute on function public.credit_deposit(text, numeric) to service_role;
