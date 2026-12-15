-- 0053 — Deposit refer commission (William 2026-12-15).
-- The existing referral_commission_percent IS the deposit commission:
-- credit_deposit already calls pay_referral_commission on every verified
-- deposit path (Auto/QR/Binance all go through credit_deposit), paying the
-- referrer instantly into Earning balance, idempotent per deposit via
-- ref-comm-{trxId}, never deducted from the depositor.
-- This migration: (1) seed the setting if missing, (2) let the public
-- landing index read ONLY this % (anon), (3) pay with 3-decimal precision
-- to match the 3-decimal money system. Deposit-verify logic untouched.

insert into public.platform_settings (key, value)
values ('referral_commission_percent', '5'::jsonb)
on conflict (key) do nothing;

drop policy if exists "platform_settings_referral_percent_anon_read" on public.platform_settings;
create policy "platform_settings_referral_percent_anon_read"
  on public.platform_settings for select
  to anon, authenticated
  using (key = 'referral_commission_percent');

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
  v_comm := round(p_amount * v_pct / 100, 3);
  if v_comm < 0.001 then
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
revoke all on function public.pay_referral_commission(uuid, text, numeric) from public;
grant execute on function public.pay_referral_commission(uuid, text, numeric) to service_role;

select
  (select count(*) from pg_proc where proname = 'pay_referral_commission') as pay_fn,
  (select count(*) from pg_policies where tablename = 'platform_settings'
     and policyname = 'platform_settings_referral_percent_anon_read') as anon_policy,
  (select value from public.platform_settings where key = 'referral_commission_percent') as percent_value;
