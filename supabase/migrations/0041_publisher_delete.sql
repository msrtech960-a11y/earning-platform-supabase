-- 0041 — Publisher can delete own video campaign / general task
-- (William 2026-12-15). RUN AFTER 0040_task_deleted_status.sql.
--
-- Video campaigns are funded upfront from the Deposit balance
-- (create_video_campaign, vc-fund-{id}), so deleting one refunds the
-- REMAINING budget to the publisher Deposit balance:
--   refund = total_cost - completed_count x (reward + proof fee)
-- i.e. every uncompleted slot comes back in full; completed slots
-- (worker already paid + proof fee) stay spent. Ledger row
-- vc-refund-{campaignId}, type boost_refund — idempotent, a second
-- delete can never refund twice.
--
-- General tasks are NOT funded upfront (publisher pays on approve,
-- 0034), so deleting one moves no money.
--
-- Safety rules, both kinds:
--   * Owner or admin only. Refund always goes to the publisher.
--   * Blocked while worker submissions are still PENDING — the
--     publisher must approve/reject them first, so a publisher can
--     never collect workers' proof, delete, and take the money back.
--   * Soft delete (campaign status 'cancelled', task status
--     'deleted'): the row stays for transaction titles / history,
--     workers stop seeing it, and triggers below stop a deleted
--     item from being resurrected by edit-&-republish or approved
--     after deletion (which would pay out refunded money).

create or replace function public.delete_video_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_camp public.video_campaigns%rowtype;
  v_pending int;
  v_unit numeric;
  v_refund numeric;
  v_txn_id text;
  v_inserted boolean;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select * into v_camp from public.video_campaigns
   where id = p_campaign_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_camp.publisher_id <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_owner');
  end if;
  if v_camp.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'already_deleted', true, 'refund', 0, 'title', v_camp.title);
  end if;

  select count(*) into v_pending
    from public.video_campaign_submissions
   where campaign_id = p_campaign_id and status = 'pending';
  if v_pending > 0 then
    return jsonb_build_object(
      'ok', false, 'reason', 'pending_submissions', 'pending_count', v_pending
    );
  end if;

  -- Remaining budget: total paid upfront minus what completed slots
  -- consumed (reward paid to workers + proof fee per completed slot).
  v_unit := coalesce(v_camp.reward_per_task, 0)
          + coalesce(v_camp.proof_price, 0) * coalesce(v_camp.proof_images, 0);
  v_refund := greatest(
    round(coalesce(v_camp.total_cost, 0)
          - round(coalesce(v_camp.completed_count, 0) * v_unit, 2), 2),
    0
  );

  if v_refund > 0 then
    v_txn_id := 'vc-refund-' || v_camp.id::text;
    insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
    values (v_txn_id, v_camp.publisher_id, 'boost_refund', v_refund, 'completed', v_camp.id::text, v_txn_id)
    on conflict (idempotency_key) do nothing;
    v_inserted := found;
    if v_inserted then
      insert into public.wallets (user_id) values (v_camp.publisher_id)
      on conflict (user_id) do nothing;
      update public.wallets
         set publisher_balance = coalesce(publisher_balance, 0) + v_refund,
             updated_at = now()
       where user_id = v_camp.publisher_id;
    else
      v_refund := 0;
    end if;
  end if;

  update public.video_campaigns
     set status = 'cancelled', updated_at = now()
   where id = p_campaign_id;

  return jsonb_build_object(
    'ok', true,
    'already_deleted', false,
    'refund', v_refund,
    'remaining_slots', greatest(coalesce(v_camp.quantity, 0) - coalesce(v_camp.completed_count, 0), 0),
    'title', v_camp.title
  );
end;
$$;
comment on function public.delete_video_campaign(uuid) is 'Publisher/admin deletes own video campaign: blocked while submissions are pending, refunds remaining budget (total_cost - completed x unit) to publisher Deposit balance (boost_refund, vc-refund-{id}), status cancelled. Idempotent.';
revoke all on function public.delete_video_campaign(uuid) from public;
grant execute on function public.delete_video_campaign(uuid) to authenticated;

create or replace function public.delete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_task public.tasks%rowtype;
  v_pending int;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_task.created_by <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_owner');
  end if;
  if v_task.status = 'deleted' then
    return jsonb_build_object('ok', true, 'already_deleted', true, 'title', v_task.title);
  end if;

  select count(*) into v_pending
    from public.task_submissions
   where task_id = p_task_id and status = 'pending';
  if v_pending > 0 then
    return jsonb_build_object(
      'ok', false, 'reason', 'pending_submissions', 'pending_count', v_pending
    );
  end if;

  -- No upfront funding for general tasks, so no refund moves.
  update public.tasks
     set status = 'deleted', updated_at = now()
   where id = p_task_id;

  return jsonb_build_object('ok', true, 'already_deleted', false, 'title', v_task.title);
end;
$$;
comment on function public.delete_task(uuid) is 'Publisher/admin deletes own general task: blocked while submissions are pending, status deleted. No money moves (general tasks pay on approve). Idempotent.';
revoke all on function public.delete_task(uuid) from public;
grant execute on function public.delete_task(uuid) to authenticated;

-- A deleted campaign/task can never come back (edit-&-republish sets
-- status back to active — after a refund that would be a free
-- campaign), and a submission on a deleted item can never be
-- approved (that would pay out money already refunded).
create or replace function public.guard_deleted_campaign()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'campaign_deleted';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_deleted_campaign on public.video_campaigns;
create trigger guard_deleted_campaign
  before update on public.video_campaigns
  for each row execute function public.guard_deleted_campaign();

create or replace function public.guard_deleted_task()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'deleted' and new.status <> 'deleted' then
    raise exception 'task_deleted';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_deleted_task on public.tasks;
create trigger guard_deleted_task
  before update on public.tasks
  for each row execute function public.guard_deleted_task();

create or replace function public.guard_approve_deleted_campaign()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'approved' and old.status <> 'approved'
     and exists (
       select 1 from public.video_campaigns
        where id = new.campaign_id and status = 'cancelled'
     ) then
    raise exception 'campaign_deleted';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_approve_deleted_campaign on public.video_campaign_submissions;
create trigger guard_approve_deleted_campaign
  before update on public.video_campaign_submissions
  for each row execute function public.guard_approve_deleted_campaign();

create or replace function public.guard_approve_deleted_task()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'approved' and old.status <> 'approved'
     and exists (
       select 1 from public.tasks
        where id = new.task_id and status = 'deleted'
     ) then
    raise exception 'task_deleted';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_approve_deleted_task on public.task_submissions;
create trigger guard_approve_deleted_task
  before update on public.task_submissions
  for each row execute function public.guard_approve_deleted_task();
