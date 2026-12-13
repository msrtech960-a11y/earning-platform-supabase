-- 0029: publisher real name in detail profile.
-- profiles.display_name is usually empty; the real signup name is profiles.name.
-- Return coalesce(display_name, name) as display_name, plus name itself.

create or replace function public.campaign_publisher(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pub record;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  select coalesce(nullif(trim(p.display_name), ''), p.name) as display_name,
         p.name, p.avatar_url, p.is_verified, p.created_at
    into v_pub
    from public.video_campaigns c
    join public.profiles p on p.id = c.publisher_id
   where c.id = p_campaign_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'publisher', jsonb_build_object(
    'display_name', v_pub.display_name,
    'name', v_pub.name,
    'avatar_url', v_pub.avatar_url,
    'is_verified', coalesce(v_pub.is_verified, false),
    'created_at', v_pub.created_at
  ));
end;
$$;
comment on function public.campaign_publisher(uuid) is 'Public publisher real name/avatar/verified for a video campaign detail page (0029).';
revoke all on function public.campaign_publisher(uuid) from public;
grant execute on function public.campaign_publisher(uuid) to authenticated;

create or replace function public.publisher_stats(p_publisher_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pub record;
  v_campaigns int;
  v_tasks int;
  v_links int;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  select coalesce(nullif(trim(display_name), ''), name) as display_name,
         name, avatar_url, is_verified, created_at into v_pub
    from public.profiles where id = p_publisher_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select count(*) into v_campaigns from public.video_campaigns where publisher_id = p_publisher_id;
  select count(*) into v_tasks from public.tasks where created_by = p_publisher_id;
  select
    (select count(*) from public.video_campaigns where publisher_id = p_publisher_id and link is not null and trim(link) <> '')
    + (select count(*) from public.tasks where created_by = p_publisher_id and url is not null and trim(url) <> '')
    into v_links;
  return jsonb_build_object('ok', true, 'publisher', jsonb_build_object(
    'display_name', v_pub.display_name,
    'name', v_pub.name,
    'avatar_url', v_pub.avatar_url,
    'is_verified', coalesce(v_pub.is_verified, false),
    'created_at', v_pub.created_at,
    'campaigns_published', v_campaigns,
    'tasks_published', v_tasks,
    'total_published', v_campaigns + v_tasks,
    'links_given', v_links
  ));
end;
$$;
comment on function public.publisher_stats(uuid) is 'Public publisher real name/profile + live published/link counts for worker detail pages (0029).';
revoke all on function public.publisher_stats(uuid) from public;
grant execute on function public.publisher_stats(uuid) to authenticated;
