-- ===========================================================================
-- 0010 — Publisher Video Campaigns v2 (owner's clarified model).
--
-- ONE combined task: the publisher selects ONE platform, clicks any of
-- View / Like / Comment / Share, and the worker does ALL selected actions
-- together in a single task. There is ONE reward per task and ONE
-- quantity. Proof images: maximum 2 (publisher chooses 1 or 2).
--
-- The proof charge (platform_settings.proof_image_price x proof images x
-- quantity) is a hidden platform fee: it is included in the total cost
-- server-side and recorded on the campaign for admin records, but it is
-- NEVER shown to publisher/worker users. Users see reward per task,
-- quantity and total cost only (live total via
-- preview_video_campaign_total, which returns the total and nothing else).
--
-- When a submission is APPROVED, its proof images are deleted from
-- storage immediately (frontend deletes the objects first, then calls
-- approve_video_submission, which clears proof_urls) so storage stays
-- small no matter how many tasks complete.
--
-- Money rules unchanged: clients NEVER write wallets or
-- wallet_transactions. Publisher pays upfront (boost_fund, vc-fund-{id});
-- worker is paid on approval (boost_claim, vc-earn-{submissionId}).
--
-- Safe on top of 0009; idempotent where practical.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- video_campaigns: combined-task columns
-- ---------------------------------------------------------------------------
alter table public.video_campaigns
  add column if not exists required_actions text[],
  add column if not exists reward_per_task numeric(12,2),
  add column if not exists quantity int,
  add column if not exists completed_count int not null default 0;

-- Old per-action jsonb is no longer written by v2 (kept for old rows).
alter table public.video_campaigns alter column actions drop not null;

-- Proof images: maximum 2 from now on. Drop the old 1..5 check (whatever
-- its generated name), add 1..2. NOT VALID so any pre-v2 row with 3-5
-- images cannot block the migration; the check still applies to every
-- new/updated row. Validation is attempted and ignored if old rows exist.
do $$
declare
  v_con text;
begin
  for v_con in
    select conname from pg_constraint
     where conrelid = 'public.video_campaigns'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%proof_images%'
  loop
    execute format('alter table public.video_campaigns drop constraint %I', v_con);
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.video_campaigns'::regclass
       and conname = 'video_campaigns_proof_images_check'
  ) then
    alter table public.video_campaigns
      add constraint video_campaigns_proof_images_check
      check (proof_images between 1 and 2) not valid;
  end if;
  begin
    alter table public.video_campaigns
      validate constraint video_campaigns_proof_images_check;
  exception when others then
    raise notice 'proof_images check left NOT VALID (pre-v2 rows may exceed 2 images)';
  end;
end $$;

comment on table public.video_campaigns is 'Publisher video campaigns v2: one combined task (required_actions done together), one reward_per_task, one quantity, proof_images 1-2. Created + funded only via create_video_campaign RPC. proof_price/proof_charge are admin records, never shown to users.';

-- ---------------------------------------------------------------------------
-- video_campaign_submissions: one submission per worker per campaign
-- (it covers ALL required actions together)
-- ---------------------------------------------------------------------------
alter table public.video_campaign_submissions alter column action_type drop not null;

do $$
declare
  v_con text;
begin
  -- Drop the old action_type check (v2 stores 'all').
  for v_con in
    select conname from pg_constraint
     where conrelid = 'public.video_campaign_submissions'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%action_type%'
  loop
    execute format('alter table public.video_campaign_submissions drop constraint %I', v_con);
  end loop;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.video_campaign_submissions'::regclass
       and conname = 'vc_submissions_action_type_check'
  ) then
    alter table public.video_campaign_submissions
      add constraint vc_submissions_action_type_check
      check (action_type is null or action_type in ('view', 'like', 'comment', 'share', 'all'))
      not valid;
  end if;
  begin
    alter table public.video_campaign_submissions
      validate constraint vc_submissions_action_type_check;
  exception when others then
    raise notice 'action_type check left NOT VALID';
  end;

  -- Drop the old per-action unique constraint.
  for v_con in
    select conname from pg_constraint
     where conrelid = 'public.video_campaign_submissions'::regclass
       and contype = 'u'
  loop
    execute format('alter table public.video_campaign_submissions drop constraint %I', v_con);
  end loop;
end $$;

