-- 0044 — Device target (William 2026-12-15): publisher optionally
-- picks Mobile only / Computer only / Mobile + Computer (default)
-- in video campaign AND general task create + edit. Workers see a
-- symbol badge on the card + detail. Old rows: null = both.
-- Money model unchanged; RPC bodies are the 0039 / 0042 versions
-- with only the device_target param added.
-- Marker: device target mobile computer both

alter table public.tasks
  add column if not exists device_target text;
alter table public.video_campaigns
  add column if not exists device_target text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_device_target_check') then
    alter table public.tasks
      add constraint tasks_device_target_check
      check (device_target is null or device_target in ('mobile', 'computer', 'both'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'video_campaigns_device_target_check') then
    alter table public.video_campaigns
      add constraint video_campaigns_device_target_check
      check (device_target is null or device_target in ('mobile', 'computer', 'both'));
  end if;
end $$;

drop function if exists public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text, text, text);
drop function if exists public.update_video_campaign(uuid, text, text, text, text[], boolean, text, text);
drop function if exists public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text, text[], int, int, boolean, text);

create or replace function public.create_video_campaign(
  p_platform text,
  p_title text,
  p_link text,
  p_actions text[],
  p_reward numeric,
  p_quantity int,
  p_proof_images int,
  p_vpn_required boolean default false,
  p_vpn_note text default '',
  p_description text default '',
  p_image_url text default '',
  p_device_target text default 'both'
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
  v_vpn_note text;
  v_description text;
  v_image_url text;
  v_device_target text;
  v_allowed text[];
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if p_platform is null or p_platform not in (
    'YouTube', 'Facebook', 'TikTok', 'Instagram', 'X (Twitter)', 'Telegram',
    'WhatsApp', 'Snapchat', 'LinkedIn', 'Pinterest', 'Reddit', 'Threads',
    'Discord', 'Twitch', 'Bluesky', 'Other'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_platform');
  end if;
  v_title := trim(coalesce(p_title, ''));
  if v_title = '' or length(v_title) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;
  v_link := nullif(trim(coalesce(p_link, '')), '');
  if v_link is not null and (v_link !~ '^https?://' or length(v_link) > 2000) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  v_description := left(trim(coalesce(p_description, '')), 2000);
  v_image_url := nullif(trim(coalesce(p_image_url, '')), '');
  if v_image_url is not null and v_image_url not like '%/storage/v1/object/public/campaign-images/%' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_image');
  end if;
  if v_link is null and v_description = '' then
    return jsonb_build_object('ok', false, 'reason', 'description_required_without_link');
  end if;
  -- Platform-specific actions (0025): YouTube has Subscribe (no Share),
  -- Facebook/TikTok/Instagram/LinkedIn have Follow, X has Repost,
  -- Telegram/WhatsApp have Join, Pinterest has Save, Website has Click.
  v_allowed := case p_platform
    when 'YouTube' then array['view','like','comment','subscribe']
    when 'Facebook' then array['view','like','comment','share','follow']
    when 'TikTok' then array['view','like','comment','share','follow']
    when 'Instagram' then array['view','like','comment','share','follow']
    when 'X (Twitter)' then array['view','like','comment','repost','follow']
    when 'Telegram' then array['view','join','share']
    when 'WhatsApp' then array['join','share']
    when 'Snapchat' then array['view','follow','share']
    when 'LinkedIn' then array['view','like','comment','share','follow']
    when 'Pinterest' then array['view','save','share','follow']
    when 'Reddit' then array['view','like','comment','share','join']
    when 'Threads' then array['view','like','comment','repost','follow']
    when 'Discord' then array['view','join','share']
    when 'Twitch' then array['view','comment','share','follow']
    when 'Bluesky' then array['view','like','comment','repost','follow']
    when 'Website' then array['view','click','share']
    else array['view','like','comment','share','follow']
  end;
  if p_actions is null or coalesce(array_length(p_actions, 1), 0) < 1
     or array_length(p_actions, 1) > 5 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_actions');
  end if;
  foreach v_action in array p_actions
  loop
    if v_action is null or not (v_action = any (v_allowed)) then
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
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 5 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;

  v_device_target := lower(trim(coalesce(p_device_target, 'both')));
  if v_device_target not in ('mobile', 'computer', 'both') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_device_target');
  end if;

  v_vpn_note := left(trim(coalesce(p_vpn_note, '')), 200);
  if not coalesce(p_vpn_required, false) then v_vpn_note := ''; end if;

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
  select publisher_balance into v_balance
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
    proof_images, proof_price, proof_charge, total_cost, status,
    vpn_required, vpn_note, description, image_url, device_target
  ) values (
    v_campaign_id, v_me, p_platform, v_title, v_link, to_jsonb(v_actions),
    v_actions, v_reward, p_quantity, 0,
    p_proof_images, v_proof_price, v_proof_charge, v_total, 'active',
    coalesce(p_vpn_required, false), v_vpn_note, v_description, v_image_url, v_device_target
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
     set publisher_balance = publisher_balance - v_total, updated_at = now()
   where user_id = v_me;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'total_cost', v_total,
    'balance', v_balance - v_total
  );
end;
$$;

create or replace function public.update_video_campaign(
  p_campaign_id uuid,
  p_title text,
  p_link text,
  p_description text,
  p_actions text[],
  p_vpn_required boolean default false,
  p_vpn_note text default '',
  p_image_url text default null,
  p_device_target text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_camp record;
  v_link text;
  v_allowed text[];
  v_action text;
  v_actions text[] := '{}';
  v_image_url text;
  v_device_target text;
begin
  if v_me is null then return jsonb_build_object('ok', false, 'reason', 'not_signed_in'); end if;
  select * into v_camp from public.video_campaigns where id = p_campaign_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_camp.publisher_id <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_owner');
  end if;
  if trim(coalesce(p_title, '')) = '' or length(trim(p_title)) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;
  v_link := nullif(trim(coalesce(p_link, '')), '');
  if v_link is not null and (v_link !~ '^https?://' or length(v_link) > 2000) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  if v_link is null and trim(coalesce(p_description, '')) = '' then
    return jsonb_build_object('ok', false, 'reason', 'description_required_without_link');
  end if;
  v_allowed := case v_camp.platform
    when 'YouTube' then array['view','like','comment','subscribe']
    when 'Facebook' then array['view','like','comment','share','follow']
    when 'TikTok' then array['view','like','comment','share','follow']
    when 'Instagram' then array['view','like','comment','share','follow']
    when 'X (Twitter)' then array['view','like','comment','repost','follow']
    when 'Telegram' then array['view','join','share']
    when 'WhatsApp' then array['join','share']
    when 'Snapchat' then array['view','follow','share']
    when 'LinkedIn' then array['view','like','comment','share','follow']
    when 'Pinterest' then array['view','save','share','follow']
    when 'Reddit' then array['view','like','comment','share','join']
    when 'Threads' then array['view','like','comment','repost','follow']
    when 'Discord' then array['view','join','share']
    when 'Twitch' then array['view','comment','share','follow']
    when 'Bluesky' then array['view','like','comment','repost','follow']
    when 'Website' then array['view','click','share']
    else array['view','like','comment','share','follow']
  end;
  if p_actions is null or coalesce(array_length(p_actions, 1), 0) < 1 or array_length(p_actions, 1) > 5 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_actions');
  end if;
  foreach v_action in array p_actions loop
    if v_action is null or not (v_action = any (v_allowed)) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_action_type');
    end if;
    if v_action = any (v_actions) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_action');
    end if;
    v_actions := v_actions || v_action;
  end loop;
  -- p_image_url: null = keep current, '' = remove, url = replace.
  v_image_url := case
    when p_image_url is null then v_camp.image_url
    else nullif(trim(p_image_url), '')
  end;
  if v_image_url is not null and v_image_url not like '%/storage/v1/object/public/campaign-images/%' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_image');
  end if;
  v_device_target := case
    when p_device_target is null then v_camp.device_target
    else lower(trim(p_device_target))
  end;
  if v_device_target is not null and v_device_target not in ('mobile', 'computer', 'both') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_device_target');
  end if;
  update public.video_campaigns set
    device_target = v_device_target,
    title = trim(p_title),
    link = v_link,
    description = left(trim(coalesce(p_description, '')), 2000),
    image_url = v_image_url,
    required_actions = v_actions,
    actions = to_jsonb(v_actions),
    vpn_required = coalesce(p_vpn_required, false),
    vpn_note = case when coalesce(p_vpn_required, false) then left(trim(coalesce(p_vpn_note, '')), 200) else '' end,
    status = case when coalesce(quantity, 0) > coalesce(completed_count, 0) then 'active' else status end,
    updated_at = now()
  where id = p_campaign_id;
  return jsonb_build_object('ok', true, 'campaign_id', p_campaign_id);
end;
$$;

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
  p_vpn_note text default null,
  p_device_target text default null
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
  v_device_target text;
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
  v_device_target := case
    when p_device_target is null then v_task.device_target
    else lower(trim(p_device_target))
  end;
  if v_device_target is not null and v_device_target not in ('mobile', 'computer', 'both') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_device_target');
  end if;
  update public.tasks set
    device_target = v_device_target,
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

revoke all on function public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text, text, text, text) from public;
grant execute on function public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text, text, text, text) to authenticated;
revoke all on function public.update_video_campaign(uuid, text, text, text, text[], boolean, text, text, text) from public;
grant execute on function public.update_video_campaign(uuid, text, text, text, text[], boolean, text, text, text) to authenticated;
revoke all on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text, text[], int, int, boolean, text, text) from public;
grant execute on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean, text, text[], int, int, boolean, text, text) to authenticated;

-- Verify: both columns exist.
select table_name, column_name, data_type
  from information_schema.columns
 where table_schema = 'public'
   and column_name = 'device_target'
   and table_name in ('tasks', 'video_campaigns')
 order by table_name;
