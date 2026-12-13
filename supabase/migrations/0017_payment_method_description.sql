-- Payment method Bengali description/guideline + Binance UID support.
alter table public.payment_methods add column if not exists description text;
alter table public.payment_methods drop constraint if exists payment_methods_number_check;
alter table public.payment_methods
  add constraint payment_methods_number_check
  check (number is null or char_length(number) between 4 and 64);