-- One submission per worker per campaign. (If pre-v2 duplicate rows for
-- the same worker+campaign exist, this fails loudly instead of deleting
-- data — resolve those rows, then re-run; the rest is idempotent.)
create unique index if not exists vc_submissions_campaign_worker_unique
  on public.video_campaign_submissions (campaign_id, worker_id);

comment on table public.video_campaign_submissions is 'Worker proof submissions for video campaigns v2. One per worker per campaign, covering all required actions. Proof images are deleted from storage on approval and proof_urls cleared.';

-- Insert policy v2: own row, pending, campaign active, never the
-- publisher's own campaign, EXACTLY proof_images images (1-2), reward
-- equals the campaign reward_per_task, slots still open.
drop policy if exists "vc_submissions_insert_worker" on public.video_campaign_submissions;
create policy "vc_submissions_insert_worker"
  on public.video_campaign_submissions for insert
  with check (
    worker_id = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and (action_type is null or action_type = 'all')
    and (worker_email is null or worker_email = (auth.jwt() ->> 'email'))
    and exists (
      select 1 from public.video_campaigns c
      where c.id = video_campaign_submissions.campaign_id
        and c.status = 'active'
        and c.publisher_id <> auth.uid()
        and c.reward_per_task is not null
        and c.quantity is not null
        and c.completed_count < c.quantity
        and video_campaign_submissions.reward = c.reward_per_task
        and c.proof_images = coalesce(array_length(video_campaign_submissions.proof_urls, 1), 0)
    )
  );
-- Still no client UPDATE/DELETE policy on submissions — approve/reject
-- is RPC-only.

-- ---------------------------------------------------------------------------
-- Proof image storage: allow deleting proof objects.
--  * the campaign publisher (or admin) may delete proof images referenced
--    by a PENDING submission on their campaign — the frontend deletes the
--    objects first, then approves (approval clears proof_urls);
--  * a worker may delete objects in their own {userId}/ folder (cleanup).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('proof-images', 'proof-images', true)
on conflict (id) do nothing;

drop policy if exists "proof_images_delete" on storage.objects;
create policy "proof_images_delete"
  on storage.objects for delete
  using (
    bucket_id = 'proof-images'
    and (
      public.is_admin()
      or (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1
          from public.video_campaign_submissions s
          join public.video_campaigns c on c.id = s.campaign_id
         where c.publisher_id = auth.uid()
           and s.status = 'pending'
           and exists (
             select 1 from unnest(s.proof_urls) as u(url)
              where position(objects.name in u.url) > 0
           )
      )
    )
  );

