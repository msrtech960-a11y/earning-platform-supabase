-- 0027: publisher edits own campaign/task and republishes.
-- Campaign money fields (reward/quantity/proof) are NOT editable here —
-- only title/link/description/actions/VPN; status back to active when
-- slots remain. Task edit validates owner + fields, publishes active.
-- Marker: edit republish own campaign task

create or replace function public.update_video_campaign(
  p_campaign_id uuid,
  p_title text,
  p_link text,
  p_description text,
  p_actions text[],
  p_vpn_required boolean default false,
  p_vpn_note text default ''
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
  update public.video_campaigns set
    title = trim(p_title),
    link = v_link,
    description = left(trim(coalesce(p_description, '')), 2000),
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
revoke all on function public.update_video_campaign(uuid, text, text, text, text[], boolean, text) from public;
grant execute on function public.update_video_campaign(uuid, text, text, text, text[], boolean, text) to authenticated;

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
  p_publish boolean default true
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
  v_url := nullif(trim(coalesce(p_url, '')), '');
  if v_url is not null and v_url !~ '^https?://' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  update public.tasks set
    title = trim(p_title),
    description = left(trim(coalesce(p_description, '')), 2000),
    type = nullif(trim(coalesce(p_type, '')), ''),
    platform = coalesce(nullif(trim(coalesce(p_platform, '')), ''), platform),
    url = v_url,
    reward = round(p_reward, 2),
    country = nullif(trim(coalesce(p_country, '')), ''),
    proxy = coalesce(p_proxy, false),
    status = case when coalesce(p_publish, true) then 'active'::public.task_status else status end,
    updated_at = now()
  where id = p_task_id;
  return jsonb_build_object('ok', true, 'task_id', p_task_id);
end;
$$;
revoke all on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean) from public;
grant execute on function public.update_own_task(uuid, text, text, text, text, text, numeric, text, boolean, boolean) to authenticated;
