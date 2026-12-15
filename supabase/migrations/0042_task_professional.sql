-- 0042_task_professional.sql — general Tasks get the same professional
-- system as video campaigns (William 2026-12-15): platform PNG + action
-- features (Website visit / Sign up / Download app / Install app / Rate /
-- Review + all social actions), proof images 1-5 uploaded by the worker,
-- quantity (how many workers), VPN guideline. Boost tab removed from UI
-- (boosts table/data untouched).
-- Money path unchanged: publisher approves -> reward deducted from
-- publisher Deposit balance, credited to worker Earning (0034). New:
-- quantity cap enforced on approve, proof images cleared on approve
-- (client deletes storage objects first, like video campaigns).

alter table public.tasks
  add column if not exists required_actions text[] not null default '{}',
  add column if not exists proof_images int not null default 1,
  add column if not exists quantity int,
  add column if not exists completed_count int not null default 0,
  add column if not exists vpn_required boolean not null default false,
  add column if not exists vpn_note text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tasks_proof_images_check'
  ) then
    alter table public.tasks
      add constraint tasks_proof_images_check check (proof_images between 1 and 5);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'tasks_quantity_check'
  ) then
    alter table public.tasks
      add constraint tasks_quantity_check check (quantity is null or quantity >= 1);
  end if;
end $$;

alter table public.task_submissions
  add column if not exists proof_urls text[] not null default '{}';

comment on column public.tasks.required_actions is 'Action features the worker does together (view/like/signup/download/install/...).';
comment on column public.tasks.proof_images is 'Proof screenshots the worker must upload (1-5).';
comment on column public.tasks.quantity is 'How many workers needed; null = no cap (legacy tasks).';
comment on column public.task_submissions.proof_urls is 'Worker proof screenshots; cleared on approval after storage delete.';

-- Approve: same money move as 0034 + quantity cap + completed_count +
-- proof cleared. Idempotent ledger keys unchanged.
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
  if v_task.quantity is not null
     and coalesce(v_task.completed_count, 0) >= v_task.quantity then
    return jsonb_build_object('ok', false, 'reason', 'task_full');
  end if;

  v_reward := v_task.reward;

  insert into public.wallets (user_id) values (v_task.created_by)
  on conflict (user_id) do nothing;
  select publisher_balance into v_pub_balance
    from public.wallets where user_id = v_task.created_by for update;
  if coalesce(v_pub_balance, 0) < v_reward then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_deposit_balance',
      'publisher_balance', coalesce(v_pub_balance, 0), 'reward', v_reward);
  end if;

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
     set status = 'approved', reviewed_by = v_me, reviewed_at = now(),
         proof_urls = '{}', proof_url = null, updated_at = now()
   where id = v_sub.id;

  update public.tasks
     set completed_count = coalesce(completed_count, 0) + 1,
         status = case
           when quantity is not null
            and coalesce(completed_count, 0) + 1 >= quantity
           then 'completed'::public.task_status
           else status
         end,
         updated_at = now()
   where id = v_task.id;

  return jsonb_build_object('ok', true, 'already_approved', false, 'reward', v_reward);
end;
$$;
comment on function public.approve_task_submission(uuid) is 'Publisher/admin approves a general task submission: deducts reward from publisher Deposit balance, credits worker Earning balance, quantity cap, proof cleared. Worker is paid only on approval.';
revoke all on function public.approve_task_submission(uuid) from public;
grant execute on function public.approve_task_submission(uuid) to authenticated;

-- Edit & republish with the new professional fields.
drop function if exists public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text);

create or replace function public.update_own_task(
  p_task_id uuid,
  p_title text,
  p_description text,
  p_type text,
  p_platform text,
  p_url text,
  p_reward numeric,
  p_country text,
  p_proxy boolean,
  p_publish boolean default true,
  p_image_url text default null,
  p_actions text[] default null,
  p_proof_images int default null,
  p_quantity int default null,
  p_vpn_required boolean default null,
  p_vpn_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_task record;
  v_url text;
  v_image_url text;
begin
  if v_me is null then return jsonb_build_object('ok', false, 'reason', 'not_signed_in'); end if;
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_task.created_by <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_owner');
  end if;
  if trim(coalesce(p_title, '')) = '' or length(trim(p_title)) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;
  if p_reward is null or p_reward <= 0 or p_reward > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
  end if;
  if p_proof_images is not null and (p_proof_images < 1 or p_proof_images > 5) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;
  if p_quantity is not null and p_quantity < 1 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
  end if;
  v_url := nullif(trim(coalesce(p_url, '')), '');
  if v_url is not null and v_url !~ '^https?://' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  v_image_url := case
    when p_image_url is null then v_task.image_url
    else nullif(trim(p_image_url), '')
  end;
  if v_image_url is not null and v_image_url not like '%/storage/v1/object/public/campaign-images/%' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_image');
  end if;
  update public.tasks set
    title = trim(p_title),
    description = left(trim(coalesce(p_description, '')), 2000),
    image_url = v_image_url,
    type = nullif(trim(coalesce(p_type, '')), ''),
    platform = coalesce(nullif(trim(coalesce(p_platform, '')), ''), platform),
    url = v_url,
    reward = round(p_reward, 2),
    country = nullif(trim(coalesce(p_country, '')), ''),
    proxy = coalesce(p_proxy, false),
    required_actions = coalesce(p_actions, required_actions),
    proof_images = coalesce(p_proof_images, proof_images),
    quantity = coalesce(p_quantity, quantity),
    vpn_required = coalesce(p_vpn_required, vpn_required),
    vpn_note = case
      when coalesce(p_vpn_required, vpn_required)
      then left(trim(coalesce(p_vpn_note, vpn_note, '')), 200)
      else ''
    end,
    status = case when coalesce(p_publish, true) then 'active'::public.task_status else status end,
    updated_at = now()
  where id = p_task_id;
  return jsonb_build_object('ok', true, 'task_id', p_task_id);
end;
$$;
revoke all on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text, text[], int, int, boolean, text) from public;
grant execute on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text, text[], int, int, boolean, text) to authenticated;
