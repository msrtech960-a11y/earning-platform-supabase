-- ===========================================================================
-- 0009 — Publisher Video Campaigns.
--
-- A Publisher creates a video campaign: ONE platform, one or more actions
-- (view / like / comment / share), a reward + quantity per action, and a
-- proof-image requirement (1-5 images the worker must upload). The total
-- cost = sum(reward x quantity) + proof charge, where the proof charge =
-- proof_image_price (platform_settings, admin-editable, default 0.50 Tk)
-- x proof images x total quantity across actions. The proof charge is a
-- platform fee — it is NOT paid to the worker.
--
-- Money rules (same as everywhere else): clients NEVER write wallets or
-- wallet_transactions. The publisher pays upfront through
-- create_video_campaign (type 'boost_fund', idempotency vc-fund-{id});
-- the worker is paid on approval through approve_video_submission
-- (type 'boost_claim', idempotency vc-earn-{submissionId}). The server
-- computes every total — a client-sent price/total is never trusted.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.video_campaigns (
  id uuid primary key default gen_random_uuid(),
  publisher_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in (
    'YouTube', 'Facebook', 'TikTok', 'Instagram', 'X (Twitter)', 'Telegram',
    'WhatsApp', 'Snapchat', 'LinkedIn', 'Pinterest', 'Website', 'Other'
  )),
  title text not null,
  link text not null,
  -- [{"type":"view","reward":2.00,"quantity":100,"completed":0}, ...]
  actions jsonb not null,
  proof_images int not null check (proof_images between 1 and 5),
  -- Snapshot of platform_settings.proof_image_price at creation time.
  proof_price numeric(12,2) not null default 0.50,
  proof_charge numeric(12,2) not null default 0,
  total_cost numeric(12,2) not null default 0,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.video_campaigns is 'Publisher video campaigns. Created + funded only via create_video_campaign RPC (publisher pays upfront). actions jsonb holds per-action reward/quantity/completed.';

create table if not exists public.video_campaign_submissions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.video_campaigns (id) on delete cascade,
  worker_id uuid not null references public.profiles (id) on delete cascade,
  -- Display copy for the publisher review list (RLS forces it to equal the
  -- caller's JWT email, so it cannot be spoofed).
  worker_email text,
  action_type text not null check (action_type in ('view', 'like', 'comment', 'share')),
  reward numeric(12,2) not null,
  proof_urls text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, worker_id, action_type)
);
comment on table public.video_campaign_submissions is 'Worker proof submissions for video campaigns. One per worker per action per campaign. Approved via approve_video_submission RPC (worker paid then).';

create index if not exists idx_video_campaigns_publisher on public.video_campaigns (publisher_id);
create index if not exists idx_video_campaigns_status on public.video_campaigns (status);
create index if not exists idx_vc_submissions_campaign on public.video_campaign_submissions (campaign_id);
create index if not exists idx_vc_submissions_worker on public.video_campaign_submissions (worker_id);

drop trigger if exists set_updated_at_video_campaigns on public.video_campaigns;
create trigger set_updated_at_video_campaigns
  before update on public.video_campaigns
  for each row execute function public.set_updated_at();

drop trigger if exists set_updated_at_vc_submissions on public.video_campaign_submissions;
create trigger set_updated_at_vc_submissions
  before update on public.video_campaign_submissions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.video_campaigns enable row level security;
alter table public.video_campaign_submissions enable row level security;

-- Campaigns: signed-in users see active campaigns; the publisher sees
-- their own in any status; admins see all. No client INSERT/UPDATE/DELETE
-- policy — campaigns are created/funded/completed only by the RPCs below.
drop policy if exists "video_campaigns_select" on public.video_campaigns;
create policy "video_campaigns_select"
  on public.video_campaigns for select
  using (
    auth.role() = 'authenticated'
    and (status = 'active' or publisher_id = auth.uid() or public.is_admin())
  );

-- Submissions: the worker, the campaign publisher, or an admin may read.
drop policy if exists "vc_submissions_select" on public.video_campaign_submissions;
create policy "vc_submissions_select"
  on public.video_campaign_submissions for select
  using (
    worker_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.video_campaigns c
      where c.id = video_campaign_submissions.campaign_id
        and c.publisher_id = auth.uid()
    )
  );

