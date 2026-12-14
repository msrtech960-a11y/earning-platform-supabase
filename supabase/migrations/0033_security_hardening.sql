-- 0033_security_hardening.sql — security audit hardening
-- marker: security hardening profile verified reader open policies
-- 1) Never allow the guide's open reader policies (0005 was never applied
--    live; drop them defensively if they ever appear).
do $$
begin
  if to_regclass('public.payments') is not null then
    execute 'drop policy if exists "reader_payments_all" on public.payments';
  end if;
end $$;
drop policy if exists "reader_requests_all" on public.reader_requests;
drop policy if exists "reader_settings_read" on public.reader_settings;

-- 2) A signed-in non-admin may edit own name/avatar/mode, but never
--    role/status/is_verified/referred_by/referral_code/email/id.
create or replace function public.prevent_privilege_escalation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and (
    old.id is distinct from new.id or old.email is distinct from new.email
    or old.role is distinct from new.role or old.status is distinct from new.status
    or old.is_verified is distinct from new.is_verified
    or (old.referred_by is not null and old.referred_by is distinct from new.referred_by)
    or old.referral_code is distinct from new.referral_code
  ) then
    raise exception 'Only an admin/server can change protected profile fields.';
  end if;
  return new;
end $$;

-- 3) Withdrawal request cannot exceed Earning balance (server-side).
drop policy if exists "withdrawals_insert_own_pending" on public.withdrawals;
create policy "withdrawals_insert_own_pending"
  on public.withdrawals for insert
  with check (
    user_id = auth.uid() and status = 'pending' and amount > 0
    and exists (select 1 from public.wallets w
                where w.user_id = auth.uid() and w.balance >= amount)
  );

-- 4) payment_logs: signed-in may append only own rows if column exists.
-- (kept permissive shape: no user column guaranteed, so admin/service only)
drop policy if exists "payment_logs_insert_signed_in" on public.payment_logs;
