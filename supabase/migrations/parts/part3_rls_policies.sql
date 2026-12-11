-- Row Level Security — enabled on EVERY table. Default deny: a table with
-- no policy for an operation denies that operation to every client role.
-- The service role (Edge Functions / migration) bypasses RLS entirely.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.tasks enable row level security;
alter table public.task_starts enable row level security;
alter table public.task_submissions enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.deposits enable row level security;
alter table public.deposit_attempts enable row level security;
alter table public.withdrawals enable row level security;
alter table public.public_withdrawals enable row level security;
alter table public.boosts enable row level security;
alter table public.boost_claims enable row level security;
alter table public.user_videos enable row level security;
alter table public.videos enable row level security;
alter table public.video_progress enable row level security;
alter table public.referrals enable row level security;
alter table public.payment_methods enable row level security;
alter table public.gateway_config enable row level security;
alter table public.gateway_devices enable row level security;
alter table public.reader_payments enable row level security;
alter table public.notifications enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.platform_settings enable row level security;
alter table public.audit_logs enable row level security;
alter table public.payment_logs enable row level security;
alter table public.fraud_flags enable row level security;

-- --- profiles: own row or admin; create only as role 'user'; never delete.
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy "profiles_insert_own_as_user"
  on public.profiles for insert
  with check (id = auth.uid() and role = 'user');
create policy "profiles_update_own_or_admin"
  on public.profiles for update
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
-- (role/status changes by a non-admin are also blocked by the
-- prevent_privilege_escalation trigger.)

-- --- user_roles: own row or admin to read; admin only to change.
create policy "user_roles_select_own_or_admin"
  on public.user_roles for select
  using (user_id = auth.uid() or public.is_admin());
create policy "user_roles_admin_write"
  on public.user_roles for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- tasks: every signed-in user reads (listings); create own draft;
-- owner edits/deletes only while draft; admin manages all.
create policy "tasks_select_signed_in"
  on public.tasks for select
  using (auth.role() = 'authenticated');
create policy "tasks_insert_own_draft_or_admin"
  on public.tasks for insert
  with check (
    public.is_admin()
    or (created_by = auth.uid()
        and status = 'draft'
        and char_length(title) > 0
        and reward > 0 and reward <= 100000)
  );
create policy "tasks_update_owner_draft_or_admin"
  on public.tasks for update
  using (public.is_admin() or (created_by = auth.uid() and status = 'draft'))
  with check (
    public.is_admin()
    or (created_by = auth.uid() and status in ('draft', 'active'))
  );
create policy "tasks_delete_owner_draft_or_admin"
  on public.tasks for delete
  using (public.is_admin() or (created_by = auth.uid() and status = 'draft'));

-- --- task_starts: own rows only; never updated or deleted.
create policy "task_starts_select_own_or_admin"
  on public.task_starts for select
  using (user_id = auth.uid() or public.is_admin());
create policy "task_starts_insert_own"
  on public.task_starts for insert
  with check (user_id = auth.uid());

-- --- task_submissions: own or admin to read; create only for an ACTIVE
-- task the user did NOT create (creator can never earn from own task);
-- admin reviews; never deleted.
create policy "task_submissions_select_own_or_admin"
  on public.task_submissions for select
  using (user_id = auth.uid() or public.is_admin());
create policy "task_submissions_insert_active_not_own"
  on public.task_submissions for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and exists (
      select 1 from public.tasks t
      where t.id = task_id
        and t.status = 'active'
        and t.created_by <> auth.uid()
    )
  );
create policy "task_submissions_update_admin"
  on public.task_submissions for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- wallets: own or admin to read; NO client writes (server-side only).
create policy "wallets_select_own_or_admin"
  on public.wallets for select
  using (user_id = auth.uid() or public.is_admin());

-- --- wallet_transactions: own or admin to read; NO client writes.
create policy "wallet_transactions_select_own_or_admin"
  on public.wallet_transactions for select
  using (user_id = auth.uid() or public.is_admin());