-- Submissions insert (worker): own row, pending, campaign active, never
-- the publisher's own campaign, EXACTLY proof_images proof images, the
-- action exists on the campaign with slots still open, and the reward
-- equals the campaign's action reward (snapshot, not client-invented).
drop policy if exists "vc_submissions_insert_worker" on public.video_campaign_submissions;
create policy "vc_submissions_insert_worker"
  on public.video_campaign_submissions for insert
  with check (
    worker_id = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and (worker_email is null or worker_email = (auth.jwt() ->> 'email'))
    and exists (
      select 1 from public.video_campaigns c
      where c.id = video_campaign_submissions.campaign_id
        and c.status = 'active'
        and c.publisher_id <> auth.uid()
        and c.proof_images = coalesce(array_length(video_campaign_submissions.proof_urls, 1), 0)
        and exists (
          select 1 from jsonb_array_elements(c.actions) a
          where a ->> 'type' = video_campaign_submissions.action_type
            and (a ->> 'reward')::numeric = video_campaign_submissions.reward
            and (a ->> 'completed')::int < (a ->> 'quantity')::int
        )
    )
  );
-- No client UPDATE/DELETE policy on submissions — approve/reject is RPC-only.

-- ---------------------------------------------------------------------------
-- Proof image storage: public-read bucket, authenticated upload into the
-- user's own folder ({userId}/...).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('proof-images', 'proof-images', true)
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'proof_images_public_read') then
    create policy "proof_images_public_read" on storage.objects for select
      using (bucket_id = 'proof-images');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'proof_images_auth_upload') then
    create policy "proof_images_auth_upload" on storage.objects for insert
      with check (
        bucket_id = 'proof-images'
        and auth.role() = 'authenticated'
        and (storage.foldername(name))[1] = auth.uid()::text
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Setting: per-proof-image price (Tk). Admin edits it in Admin -> Videos.
-- ---------------------------------------------------------------------------
insert into public.platform_settings (key, value) values ('proof_image_price', '0.5')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- create_video_campaign — validate, price server-side, deduct upfront.
-- p_actions: [{"type":"view","reward":2,"quantity":100}, ...]
-- Returns {ok, campaign_id, total_cost, proof_charge, proof_price, balance}
-- or {ok:false, reason} — reason 'insufficient_balance' carries balance+total.
-- ---------------------------------------------------------------------------
create or replace function public.create_video_campaign(
  p_platform text,
  p_title text,
  p_link text,
  p_actions jsonb,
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
  v_actions jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_elem jsonb;
  v_type text;
  v_reward numeric;
  v_qty numeric;
  v_total_qty int := 0;
  v_actions_cost numeric := 0;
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
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 5 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;
  if p_actions is null or jsonb_typeof(p_actions) <> 'array'
     or jsonb_array_length(p_actions) < 1 or jsonb_array_length(p_actions) > 4 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_actions');
  end if;

  for v_elem in select * from jsonb_array_elements(p_actions)
  loop
    v_type := v_elem ->> 'type';
    if v_type is null or v_type not in ('view', 'like', 'comment', 'share') then
      return jsonb_build_object('ok', false, 'reason', 'invalid_action_type');
    end if;
    if v_type = any (v_seen) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_action');
    end if;
    v_seen := v_seen || v_type;
    begin
      v_reward := (v_elem ->> 'reward')::numeric;
      v_qty := (v_elem ->> 'quantity')::numeric;
    exception when others then
      return jsonb_build_object('ok', false, 'reason', 'invalid_action_amount');
    end;
    if v_reward is null or v_reward <= 0 or v_reward > 100000 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
    end if;
    if v_qty is null or v_qty < 1 or v_qty > 100000 or v_qty <> floor(v_qty) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
    end if;
    v_reward := round(v_reward, 2);
    if v_reward <= 0 then
      return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
    end if;
    v_total_qty := v_total_qty + v_qty::int;
    v_actions_cost := v_actions_cost + v_reward * v_qty;
    v_actions := v_actions || jsonb_build_object(
      'type', v_type, 'reward', v_reward, 'quantity', v_qty::int, 'completed', 0
    );
  end loop;

  -- Proof price is read server-side (admin setting), never from the client.
  select (value)::text::numeric into v_proof_price
    from public.platform_settings
   where key = 'proof_image_price';
  v_proof_price := round(coalesce(v_proof_price, 0.5), 2);
  if v_proof_price < 0 then v_proof_price := 0; end if;

  v_proof_charge := round(v_proof_price * p_proof_images * v_total_qty, 2);
  v_total := round(v_actions_cost, 2) + v_proof_charge;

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
    proof_images, proof_price, proof_charge, total_cost, status
  ) values (
    v_campaign_id, v_me, p_platform, v_title, v_link, v_actions,
    p_proof_images, v_proof_price, v_proof_charge, v_total, 'active'
  );

  -- Ledger row first (idempotency vc-fund-{campaignId}), then deduct.
  v_txn_id := 'vc-fund-' || v_campaign_id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_me, 'boost_fund', -v_total, 'completed', v_campaign_id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  if not found then
    -- Cannot happen with a fresh campaign id; abort rather than double-charge.
    raise exception 'duplicate campaign funding';
  end if;

  update public.wallets
     set balance = balance - v_total, updated_at = now()
   where user_id = v_me;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'total_cost', v_total,
    'actions_cost', round(v_actions_cost, 2),
    'proof_charge', v_proof_charge,
    'proof_price', v_proof_price,
    'balance', v_balance - v_total
  );
