-- 0056 — Minimum Binance withdraw in USD (William 2026-12-15).
-- Admin Settings sets min_binance_withdraw_usd (default 1). Binance/USD
-- withdrawals below that USD amount are refused by the insert policy,
-- on top of the Tk minimum from 0055. bKash/Nagad are unaffected.
insert into public.platform_settings (key, value) values ('min_binance_withdraw_usd', '1'::jsonb)
on conflict (key) do nothing;

drop policy if exists "withdrawals_insert_own_pending" on public.withdrawals;
create policy "withdrawals_insert_own_pending"
  on public.withdrawals for insert
  with check (
    user_id = auth.uid() and status = 'pending' and amount > 0
    and amount >= coalesce((select (value)::text::numeric from public.platform_settings where key = 'min_withdrawal'), 0)
    and (
      not (coalesce(currency, 'BDT') = 'USD' or lower(coalesce(method, '')) like '%binance%')
      or coalesce(usd_amount, 0) >= coalesce((select (value)::text::numeric from public.platform_settings where key = 'min_binance_withdraw_usd'), 1)
    )
    and exists (select 1 from public.wallets w
                where w.user_id = auth.uid() and w.balance >= amount)
  );

select
  (select value from public.platform_settings where key = 'min_binance_withdraw_usd') as min_binance_withdraw_usd,
  (select count(*) from pg_policies where tablename = 'withdrawals'
     and policyname = 'withdrawals_insert_own_pending'
     and with_check like '%min_binance_withdraw_usd%') as withdraw_usd_policy;
