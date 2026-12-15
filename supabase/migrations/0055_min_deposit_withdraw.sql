-- 0055 — Minimum deposit / minimum withdraw (William 2026-12-15).
-- Admin Settings sets min_deposit + min_withdrawal (Tk), live.
-- Withdraw: server insert policy enforces amount >= min_withdrawal
-- (Binance USD is stored as charged Tk = USD x binance_withdraw_rate,
-- so 100 Tk balance cannot withdraw $1 when rate > 100; bKash 100 Tk
-- withdraws 100 Tk). Deposit: credit_deposit refuses below min_deposit.
insert into public.platform_settings (key, value) values ('min_deposit', '10'::jsonb)
on conflict (key) do nothing;
insert into public.platform_settings (key, value) values ('min_withdrawal', '100'::jsonb)
on conflict (key) do nothing;

drop policy if exists "withdrawals_insert_own_pending" on public.withdrawals;
create policy "withdrawals_insert_own_pending"
  on public.withdrawals for insert
  with check (
    user_id = auth.uid() and status = 'pending' and amount > 0
    and amount >= coalesce((select (value)::text::numeric from public.platform_settings where key = 'min_withdrawal'), 0)
    and exists (select 1 from public.wallets w
                where w.user_id = auth.uid() and w.balance >= amount)
  );

-- Patch credit_deposit: add minimum-deposit guard at the top, keep the
-- rest of the live body identical (0021 version).
do $$
declare v_src text;
begin
  select pg_get_functiondef(oid) into v_src from pg_proc
   where proname = 'credit_deposit' and pronamespace = 'public'::regnamespace limit 1;
  if v_src is null then raise exception 'credit_deposit not found'; end if;
  if position('below_minimum_deposit' in v_src) = 0 then
    v_src := replace(v_src,
      'if p_amount is null or p_amount <= 0 or p_amount > 100000 then',
      'if p_amount is not null and p_amount > 0 and p_amount < coalesce((select (value)::text::numeric from public.platform_settings where key = ''min_deposit''), 0) then return jsonb_build_object(''ok'', false, ''reason'', ''below_minimum_deposit''); end if; if p_amount is null or p_amount <= 0 or p_amount > 100000 then');
    execute v_src;
  end if;
end $$;

select
  (select value from public.platform_settings where key = 'min_deposit') as min_deposit,
  (select value from public.platform_settings where key = 'min_withdrawal') as min_withdrawal,
  (select count(*) from pg_policies where tablename = 'withdrawals'
     and policyname = 'withdrawals_insert_own_pending') as withdraw_policy,
  (select count(*) from pg_proc where proname = 'credit_deposit'
     and pg_get_functiondef(oid) like '%below_minimum_deposit%') as deposit_guard;