end;
$$;
comment on function public.create_video_campaign(text, text, text, jsonb, int) is 'Create + fund a publisher video campaign. Server computes total = sum(reward x quantity) + proof_image_price x proof_images x total quantity, deducts upfront (boost_fund, vc-fund-{id}). Authenticated only.';
revoke all on function public.create_video_campaign(text, text, text, jsonb, int) from public;
grant execute on function public.create_video_campaign(text, text, text, jsonb, int) to authenticated;

-- ---------------------------------------------------------------------------
-- approve_video_submission — publisher (or admin) approves a pending
-- submission: worker is paid the snapshot reward (boost_claim,
-- vc-earn-{submissionId}, idempotent), the action completed count goes
-- up, and the campaign completes when every action is filled.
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
  v_actions jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_found boolean := false;
  v_all_done boolean := true;
  v_completed int;
  v_quantity int;
  v_txn_id text;
  v_inserted boolean;
  v_status text;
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
    return jsonb_build_object('ok', true, 'already_approved', true, 'reward', v_sub.reward);
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_sub.status);
  end if;

  -- Check the action still has an open slot, and build the updated actions.
  for v_elem in select * from jsonb_array_elements(v_camp.actions)
  loop
    v_completed := (v_elem ->> 'completed')::int;
    v_quantity := (v_elem ->> 'quantity')::int;
    if v_elem ->> 'type' = v_sub.action_type then
      v_found := true;
      if v_completed >= v_quantity then
        return jsonb_build_object('ok', false, 'reason', 'action_full');
      end if;
      v_completed := v_completed + 1;
      v_elem := jsonb_set(v_elem, '{completed}', to_jsonb(v_completed));
    end if;
    if v_completed < v_quantity then
      v_all_done := false;
    end if;
    v_actions := v_actions || v_elem;
  end loop;
  if not v_found then
    return jsonb_build_object('ok', false, 'reason', 'action_not_found');
  end if;

  -- Pay the worker (ledger first; UNIQUE idempotency key is the guard).
  v_txn_id := 'vc-earn-' || v_sub.id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_sub.worker_id, 'boost_claim', v_sub.reward, 'completed', v_sub.campaign_id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if v_inserted then
    insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
    values (v_sub.worker_id, v_sub.reward, v_sub.reward, 0)
    on conflict (user_id) do update
      set balance = public.wallets.balance + v_sub.reward,
          total_earned = public.wallets.total_earned + v_sub.reward,
          updated_at = now();
  end if;

  update public.video_campaign_submissions
     set status = 'approved', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where id = v_sub.id;

  v_status := case when v_all_done then 'completed' else v_camp.status end;
  update public.video_campaigns
     set actions = v_actions, status = v_status, updated_at = now()
   where id = v_camp.id;

  return jsonb_build_object(
    'ok', true, 'already_approved', false,
    'reward', v_sub.reward, 'campaign_status', v_status
  );
end;
$$;
comment on function public.approve_video_submission(uuid) is 'Approve a video campaign submission: pays the worker the snapshot reward (boost_claim, vc-earn-{submissionId}), increments the action completed count, completes the campaign when all actions are filled. Campaign publisher or admin only.';
revoke all on function public.approve_video_submission(uuid) from public;
grant execute on function public.approve_video_submission(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- reject_video_submission — publisher (or admin) rejects a pending
-- submission. No money moves (the publisher paid upfront; the slot frees
-- for another worker because completed counts approved submissions only).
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
comment on function public.reject_video_submission(uuid) is 'Reject a pending video campaign submission. No money moves; the slot frees for another worker. Campaign publisher or admin only.';
revoke all on function public.reject_video_submission(uuid) from public;
grant execute on function public.reject_video_submission(uuid) to authenticated;
