-- 0030_binance.sql — Binance deposit/withdraw (William 2026-12-14)
-- marker: binance kind deposit withdraw rate usd
-- Payment method kinds: auto, qr, binance. Binance: admin UID shown,
-- user enters Transaction ID only (no number); reader matches
-- TrxID + USD amount; credit = USD * binance_deposit_rate Tk.
-- Withdraw Binance: user UID, binance_withdraw_rate Tk per USD.
-- NOTE: new enum values are NOT used inside this file (Postgres rule);
-- they become usable after this migration commits.

alter type public.payment_method_kind add value if not exists 'binance';
alter type public.deposit_kind add value if not exists 'binance';

-- Binance UID is not a BD mobile number: allow a UID (digits/letters)
-- in payment_methods.number when kind is binance. Existing auto/QR
-- number rule unchanged.
alter table public.payment_methods drop constraint if exists payment_methods_number_check;
alter table public.payment_methods add constraint payment_methods_number_check
  check (
    number is null
    or number ~ '^01[3-9][0-9]{8}$'
    or number ~ '^[A-Za-z0-9]{4,64}$'
  );

-- Binance Transaction IDs can be longer than 20 chars.
alter table public.deposits drop constraint if exists deposits_trx_id_check;
alter table public.deposits add constraint deposits_trx_id_check
  check (trx_id ~ '^[A-Z0-9]{6,64}$');

do $$
begin
  if to_regclass('public.reader_payments') is not null then
    execute 'alter table public.reader_payments drop constraint if exists reader_payments_trx_id_check';
    execute 'alter table public.reader_payments add constraint reader_payments_trx_id_check check (trx_id ~ ''^[A-Z0-9]{6,64}$'')';
  end if;
  if to_regclass('public.payments') is not null then
    execute 'alter table public.payments drop constraint if exists payments_trx_id_check';
    execute 'alter table public.payments add constraint payments_trx_id_check check (trx_id ~ ''^[A-Z0-9]{6,64}$'')';
  end if;
end $$;

-- Admin-editable rates (Tk per 1 USD). Defaults: deposit 120, withdraw 125.
insert into public.platform_settings (key, value)
values ('binance_deposit_rate', '120'::jsonb), ('binance_withdraw_rate', '125'::jsonb)
on conflict (key) do nothing;

-- Binance withdrawal method (admin can edit/delete in Withdrawal Gateway).
insert into public.withdrawal_methods (name, sort_order)
select 'Binance', 6
where not exists (select 1 from public.withdrawal_methods w where lower(w.name) = 'binance');