-- Setting seed (admin-editable in Admin -> Videos; never shown to users).
insert into public.platform_settings (key, value) values ('proof_image_price', '0.5')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- preview_video_campaign_total — live total for the publisher form.
-- Returns ONLY the total cost (reward + hidden proof fee) x quantity;
-- the per-image price and proof charge are never exposed to users.
-- ---------------------------------------------------------------------------
create or replace function public.preview_video_campaign_total(
  p_reward numeric,
  p_quantity int,
  p_proof_images int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reward numeric;
  v_proof_price numeric;
  v_total numeric;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  v_reward := round(coalesce(p_reward, 0), 2);
  if v_reward <= 0 or v_reward > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
  end if;
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 2 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;

  select (value)::text::numeric into v_proof_price
    from public.platform_settings
   where key = 'proof_image_price';
  v_proof_price := round(coalesce(v_proof_price, 0.5), 2);
  if v_proof_price < 0 then v_proof_price := 0; end if;

  v_total := round((v_reward + v_proof_price * p_proof_images) * p_quantity, 2);
  return jsonb_build_object('ok', true, 'total_cost', v_total);
end;
$$;
comment on function public.preview_video_campaign_total(numeric, int, int) is 'Live total cost for a video campaign (reward + hidden proof fee) x quantity. Returns the total only — proof price/charge are never exposed to users.';
revoke all on function public.preview_video_campaign_total(numeric, int, int) from public;
grant execute on function public.preview_video_campaign_total(numeric, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- create_video_campaign v2 — one combined task, one reward, one quantity,
-- proof images 1-2. Server computes the total (including the hidden proof
-- fee) and deducts upfront. Returns total only, never the proof charge.
-- ---------------------------------------------------------------------------
drop function if exists public.create_video_campaign(text, text, text, jsonb, int);

create or replace function public.create_video_campaign(
  p_platform text,
  p_title text,
  p_link text,
  p_actions text[],
  p_reward numeric,
  p_quantity int,
  p_proof_images int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_title text;
  v_link text;
  v_actions text[] := '{}';
  v_action text;
  v_reward numeric;
  v_proof_price numeric;
  v_proof_charge numeric;
  v_total numeric;
  v_campaign_id uuid;
  v_balance numeric;
  v_txn_id text;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if p_platform is null or p_platform not in (
    'YouTube', 'Facebook', 'TikTok', 'Instagram', 'X (Twitter)', 'Telegram',
    'WhatsApp', 'Snapchat', 'LinkedIn', 'Pinterest', 'Website', 'Other'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_platform');
  end if;
  v_title := trim(coalesce(p_title, ''));
  if v_title = '' or length(v_title) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;
  v_link := trim(coalesce(p_link, ''));
  if v_link !~ '^https?://' or length(v_link) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  if p_actions is null or coalesce(array_length(p_actions, 1), 0) < 1
     or array_length(p_actions, 1) > 4 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_actions');
  end if;
  foreach v_action in array p_actions
  loop
    if v_action is null or v_action not in ('view', 'like', 'comment', 'share') then
      return jsonb_build_object('ok', false, 'reason', 'invalid_action_type');
    end if;
    if v_action = any (v_actions) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_action');
    end if;
    v_actions := v_actions || v_action;
  end loop;
  v_reward := round(coalesce(p_reward, 0), 2);
  if v_reward <= 0 or v_reward > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
  end if;
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 2 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;

  -- Proof price is read server-side (admin setting), never from the client,
  -- and never returned to the client.
  select (value)::text::numeric into v_proof_price
    from public.platform_settings
   where key = 'proof_image_price';
  v_proof_price := round(coalesce(v_proof_price, 0.5), 2);
  if v_proof_price < 0 then v_proof_price := 0; end if;

  v_proof_charge := round(v_proof_price * p_proof_images * p_quantity, 2);
  v_total := round(v_reward * p_quantity, 2) + v_proof_charge;

  -- Lock the publisher wallet and check the balance before any write.
  select balance into v_balance
    from public.wallets
   where user_id = v_me
   for update;
  if v_balance is null then v_balance := 0; end if;
  if v_balance < v_total then
    return jsonb_build_object(
      'ok', false, 'reason', 'insufficient_balance',
      'balance', v_balance, 'total_cost', v_total
    );
  end if;

  v_campaign_id := gen_random_uuid();
  insert into public.video_campaigns (
    id, publisher_id, platform, title, link, actions,
    required_actions, reward_per_task, quantity, completed_count,
    proof_images, proof_price, proof_charge, total_cost, status
  ) values (
    v_campaign_id, v_me, p_platform, v_title, v_link, to_jsonb(v_actions),
    v_actions, v_reward, p_quantity, 0,
    p_proof_images, v_proof_price, v_proof_charge, v_total, 'active'
  );

  -- Ledger row first (idempotency vc-fund-{campaignId}), then deduct.
  v_txn_id := 'vc-fund-' || v_campaign_id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_me, 'boost_fund', -v_total, 'completed', v_campaign_id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  if not found then
    raise exception 'duplicate campaign funding';
  end if;

  update public.wallets
     set balance = balance - v_total, updated_at = now()
   where user_id = v_me;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'total_cost', v_total,
    'balance', v_balance - v_total
  );
end;
$$;
comment on function public.create_video_campaign(text, text, text, text[], numeric, int, int) is 'Create + fund a v2 video campaign: one combined task, one reward_per_task, one quantity, proof_images 1-2. Server total = (reward + hidden proof fee) x quantity, deducted upfront (boost_fund, vc-fund-{id}). Returns total only.';
revoke all on function public.create_video_campaign(text, text, text, text[], numeric, int, int) from public;
grant execute on function public.create_video_campaign(text, text, text, text[], numeric, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- approve_video_submission v2 — pay the worker reward_per_task, increment
-- completed_count, complete the campaign when full, and CLEAR proof_urls
-- (the frontend deletes the storage objects BEFORE calling this; the
-- cleared urls are returned for reference/cleanup). Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.approve_video_submission(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_sub public.video_campaign_submissions%rowtype;
  v_camp public.video_campaigns%rowtype;
  v_reward numeric;
  v_completed int;
  v_status text;
  v_txn_id text;
  v_inserted boolean;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select * into v_sub
    from public.video_campaign_submissions
   where id = p_submission_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'submission_not_found');
  end if;

  select * into v_camp
    from public.video_campaigns
   where id = v_sub.campaign_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'campaign_not_found');
  end if;

  if v_camp.publisher_id <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_publisher');
  end if;
  if v_sub.status = 'approved' then
    return jsonb_build_object(
      'ok', true, 'already_approved', true,
      'reward', v_sub.reward, 'proof_urls', '[]'::jsonb
    );
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_sub.status);
  end if;
  if v_camp.quantity is null or v_camp.reward_per_task is null then
    return jsonb_build_object('ok', false, 'reason', 'legacy_campaign');
  end if;
  if v_camp.completed_count >= v_camp.quantity then
    return jsonb_build_object('ok', false, 'reason', 'campaign_full');
  end if;

  v_reward := v_camp.reward_per_task;

  -- Pay the worker (ledger first; UNIQUE idempotency key is the guard).
  v_txn_id := 'vc-earn-' || v_sub.id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_sub.worker_id, 'boost_claim', v_reward, 'completed', v_sub.campaign_id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if v_inserted then
    insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
    values (v_sub.worker_id, v_reward, v_reward, 0)
    on conflict (user_id) do update
      set balance = public.wallets.balance + v_reward,
          total_earned = public.wallets.total_earned + v_reward,
          updated_at = now();
  end if;

  -- Approved: proof images are deleted from storage by the frontend
  -- before this call; clear the urls here so nothing references them.
  update public.video_campaign_submissions
     set status = 'approved',
         reward = v_reward,
         proof_urls = '{}',
         reviewed_by = v_me,
         reviewed_at = now(),
         updated_at = now()
   where id = v_sub.id;

  v_completed := v_camp.completed_count + 1;
  v_status := case when v_completed >= v_camp.quantity then 'completed' else v_camp.status end;
  update public.video_campaigns
     set completed_count = v_completed, status = v_status, updated_at = now()
   where id = v_camp.id;

  return jsonb_build_object(
    'ok', true, 'already_approved', false,
    'reward', v_reward,
    'completed_count', v_completed,
    'quantity', v_camp.quantity,
    'campaign_status', v_status,
    'proof_urls', to_jsonb(coalesce(v_sub.proof_urls, '{}'::text[]))
  );
end;
$$;
comment on function public.approve_video_submission(uuid) is 'Approve a v2 video campaign submission: pays reward_per_task (boost_claim, vc-earn-{submissionId}), increments completed_count, completes the campaign when full, clears proof_urls (frontend deletes the storage objects first). Publisher or admin only.';
revoke all on function public.approve_video_submission(uuid) from public;
grant execute on function public.approve_video_submission(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- reject_video_submission — unchanged behaviour, compatible with v2
-- columns. Proof images are KEPT on reject (only approval deletes them).
-- ---------------------------------------------------------------------------
create or replace function public.reject_video_submission(p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_sub public.video_campaign_submissions%rowtype;
  v_publisher uuid;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;

  select * into v_sub
    from public.video_campaign_submissions
   where id = p_submission_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'submission_not_found');
  end if;

  select publisher_id into v_publisher
    from public.video_campaigns
   where id = v_sub.campaign_id;
  if v_publisher is null then
    return jsonb_build_object('ok', false, 'reason', 'campaign_not_found');
  end if;
  if v_publisher <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_publisher');
  end if;
  if v_sub.status = 'rejected' then
    return jsonb_build_object('ok', true, 'already_rejected', true);
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_sub.status);
  end if;

  update public.video_campaign_submissions
     set status = 'rejected', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where id = v_sub.id;

  return jsonb_build_object('ok', true, 'already_rejected', false);
end;
$$;
comment on function public.reject_video_submission(uuid) is 'Reject a pending video campaign submission. No money moves, proof images are kept, the slot frees for another worker. Publisher or admin only.';
revoke all on function public.reject_video_submission(uuid) from public;
grant execute on function public.reject_video_submission(uuid) to authenticated;
