-- Helper functions
-- ---------------------------------------------------------------------------

-- is_admin(): true when the caller is an admin / super_admin, from any of
-- the three sources the migration keeps in sync: a user_roles row, the
-- profiles.role copy, or the Supabase Auth JWT app_metadata claim.
-- SECURITY DEFINER so it bypasses RLS (policies that call it must not
-- recurse). Used by almost every policy below.
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role in ('admin', 'super_admin')
  )
  or exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('admin', 'super_admin')
  )
  or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('admin', 'super_admin');
$$;

-- set_updated_at(): generic updated_at maintenance.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- prevent_privilege_escalation(): a signed-in non-admin can never change
-- their own role or status (or anyone else's — the RLS policy already
-- limits UPDATE to own row / admin). Service-role work (auth.uid() IS
-- NULL, e.g. the data migration) is allowed through.
create or replace function public.prevent_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and (old.role is distinct from new.role
          or old.status is distinct from new.status) then
    raise exception 'Only an admin can change role or status.';
  end if;
  return new;
end;
$$;

create trigger profiles_no_escalation
  before update on public.profiles
  for each row execute function public.prevent_privilege_escalation();

-- updated_at triggers.
create trigger set_updated_at_profiles
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger set_updated_at_tasks
  before update on public.tasks
  for each row execute function public.set_updated_at();
create trigger set_updated_at_task_submissions
  before update on public.task_submissions
  for each row execute function public.set_updated_at();
create trigger set_updated_at_wallets
  before update on public.wallets
  for each row execute function public.set_updated_at();
create trigger set_updated_at_deposits
  before update on public.deposits
  for each row execute function public.set_updated_at();
create trigger set_updated_at_deposit_attempts
  before update on public.deposit_attempts
  for each row execute function public.set_updated_at();
create trigger set_updated_at_withdrawals
  before update on public.withdrawals
  for each row execute function public.set_updated_at();
create trigger set_updated_at_boosts
  before update on public.boosts
  for each row execute function public.set_updated_at();
create trigger set_updated_at_boost_claims
  before update on public.boost_claims
  for each row execute function public.set_updated_at();
create trigger set_updated_at_user_videos
  before update on public.user_videos
  for each row execute function public.set_updated_at();
create trigger set_updated_at_videos
  before update on public.videos
  for each row execute function public.set_updated_at();
create trigger set_updated_at_video_progress
  before update on public.video_progress
  for each row execute function public.set_updated_at();
create trigger set_updated_at_payment_methods
  before update on public.payment_methods
  for each row execute function public.set_updated_at();
create trigger set_updated_at_gateway_config
  before update on public.gateway_config
  for each row execute function public.set_updated_at();
create trigger set_updated_at_gateway_devices
  before update on public.gateway_devices
  for each row execute function public.set_updated_at();
create trigger set_updated_at_reader_payments
  before update on public.reader_payments
  for each row execute function public.set_updated_at();
create trigger set_updated_at_support_tickets
  before update on public.support_tickets
  for each row execute function public.set_updated_at();
create trigger set_updated_at_platform_settings
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Indexes — every lookup column (user_id, status, created_at, trx_id).
-- ---------------------------------------------------------------------------
create index idx_profiles_referred_by on public.profiles (referred_by);
create index idx_profiles_status on public.profiles (status);
create index idx_profiles_created_at on public.profiles (created_at desc);

create index idx_tasks_created_by on public.tasks (created_by);
create index idx_tasks_status on public.tasks (status);
create index idx_tasks_created_at on public.tasks (created_at desc);
create index idx_tasks_type on public.tasks (type);
create index idx_tasks_country on public.tasks (country);

create index idx_task_submissions_task on public.task_submissions (task_id);
create index idx_task_submissions_user on public.task_submissions (user_id);
create index idx_task_submissions_status on public.task_submissions (status);
create index idx_task_submissions_created_at on public.task_submissions (created_at desc);

create index idx_wallet_tx_user on public.wallet_transactions (user_id);
create index idx_wallet_tx_type on public.wallet_transactions (type);
create index idx_wallet_tx_status on public.wallet_transactions (status);
create index idx_wallet_tx_reference on public.wallet_transactions (reference_id);
create index idx_wallet_tx_created_at on public.wallet_transactions (created_at desc);

create index idx_deposits_user on public.deposits (user_id);
create index idx_deposits_status on public.deposits (status);
create index idx_deposits_verified on public.deposits (verified);
create index idx_deposits_method on public.deposits (method_name);
create index idx_deposits_created_at on public.deposits (created_at desc);

create index idx_deposit_attempts_user on public.deposit_attempts (user_id);

create index idx_withdrawals_user on public.withdrawals (user_id);
create index idx_withdrawals_status on public.withdrawals (status);
create index idx_withdrawals_created_at on public.withdrawals (created_at desc);

create index idx_public_withdrawals_paid_at on public.public_withdrawals (paid_at desc);

create index idx_boosts_user on public.boosts (user_id);
create index idx_boosts_status on public.boosts (status);
create index idx_boosts_platform on public.boosts (platform);
create index idx_boosts_created_at on public.boosts (created_at desc);

create index idx_boost_claims_boost on public.boost_claims (boost_id);
create index idx_boost_claims_user on public.boost_claims (user_id);
create index idx_boost_claims_status on public.boost_claims (status);
create index idx_boost_claims_created_at on public.boost_claims (created_at desc);

create index idx_user_videos_user on public.user_videos (user_id);
create index idx_user_videos_status on public.user_videos (status);
create index idx_user_videos_created_at on public.user_videos (created_at desc);

create index idx_videos_status on public.videos (status);
create index idx_video_progress_video on public.video_progress (video_id);
create index idx_video_progress_user on public.video_progress (user_id);

create index idx_referrals_referrer on public.referrals (referrer_id);
create index idx_referrals_status on public.referrals (status);

create index idx_gateway_devices_active on public.gateway_devices (active);
create index idx_gateway_devices_last_seen on public.gateway_devices (last_seen_at desc);

create index idx_reader_payments_received_at on public.reader_payments (received_at desc);
create index idx_reader_payments_used on public.reader_payments (used);
create index idx_reader_payments_status on public.reader_payments (status);
create index idx_reader_payments_device on public.reader_payments (device_id);
create index idx_reader_payments_method on public.reader_payments (method);
create index idx_reader_payments_sender on public.reader_payments (sender);

create index idx_notifications_user on public.notifications (user_id);
create index idx_notifications_read on public.notifications (user_id, read);
create index idx_notifications_created_at on public.notifications (created_at desc);

create index idx_support_tickets_user on public.support_tickets (user_id);
create index idx_support_tickets_status on public.support_tickets (status);
create index idx_support_tickets_created_at on public.support_tickets (created_at desc);
create index idx_support_ticket_messages_ticket on public.support_ticket_messages (ticket_id);

create index idx_audit_logs_actor on public.audit_logs (actor_id);
create index idx_audit_logs_entity on public.audit_logs (entity_type, entity_id);
create index idx_audit_logs_action on public.audit_logs (action);
create index idx_audit_logs_created_at on public.audit_logs (created_at desc);

create index idx_payment_logs_reference on public.payment_logs (reference_id);
create index idx_payment_logs_created_at on public.payment_logs (created_at desc);

create index idx_fraud_flags_user on public.fraud_flags (user_id);
create index idx_fraud_flags_status on public.fraud_flags (status);

-- ---------------------------------------------------------------------------