-- --- deposits: own or admin to read; create own PENDING deposit with
-- verified = false (verification is set server-side); admin reviews;
-- owner may cancel while pending, admin may delete while pending.
create policy "deposits_select_own_or_admin"
  on public.deposits for select
  using (user_id = auth.uid() or public.is_admin());
create policy "deposits_insert_own_pending_unverified"
  on public.deposits for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and (verified = false or verified is null)
    and amount > 0 and amount <= 100000
    and trx_id ~ '^[A-Z0-9]{6,20}$'
    and id = 'dep-' || trx_id
  );
create policy "deposits_update_admin"
  on public.deposits for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "deposits_delete_owner_pending_or_admin"
  on public.deposits for delete
  using (
    public.is_admin()
    or (user_id = auth.uid() and status = 'pending')
  );

-- --- deposit_attempts: own or admin to read; owner counts their own
-- tries (attempts starts at 1; the +1 rule lives in the app/Edge Fn).
create policy "deposit_attempts_select_own_or_admin"
  on public.deposit_attempts for select
  using (user_id = auth.uid() or public.is_admin());
create policy "deposit_attempts_insert_own"
  on public.deposit_attempts for insert
  with check (user_id = auth.uid() and attempts = 1);
create policy "deposit_attempts_update_own"
  on public.deposit_attempts for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- withdrawals: own or admin to read; create own pending request;
-- admin reviews; never deleted.
create policy "withdrawals_select_own_or_admin"
  on public.withdrawals for select
  using (user_id = auth.uid() or public.is_admin());
create policy "withdrawals_insert_own_pending"
  on public.withdrawals for insert
  with check (user_id = auth.uid() and status = 'pending' and amount > 0);
create policy "withdrawals_update_admin"
  on public.withdrawals for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- public_withdrawals: PUBLIC read (anon + signed-in); admin writes.
-- This is the only public table, and it holds no account details.
create policy "public_withdrawals_select_public"
  on public.public_withdrawals for select
  to anon, authenticated
  using (true);
create policy "public_withdrawals_admin_write"
  on public.public_withdrawals for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- --- boosts: every signed-in user reads; create own pending campaign;
-- admin manages; owner cancels only while pending.
create policy "boosts_select_signed_in"
  on public.boosts for select
  using (auth.role() = 'authenticated');
create policy "boosts_insert_own_pending"
  on public.boosts for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and reward_per_view > 0 and reward_per_view <= 100
    and total_views >= 1 and total_views <= 1000
    and required_watch_seconds >= 5 and required_watch_seconds <= 180
    and total_cost = reward_per_view * total_views
    and (completed_views = 0 or completed_views is null)
    and (spent = 0 or spent is null)
  );
create policy "boosts_update_admin"
  on public.boosts for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "boosts_delete_owner_pending_or_admin"
  on public.boosts for delete
  using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

-- --- boost_claims: own or admin to read; create own pending claim for an
-- ACTIVE boost the user did not create and that still has views left;
-- admin reviews; never deleted.
create policy "boost_claims_select_own_or_admin"
  on public.boost_claims for select
  using (user_id = auth.uid() or public.is_admin());
create policy "boost_claims_insert_active_not_own"
  on public.boost_claims for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and id = 'claim-' || boost_id::text || '-' || auth.uid()::text
    and exists (
      select 1 from public.boosts b
      where b.id = boost_id
        and b.status = 'active'
        and b.user_id <> auth.uid()
        and b.completed_views < b.total_views
    )
  );
create policy "boost_claims_update_admin"
  on public.boost_claims for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- user_videos: every signed-in user reads; create own pending post;
-- admin reviews; owner cancels only while pending.
create policy "user_videos_select_signed_in"
  on public.user_videos for select
  using (auth.role() = 'authenticated');
create policy "user_videos_insert_own_pending"
  on public.user_videos for insert
  with check (user_id = auth.uid() and status = 'pending' and fee > 0);
create policy "user_videos_update_admin"
  on public.user_videos for update
  using (public.is_admin())
  with check (public.is_admin());
create policy "user_videos_delete_owner_pending_or_admin"
  on public.user_videos for delete
  using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

