-- 0052 — Admin deactivate/activate running video campaigns + tasks
-- (William 2026-12-15). Campaigns gain a 'paused' status (workers only
-- see 'active', so paused = deactivated, budget stays locked until
-- Activate or Delete-with-refund via delete_video_campaign 0041).
-- Admin-only RPCs; deleted/cancelled/completed items cannot toggle.

do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid = 'public.video_campaigns'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.video_campaigns drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.video_campaigns
  add constraint video_campaigns_status_check
  check (status in ('active', 'paused', 'completed', 'cancelled'));

create or replace function public.admin_set_campaign_active(p_campaign_id uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_admin');
  end if;
  select status into v_status from public.video_campaigns where id = p_campaign_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status in ('cancelled', 'completed') then
    return jsonb_build_object('ok', false, 'reason', 'finished', 'status', v_status);
  end if;
  update public.video_campaigns
     set status = case when p_active then 'active' else 'paused' end, updated_at = now()
   where id = p_campaign_id;
  return jsonb_build_object('ok', true, 'status', case when p_active then 'active' else 'paused' end);
end $$;
revoke all on function public.admin_set_campaign_active(uuid, boolean) from public;
grant execute on function public.admin_set_campaign_active(uuid, boolean) to authenticated;

create or replace function public.admin_set_task_active(p_task_id uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_admin');
  end if;
  select status into v_status from public.tasks where id = p_task_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_status in ('deleted', 'completed') then
    return jsonb_build_object('ok', false, 'reason', 'finished', 'status', v_status);
  end if;
  update public.tasks
     set status = case when p_active then 'active' else 'paused' end, updated_at = now()
   where id = p_task_id;
  return jsonb_build_object('ok', true, 'status', case when p_active then 'active' else 'paused' end);
end $$;
revoke all on function public.admin_set_task_active(uuid, boolean) from public;
grant execute on function public.admin_set_task_active(uuid, boolean) to authenticated;

select
  (select count(*) from pg_proc where proname = 'admin_set_campaign_active') as campaign_toggle_fn,
  (select count(*) from pg_proc where proname = 'admin_set_task_active') as task_toggle_fn;
