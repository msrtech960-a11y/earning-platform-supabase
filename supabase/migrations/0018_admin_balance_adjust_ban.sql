-- ===========================================================================
-- 0018 — Admin balance adjustment + suspended/banned enforcement.
--
-- admin_adjust_balance(): the ONLY way an admin edits a user's balance.
-- SECURITY DEFINER + is_admin() check inside, so a normal user calling it
-- (even directly via the API) is rejected. Wallets / wallet_transactions
-- have no client INSERT/UPDATE RLS policy at all (0001), so users can
-- never write their own balance — this RPC is admin-only server code.
-- Every adjustment writes a signed 'adjustment' ledger row + audit log.
--
-- Suspended/banned users: restrictive RLS policies block new money/task
-- writes server-side (the app also shows a banned screen + sign-out).
-- Deposit verification / reader logic is NOT touched.
-- Idempotent: safe to run more than once.
-- ===========================================================================

create or replace function public.admin_adjust_balance(
  p_user_id uuid,
  p_balance text,          -- 'earning' | 'deposit'
  p_delta numeric,         -- signed: + add, - subtract
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.wallets%rowtype;
  v_txn_id text;
  v_new_balance numeric;
  v_actor_role public.user_role;
begin
  if auth.uid() is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'admin_only');
  end if;
  if p_balance not in ('earning', 'deposit') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_balance');
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'user_not_found');
  end if;

  insert into public.wallets (user_id) values (p_user_id)
  on conflict (user_id) do nothing;

  select * into v_wallet from public.wallets where user_id = p_user_id for update;

  if p_balance = 'earning' then
    v_new_balance := v_wallet.balance + p_delta;
    if v_new_balance < 0 then
      return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
        'balance', v_wallet.balance);
    end if;
    update public.wallets set balance = v_new_balance where user_id = p_user_id;
  else
    v_new_balance := coalesce(v_wallet.publisher_balance, 0) + p_delta;
    if v_new_balance < 0 then
      return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
        'balance', coalesce(v_wallet.publisher_balance, 0));
    end if;
    update public.wallets set publisher_balance = v_new_balance where user_id = p_user_id;
  end if;

  v_txn_id := 'adj-' || gen_random_uuid()::text;
  insert into public.wallet_transactions
    (id, user_id, type, amount, status, reference_id, idempotency_key)
  values
    (v_txn_id, p_user_id, 'adjustment', p_delta, 'completed',
     'admin:' || p_balance, v_txn_id);

  select role into v_actor_role from public.profiles where id = auth.uid();
  insert into public.audit_logs
    (actor_id, actor_role, action, entity_type, entity_id, details)
  values
    (auth.uid(), coalesce(v_actor_role, 'admin'), 'admin_balance_adjust',
     'profile', p_user_id::text,
     p_balance || ' ' || (case when p_delta > 0 then '+' else '' end)
       || p_delta::text || ' Tk -> ' || v_new_balance::text || ' Tk'
       || case when coalesce(trim(p_reason), '') <> ''
               then ' (' || trim(p_reason) || ')' else '' end);

  return jsonb_build_object('ok', true, 'balance_type', p_balance,
    'delta', p_delta, 'new_balance', v_new_balance);
end;
$$;

revoke all on function public.admin_adjust_balance(uuid, text, numeric, text) from public, anon;
grant execute on function public.admin_adjust_balance(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Suspended / banned enforcement (server side).
-- current_user_blocked(): true when the caller's profile is suspended/banned.
-- Restrictive policies AND with the existing permissive ones, so a blocked
-- user cannot create withdrawals, task/video submissions, tasks, boosts or
-- deposits even by calling the API directly. Admins are not exempted here
-- for their own user actions; admin RPCs check is_admin() separately.
-- ---------------------------------------------------------------------------
create or replace function public.current_user_blocked()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status in ('suspended', 'banned')
  );
$$;

revoke all on function public.current_user_blocked() from public, anon;
grant execute on function public.current_user_blocked() to authenticated;

drop policy if exists "blocked_no_withdrawal_insert" on public.withdrawals;
create policy "blocked_no_withdrawal_insert"
  on public.withdrawals as restrictive for insert to authenticated
  with check (not public.current_user_blocked());

drop policy if exists "blocked_no_deposit_insert" on public.deposits;
create policy "blocked_no_deposit_insert"
  on public.deposits as restrictive for insert to authenticated
  with check (not public.current_user_blocked());

drop policy if exists "blocked_no_task_insert" on public.tasks;
create policy "blocked_no_task_insert"
  on public.tasks as restrictive for insert to authenticated
  with check (public.is_admin() or not public.current_user_blocked());

drop policy if exists "blocked_no_task_submission_insert" on public.task_submissions;
create policy "blocked_no_task_submission_insert"
  on public.task_submissions as restrictive for insert to authenticated
  with check (not public.current_user_blocked());

drop policy if exists "blocked_no_boost_insert" on public.boosts;
create policy "blocked_no_boost_insert"
  on public.boosts as restrictive for insert to authenticated
  with check (public.is_admin() or not public.current_user_blocked());

drop policy if exists "blocked_no_vc_submission_insert" on public.video_campaign_submissions;
create policy "blocked_no_vc_submission_insert"
  on public.video_campaign_submissions as restrictive for insert to authenticated
  with check (not public.current_user_blocked());
