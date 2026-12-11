-- 0006_withdrawal_methods.sql — Withdrawal Gateway.
-- Admin-managed withdrawal methods (name + icon), shown on the Withdraw
-- page exactly as the admin set them — the same pattern as payment_methods
-- (Deposit). The user picks a method, then enters the amount and their own
-- receiving number. The withdrawals row keeps storing the method NAME, so
-- nothing changes in the withdrawal flow itself.
create table if not exists public.withdrawal_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.withdrawal_methods is 'Admin-managed withdrawal methods. Name + icon shown on the Withdraw page; users pick one and enter their own receiving number.';

alter table public.withdrawal_methods enable row level security;

-- Every signed-in user reads (Withdraw page needs them); admin manages.
create policy "withdrawal_methods_select_signed_in"
  on public.withdrawal_methods for select
  using (auth.role() = 'authenticated');
create policy "withdrawal_methods_admin_write"
  on public.withdrawal_methods for all
  using (public.is_admin())
  with check (public.is_admin());

create trigger set_updated_at_withdrawal_methods
  before update on public.withdrawal_methods
  for each row execute function public.set_updated_at();

-- Seed the five methods the Withdraw page already offered, so nothing
-- changes for users until the admin uploads icons or edits the list.
-- Idempotent: skips names that already exist.
insert into public.withdrawal_methods (name, sort_order)
select v.name, v.sort_order
from (values ('bKash', 1), ('Nagad', 2), ('Rocket', 3), ('Upay', 4), ('Bank', 5)) as v(name, sort_order)
where not exists (select 1 from public.withdrawal_methods w where w.name = v.name);
