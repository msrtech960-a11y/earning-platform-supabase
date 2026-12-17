-- 0060 — Tiered deposit charge (William 2026-12-17).
-- Per method in Admin Payment Gateway: deposit amount at/below
-- threshold_amount cuts a FIXED Tk amount (fixed_charge, not percent);
-- above threshold_amount cuts charge_percent %. Default threshold 0 /
-- fixed 0 = 0059 plain-percent behaviour, nothing changes until set.
-- Charge stays silent: never shown to users (admin-only table).
alter table public.payment_method_charges
  add column if not exists threshold_amount numeric(14,3) not null default 0 check (threshold_amount >= 0),
  add column if not exists fixed_charge numeric(14,3) not null default 0 check (fixed_charge >= 0);

-- credit_deposit: 0059 body with tiered charge deduction.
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
  v_charge numeric := 0;
  v_threshold numeric := 0;
  v_fixed numeric := 0;
  v_net numeric;
begin
  if p_amount is not null and p_amount > 0 and p_amount < coalesce((select (value)::text::numeric from public.platform_settings where key = 'min_deposit'), 0) then
    return jsonb_build_object('ok', false, 'reason', 'below_minimum_deposit');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  end if;

  select * into v_dep from public.deposits where id = p_deposit_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_found');
  end if;
  if v_dep.status = 'approved' and v_dep.verified then
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, v_dep.amount);
    exception when others then null;
    end;
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', v_dep.amount);
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_pending', 'status', v_dep.status);
  end if;

  -- Silent tiered per-method charge (admin-only table). Match by method
  -- name, Binance falls back to the binance-kind method. No row / 0 = none.
  -- Tiered (William 2026-12-17): deposit <= threshold_amount cuts the fixed
  -- Tk amount; above threshold cuts charge_percent %. threshold 0 / fixed 0
  -- = plain percent behaviour (0059 unchanged).
  select c.charge_percent, c.threshold_amount, c.fixed_charge
    into v_charge, v_threshold, v_fixed
    from public.payment_method_charges c
    join public.payment_methods m on m.id = c.method_id
   where lower(m.name) = lower(coalesce(v_dep.method_name, ''))
      or (v_dep.kind = 'binance' and m.kind = 'binance')
   order by (lower(m.name) = lower(coalesce(v_dep.method_name, ''))) desc
   limit 1;
  v_charge := coalesce(v_charge, 0);
  v_threshold := coalesce(v_threshold, 0);
  v_fixed := coalesce(v_fixed, 0);
  if v_threshold > 0 and p_amount <= v_threshold then
    -- Fixed Tk charge, capped so at least 0.001 Tk still credits.
    v_net := round(p_amount - least(v_fixed, greatest(p_amount - 0.001, 0)), 3);
  else
    v_net := round(p_amount * (1 - v_charge / 100), 3);
  end if;
  if v_net <= 0 then v_net := p_amount; end if;

  v_txn_id := 'dep-' || v_dep.trx_id;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_dep.user_id, 'deposit', v_net, 'completed', v_dep.trx_id, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;

  if not v_inserted then
    update public.deposits
       set status = 'approved', verified = true,
           verified_at = coalesce(verified_at, now()),
           verified_method = coalesce(verified_method, 'auto'),
           amount = v_net, updated_at = now()
     where id = p_deposit_id;
    update public.reader_payments
       set used = true, status = 'verified', updated_at = now()
     where trx_id = v_dep.trx_id;
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, v_net);
    exception when others then null;
    end;
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', v_net);
  end if;

  insert into public.wallets (user_id, balance, publisher_balance, total_earned, total_withdrawn)
  values (v_dep.user_id, 0, v_net, 0, 0)
  on conflict (user_id) do update
    set publisher_balance = public.wallets.publisher_balance + v_net,
        updated_at = now();

  update public.deposits
     set status = 'approved', verified = true, verified_at = now(),
         verified_method = 'auto', amount = v_net, updated_at = now()
   where id = p_deposit_id;

  update public.reader_payments
     set used = true, status = 'verified', updated_at = now()
   where trx_id = v_dep.trx_id;

  begin
    perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, v_net);
  exception when others then null;
  end;

  return jsonb_build_object('ok', true, 'already_credited', false, 'amount', v_net);
end;
$$;
comment on function public.credit_deposit(text, numeric) is 'Atomic deposit credit (idempotent dep-{trxId}). Silent tiered per-method charge deducted server-side (<=threshold fixed Tk, above percent); net amount credited/returned. Service role only.';
revoke all on function public.credit_deposit(text, numeric) from public;
grant execute on function public.credit_deposit(text, numeric) to service_role;

select
  (select count(*) from information_schema.columns where table_schema='public' and table_name='payment_method_charges' and column_name='threshold_amount') as threshold_col,
  (select count(*) from information_schema.columns where table_schema='public' and table_name='payment_method_charges' and column_name='fixed_charge') as fixed_col,
  (select count(*) from pg_proc where proname='credit_deposit' and pg_get_functiondef(oid) like '%v_threshold%') as tiered_in_credit,
  (select count(*) from pg_proc where proname='credit_deposit' and pg_get_functiondef(oid) like '%below_minimum_deposit%') as min_guard_kept;
