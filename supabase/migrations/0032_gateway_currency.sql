-- 0032_gateway_currency.sql — currency badge on gateway methods
-- marker: gateway currency badge bdt usd
-- Admin Withdrawal Gateway + Payment Gateway lists show ৳ BDT / $ USD
-- per method (William 2026-12-14) so he can tell at a glance which
-- currency a user withdraws/deposits in. Binance = USD, others = BDT.

alter table public.withdrawal_methods
  add column if not exists currency text not null default 'BDT';

update public.withdrawal_methods
set currency = case when lower(name) like '%binance%' then 'USD' else 'BDT' end;

update public.payment_methods
set currency = 'USD'
where kind::text = 'binance' or lower(name) like '%binance%';
