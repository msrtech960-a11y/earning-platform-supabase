-- ===========================================================================
-- 0012 — Fix paid verification: buy_verification() was never created.
--
-- Root cause: in 0011 the new enum value 'verification_fee' was added
-- and used inside the function body in the SAME run; Postgres rejects
-- using a just-added enum value before it commits, so CREATE FUNCTION
-- failed while the settings rows saved. Result: Verify popup showed,
-- but Pay & Verify always errored and nobody got verified.
--
-- Fix: add the enum value FIRST (separate statement), then create the
-- function. The ledger insert casts from text at runtime as extra
-- safety. Idempotent: safe to run more than once.
-- Deposit/payment verification logic is NOT touched.
-- ===========================================================================

alter type public.transaction_type add value if not exists 'verification_fee';

insert into public.platform_settings (key, value) values
  ('verify_price', '100'::jsonb),
  ('verify_enabled', 'true'::jsonb)
on conflict (key) do nothing;

create or replace function public.buy_verification()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_price numeric;
  v_enabled text;
  v_verified boolean;
  v_balance numeric;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select replace(value::text, '"', '') into v_enabled
    from public.platform_settings where key = 'verify_enabled';
  if coalesce(v_enabled, 'true') <> 'true' then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  select round(coalesce(nullif(replace(value::text, '"', ''), '')::numeric, 100), 2)
    into v_price
    from public.platform_settings where key = 'verify_price';
  v_price := coalesce(v_price, 100);
  if v_price < 0 then v_price := 0; end if;

  select is_verified into v_verified
    from public.profiles where id = v_me for update;
  if v_verified is null then
    return jsonb_build_object('ok', false, 'reason', 'no_profile');
  end if;
  if v_verified then
    return jsonb_build_object('ok', true, 'verified', true,
      'reason', 'already_verified', 'price', v_price);
  end if;

  select balance into v_balance
    from public.wallets where user_id = v_me for update;
  v_balance := coalesce(v_balance, 0);
  if v_balance < v_price then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
      'price', v_price, 'balance', v_balance);
  end if;

  insert into public.wallet_transactions
    (id, user_id, type, amount, status, reference_id, idempotency_key)
  values
    ('verify-fee-' || v_me::text, v_me,
     'verification_fee'::text::public.transaction_type, -v_price,
     'completed', 'profile-verification', 'verify-fee-' || v_me::text)
  on conflict (idempotency_key) do nothing;

  if found then
    update public.wallets
       set balance = balance - v_price, updated_at = now()
     where user_id = v_me;
  end if;

  -- Badge on immediately, same transaction as the charge.
  update public.profiles set is_verified = true where id = v_me;

  return jsonb_build_object('ok', true, 'verified', true,
    'reason', 'verified', 'price', v_price,
    'balance', v_balance - v_price);
end;
$$;

revoke all on function public.buy_verification() from public;
grant execute on function public.buy_verification() to authenticated;

-- Refresh PostgREST schema cache so the RPC is callable right away.
notify pgrst, 'reload schema';
