-- 0059 — Deposit charge per payment method (William 2026-12-17).
-- Admin Payment Gateway sets Charge type=percent + Charge % per method.
-- Verified deposit credits amount minus charge% SILENTLY: the percent /
-- charge is NEVER shown to users (verified message shows amount added +
-- balance only). Charges live in their own admin-only table so users can
-- never read them through payment_methods. Default 0 = unchanged.
create table if not exists public.payment_method_charges (
  method_id uuid primary key references public.payment_methods(id) on delete cascade,
  charge_type text not null default 'percent' check (charge_type in ('percent')),
  charge_percent numeric(6,3) not null default 0 check (charge_percent >= 0 and charge_percent < 100),
  updated_at timestamptz not null default now()
);
alter table public.payment_method_charges enable row level security;
drop policy if exists "payment_method_charges_admin_only" on public.payment_method_charges;
create policy "payment_method_charges_admin_only"
  on public.payment_method_charges for all
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.payment_method_charges from anon;
grant select, insert, update, delete on public.payment_method_charges to authenticated;
grant all on public.payment_method_charges to service_role;

-- credit_deposit: 0021 body + 0055 below-minimum guard + charge deduction.
-- p_amount is the GROSS verified amount (min-deposit checked on gross);
-- wallet/ledger/deposit/referral/return all use the NET credited amount.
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

  -- Silent per-method charge % (admin-only table). Match by method name,
  -- Binance falls back to the binance-kind method. No row / 0 = no charge.
  select c.charge_percent into v_charge
    from public.payment_method_charges c
    join public.payment_methods m on m.id = c.method_id
   where lower(m.name) = lower(coalesce(v_dep.method_name, ''))
      or (v_dep.kind = 'binance' and m.kind = 'binance')
   order by (lower(m.name) = lower(coalesce(v_dep.method_name, ''))) desc
   limit 1;
  v_charge := coalesce(v_charge, 0);
  v_net := round(p_amount * (1 - v_charge / 100), 3);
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
comment on function public.credit_deposit(text, numeric) is 'Atomic deposit credit (idempotent dep-{trxId}). Silent per-method charge % deducted server-side; net amount credited/returned. Service role only.';
revoke all on function public.credit_deposit(text, numeric) from public;
grant execute on function public.credit_deposit(text, numeric) to service_role;

select
  (select count(*) from information_schema.tables where table_schema='public' and table_name='payment_method_charges') as charges_table,
  (select count(*) from pg_proc where proname='credit_deposit' and pg_get_functiondef(oid) like '%payment_method_charges%') as charge_in_credit,
  (select count(*) from pg_proc where proname='credit_deposit' and pg_get_functiondef(oid) like '%below_minimum_deposit%') as min_guard_kept;
