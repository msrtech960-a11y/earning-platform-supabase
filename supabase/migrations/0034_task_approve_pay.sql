-- 0034_task_approve_pay.sql — worker paid ONLY after publisher accepts
-- marker: task approve pay publisher deposit balance
-- General tasks previously had no approve/pay path: submissions stayed
-- pending and nobody was paid. Now the task publisher (or admin) approves:
-- reward is deducted from the publisher Deposit balance
-- (wallets.publisher_balance) and credited to the worker Earning balance.
-- Insufficient Deposit balance = approval fails, worker is not paid free.
-- Idempotent ledger keys task-earn-{id} / task-fund-{id}.

create or replace function public.approve_task_submission(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_sub public.task_submissions%rowtype;
  v_task public.tasks%rowtype;
  v_reward numeric;
  v_pub_balance numeric;
  v_txn_id text;
  v_inserted boolean;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select * into v_sub from public.task_submissions
   where id = p_submission_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'submission_not_found');
  end if;

  select * into v_task from public.tasks where id = v_sub.task_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'task_not_found');
  end if;

  if v_task.created_by <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_publisher');
  end if;
  if v_sub.user_id = v_task.created_by then
    return jsonb_build_object('ok', false, 'reason', 'own_task');
  end if;
  if v_sub.status = 'approved' then
    return jsonb_build_object('ok', true, 'already_approved', true, 'reward', v_task.reward);
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_sub.status);
  end if;

  v_reward := v_task.reward;

  -- Publisher must have the reward in Deposit balance.
  insert into public.wallets (user_id) values (v_task.created_by)
  on conflict (user_id) do nothing;
  select publisher_balance into v_pub_balance
    from public.wallets where user_id = v_task.created_by for update;
  if coalesce(v_pub_balance, 0) < v_reward then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_deposit_balance',
      'publisher_balance', coalesce(v_pub_balance, 0), 'reward', v_reward);
  end if;

  -- Deduct publisher (ledger first; idempotency key is the guard).
  v_txn_id := 'task-fund-' || v_sub.id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_task.created_by, 'boost_fund', -v_reward, 'completed', v_task.id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if v_inserted then
    update public.wallets
       set publisher_balance = publisher_balance - v_reward, updated_at = now()
     where user_id = v_task.created_by;
  end if;

  -- Credit worker Earning balance.
  v_txn_id := 'task-earn-' || v_sub.id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_sub.user_id, 'boost_claim', v_reward, 'completed', v_task.id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if v_inserted then
    insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
    values (v_sub.user_id, v_reward, v_reward, 0)
    on conflict (user_id) do update
      set balance = public.wallets.balance + v_reward,
          total_earned = public.wallets.total_earned + v_reward,
          updated_at = now();
  end if;

  update public.task_submissions
     set status = 'approved', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where id = v_sub.id;

  return jsonb_build_object('ok', true, 'already_approved', false, 'reward', v_reward);
end;
$$;
comment on function public.approve_task_submission(uuid) is 'Publisher/admin approves a general task submission: deducts reward from publisher Deposit balance, credits worker Earning balance. Worker is paid only on approval.';
revoke all on function public.approve_task_submission(uuid) from public;
grant execute on function public.approve_task_submission(uuid) to authenticated;

create or replace function public.reject_task_submission(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_sub public.task_submissions%rowtype;
  v_task public.tasks%rowtype;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  select * into v_sub from public.task_submissions
   where id = p_submission_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'submission_not_found');
  end if;
  select * into v_task from public.tasks where id = v_sub.task_id;
  if v_task.created_by <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_publisher');
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_sub.status);
  end if;
  update public.task_submissions
     set status = 'rejected', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where id = v_sub.id;
  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.reject_task_submission(uuid) is 'Publisher/admin rejects a pending general task submission. No money moves.';
revoke all on function public.reject_task_submission(uuid) from public;
grant execute on function public.reject_task_submission(uuid) to authenticated;
