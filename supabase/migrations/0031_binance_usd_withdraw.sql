-- 0031_binance_usd_withdraw.sql — Binance icon + USD withdrawals
-- marker: binance icon usd withdraw currency
-- Withdraw page BDT/USD toggle (William 2026-12-14): USD mode shows
-- Binance only; user enters USD, Tk deducted = USD * withdraw rate.
-- withdrawals.amount stays the Tk deducted; new columns record what
-- admin must pay out (usd_amount) and the rate used.

alter table public.withdrawals
  add column if not exists currency text not null default 'BDT',
  add column if not exists usd_amount numeric,
  add column if not exists rate numeric;

-- Binance-style gold icon (uploaded to payment-icons storage).
update public.withdrawal_methods
set image_url = 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/payment-icons/icons/binance.png'
where lower(name) = 'binance' and (image_url is null or image_url = '');

update public.payment_methods
set image_url = 'https://tqcglkcnmusjdrtwkjvo.supabase.co/storage/v1/object/public/payment-icons/icons/binance.png'
where (kind::text = 'binance' or lower(name) like '%binance%')
  and (image_url is null or image_url = '');