-- --- videos (admin watch-to-earn): signed-in read; admin writes.
create policy "videos_select_signed_in"
  on public.videos for select
  using (auth.role() = 'authenticated');
create policy "videos_admin_write"
  on public.videos for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- video_progress: own or admin; user records their own progress.
create policy "video_progress_select_own_or_admin"
  on public.video_progress for select
  using (user_id = auth.uid() or public.is_admin());
create policy "video_progress_insert_own"
  on public.video_progress for insert
  with check (user_id = auth.uid());
create policy "video_progress_update_own"
  on public.video_progress for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- referrals: referrer or admin to read; server-side writes only.
create policy "referrals_select_referrer_or_admin"
  on public.referrals for select
  using (referrer_id = auth.uid() or public.is_admin());

-- --- payment_methods: every signed-in user reads (Deposit page needs
-- them); admin manages.
create policy "payment_methods_select_signed_in"
  on public.payment_methods for select
  using (auth.role() = 'authenticated');
create policy "payment_methods_admin_write"
  on public.payment_methods for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- gateway_config: admin only. (The key hash lives here; the plaintext
-- key is never stored anywhere in this database.)
create policy "gateway_config_admin_only"
  on public.gateway_config for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- gateway_devices: admin reads; NO client writes (reader activates
-- through an Edge Function with the service role).
create policy "gateway_devices_select_admin"
  on public.gateway_devices for select
  using (public.is_admin());

-- --- reader_payments: admin reads; NO client reads or writes. Users
-- verify a TrxID through an Edge Function (service role) that answers
-- match/no-match only — the Firebase point-read is deliberately NOT
-- reproduced here, because a direct read would expose every payment
-- record to anyone who guesses a TrxID.
create policy "reader_payments_select_admin"
  on public.reader_payments for select
  using (public.is_admin());

-- --- notifications: own or admin to read; server writes; owner may mark
-- their own as read (update limited to own rows).
create policy "notifications_select_own_or_admin"
  on public.notifications for select
  using (user_id = auth.uid() or public.is_admin());
create policy "notifications_update_own"
  on public.notifications for update
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

-- --- support_tickets: own or admin; user opens their own; admin manages.
create policy "support_tickets_select_own_or_admin"
  on public.support_tickets for select
  using (user_id = auth.uid() or public.is_admin());
create policy "support_tickets_insert_own"
  on public.support_tickets for insert
  with check (user_id = auth.uid() and status = 'open');
create policy "support_tickets_update_admin"
  on public.support_tickets for update
  using (public.is_admin())
  with check (public.is_admin());

-- --- support_ticket_messages: only the ticket owner and admins.
create policy "support_ticket_messages_select_own_or_admin"
  on public.support_ticket_messages for select
  using (
    exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id
        and (t.user_id = auth.uid() or public.is_admin())
    )
  );
create policy "support_ticket_messages_insert_own_or_admin"
  on public.support_ticket_messages for insert
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id
        and (t.user_id = auth.uid() or public.is_admin())
    )
  );

-- --- platform_settings: every signed-in user reads; admin writes.
create policy "platform_settings_select_signed_in"
  on public.platform_settings for select
  using (auth.role() = 'authenticated');
create policy "platform_settings_admin_write"
  on public.platform_settings for all
  using (public.is_admin())
  with check (public.is_admin());

-- --- audit_logs: admin reads and writes (Edge Functions use the service
-- role); never updated or deleted.
create policy "audit_logs_select_admin"
  on public.audit_logs for select
  using (public.is_admin());
create policy "audit_logs_insert_admin"
  on public.audit_logs for insert
  with check (public.is_admin());

-- --- payment_logs: admin reads; any signed-in user may APPEND a line;
-- nobody edits or deletes.
create policy "payment_logs_select_admin"
  on public.payment_logs for select
  using (public.is_admin());
create policy "payment_logs_insert_signed_in"
  on public.payment_logs for insert
  to authenticated
  with check (true);

-- --- fraud_flags: admin only to read; no client writes.
create policy "fraud_flags_select_admin"
  on public.fraud_flags for select
  using (public.is_admin());

-- ---------------------------------------------------------------------------
