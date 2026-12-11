-- ===========================================================================
-- 0005b — referral system: apply_referral RPC, deposit commission, setting,
-- and Supabase Storage policies for the payment-icons bucket.
-- Run AFTER 0005a (the new 'referral_commission' enum value must exist).
-- The payment-icons bucket itself is created via the Storage API, not SQL.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- apply_referral(p_code) — called by the website right after sign-up when
-- the user opened a referral link (?ref=CODE). SECURITY DEFINER so it can
-- resolve the referrer's code and write the referrals row (server-side
-- writes only — no client INSERT policy on referrals). A user can only
-- ever be referred once; their own code is rejected.
-- ---------------------------------------------------------------------------
create or replace function public.apply_referral(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_referrer uuid;
  v_me uuid;
  v_existing uuid;
begin
  v_code := upper(trim(coalesce(p_code, '')));
  if v_code = '' then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  select id into v_referrer from public.profiles where upper(referral_code) = v_code;
  if v_referrer is null then
    return jsonb_build_object('ok', false, 'reason', 'code_not_found');
  end if;
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if v_referrer = v_me then
    return jsonb_build_object('ok', false, 'reason', 'own_code');
  end if;
  select referred_by into v_existing from public.profiles where id = v_me;
  if v_existing is not null then
    return jsonb_build_object('ok', false, 'reason', 'already_referred');
  end if;
  update public.profiles set referred_by = v_referrer where id = v_me and referred_by is null;
  insert into public.referrals (referrer_id, referred_user_id, status)
  values (v_referrer, v_me, 'active')
  on conflict (referred_user_id) do nothing;
  return jsonb_build_object('ok', true, 'referrer_id', v_referrer);
end;
$$;
comment on function public.apply_referral(text) is 'Attach a new user to a referrer by referral code (from ?ref=CODE). One referral per user; own code rejected. Authenticated users only.';
revoke all on function public.apply_referral(text) from public;
grant execute on function public.apply_referral(text) to authenticated;

-- ---------------------------------------------------------------------------
-- pay_referral_commission(p_user_id, p_trx_id, p_amount) — pays the
-- referrer referral_commission_percent % of a verified deposit as a
-- platform bonus. The money is NEW (a bonus from the platform) — it is
-- never deducted from the depositor. Idempotent via idempotency key
-- ref-comm-{trxId}: a second call for the same deposit pays nothing.
-- Only the service role may execute it (called from credit_deposit).
-- ---------------------------------------------------------------------------
create or replace function public.pay_referral_commission(p_user_id uuid, p_trx_id text, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pct numeric := 0;
  v_ref uuid;
  v_comm numeric;
  v_comm_id text;
  v_inserted boolean;
begin
  if p_amount is null or p_amount <= 0 or p_trx_id is null or p_trx_id = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  select (value)::text::numeric into v_pct
    from public.platform_settings
   where key = 'referral_commission_percent';
  v_pct := coalesce(v_pct, 0);
  if v_pct <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'commission_off');
  end if;
  if v_pct > 100 then v_pct := 100; end if;
  select referrer_id into v_ref
    from public.referrals
   where referred_user_id = p_user_id and status in ('pending', 'active')
   order by created_at asc limit 1;
  if v_ref is null then
    return jsonb_build_object('ok', false, 'reason', 'no_referrer');
  end if;
  v_comm := round(p_amount * v_pct / 100, 2);
  if v_comm < 0.01 then
    return jsonb_build_object('ok', false, 'reason', 'too_small');
  end if;
  v_comm_id := 'ref-comm-' || p_trx_id;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_comm_id, v_ref, 'referral_commission', v_comm, 'completed', p_trx_id, v_comm_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if not v_inserted then
    return jsonb_build_object('ok', true, 'already_paid', true, 'amount', v_comm);
  end if;
  insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
  values (v_ref, v_comm, v_comm, 0)
  on conflict (user_id) do update
    set balance = public.wallets.balance + v_comm,
        total_earned = public.wallets.total_earned + v_comm,
        updated_at = now();
  update public.referrals
     set reward_paid = reward_paid + v_comm, status = 'active'
   where referred_user_id = p_user_id and referrer_id = v_ref;
  return jsonb_build_object('ok', true, 'already_paid', false, 'amount', v_comm, 'referrer_id', v_ref);
end;
$$;
comment on function public.pay_referral_commission(uuid, text, numeric) is 'Referral commission: referrer earns referral_commission_percent % of a referred user''s verified deposit, paid by the platform as a bonus. Idempotent via ref-comm-{trxId}. Service role only.';
revoke all on function public.pay_referral_commission(uuid, text, numeric) from public;
grant execute on function public.pay_referral_commission(uuid, text, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- credit_deposit — same atomic deposit credit as 0003, plus the referral
-- commission call on every path where the deposit is (or already was)
-- credited. The commission call is wrapped so it can NEVER break the
-- deposit credit itself: if it fails for any reason, the deposit still
-- credits and the failure is silently skipped.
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
    -- Already credited (retry): make sure the referrer was paid too.
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, v_dep.amount);
    exception when others then
      null;
    end;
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
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, p_amount);
    exception when others then
      null;
    end;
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

  -- Referral commission for the referrer (platform bonus, never deducted
  -- from the depositor). Idempotent; never blocks the deposit credit.
  begin
    perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, p_amount);
  exception when others then
    null;
  end;

  return jsonb_build_object('ok', true, 'already_credited', false, 'amount', p_amount);
end;
$$;
comment on function public.credit_deposit(text, numeric) is 'Atomic deposit credit (single transaction, idempotent via dep-{trxId}). Pays referral commission to the referrer when one exists. Service role only.';
revoke all on function public.credit_deposit(text, numeric) from public;
grant execute on function public.credit_deposit(text, numeric) to service_role;

-- Default commission: 5% of each verified deposit by a referred user.
-- The admin changes it from Admin → Refer.
insert into public.platform_settings (key, value) values ('referral_commission_percent', '5')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Storage policies for the payment-icons bucket (public bucket, created
-- via the Storage API). Anyone may read an icon; only admins may upload,
-- replace or delete one.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'payment_icons_public_read') then
    create policy "payment_icons_public_read" on storage.objects for select using (bucket_id = 'payment-icons');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'payment_icons_admin_upload') then
    create policy "payment_icons_admin_upload" on storage.objects for insert with check (bucket_id = 'payment-icons' and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'payment_icons_admin_update') then
    create policy "payment_icons_admin_update" on storage.objects for update using (bucket_id = 'payment-icons' and public.is_admin()) with check (bucket_id = 'payment-icons' and public.is_admin());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'payment_icons_admin_delete') then
    create policy "payment_icons_admin_delete" on storage.objects for delete using (bucket_id = 'payment-icons' and public.is_admin());
  end if;
end $$;
