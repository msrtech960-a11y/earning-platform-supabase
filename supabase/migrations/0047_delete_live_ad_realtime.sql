-- 0047 (William 2026-12-15): admin can delete a LIVE approved ad
-- (illegal/gambling site) — banner removed immediately, NO refund.
-- + full live sync: add all content tables to realtime publication.
alter table public.ad_requests drop constraint if exists ad_requests_status_check;
alter table public.ad_requests add constraint ad_requests_status_check
  check (status in ('pending','approved','rejected','expired','deleted'));

create or replace function public.delete_live_ad(p_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_req public.ad_requests;
begin
  if not public.is_admin() then return jsonb_build_object('ok',false,'reason','admin_only'); end if;
  select * into v_req from public.ad_requests where id=p_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  delete from public.home_banners where ad_request_id=p_id or (v_req.banner_id is not null and id=v_req.banner_id);
  update public.ad_requests set status='deleted', reviewed_at=now() where id=p_id;
  return jsonb_build_object('ok',true,'status','deleted','refunded',0);
end $$;
revoke all on function public.delete_live_ad(uuid) from public;
grant execute on function public.delete_live_ad(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','wallets','task_submissions','video_campaign_submissions',
    'tasks','video_campaigns','home_banners','platform_settings','ad_packages','ad_requests',
    'levels','payment_methods','withdrawal_methods','deposits','withdrawals',
    'wallet_transactions','notifications','boosts','support_tickets']
  loop
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t)
       and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
    if exists (select 1 from information_schema.tables where table_schema='public' and table_name=t) then
      execute format('alter table public.%I replica identity full', t);
    end if;
  end loop;
end $$;
notify pgrst,'reload schema';
select (select count(*) from pg_proc where proname='delete_live_ad') as delete_live_ad_fn,
       (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public') as realtime_tables;
