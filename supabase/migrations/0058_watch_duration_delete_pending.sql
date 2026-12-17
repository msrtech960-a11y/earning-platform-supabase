-- 0058 — Watch duration + delete with pending (William 2026-12-17).
-- (1) Optional watch duration on video campaigns: publisher picks
-- 1/2/3/5/10 minutes or Full video (0); null = not set. Workers see
-- a badge on card + detail. Set via set_watch_minutes RPC after
-- create/edit (create/update signatures unchanged).
-- (2) Publisher/admin delete campaign/task even with PENDING
-- submissions: pending are rejected (no pay), remaining video
-- budget refunds to publisher Deposit balance (idempotent as 0041).
-- Also re-applies the 0057 watch_ads patch idempotently, so running
-- 0058 alone (if 0057 was missed) still activates Watch Ads.
-- Marker: watch_minutes delete pending rejected

alter table public.video_campaigns
  add column if not exists watch_minutes int;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'video_campaigns_watch_minutes_check') then
    alter table public.video_campaigns
      add constraint video_campaigns_watch_minutes_check
      check (watch_minutes is null or watch_minutes in (0, 1, 2, 3, 5, 10));
  end if;
end $$;

create or replace function public.set_watch_minutes(p_campaign_id uuid, p_minutes int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_me uuid := auth.uid();
  v_camp public.video_campaigns%rowtype;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if p_minutes is not null and p_minutes not in (0, 1, 2, 3, 5, 10) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_minutes');
  end if;
  select * into v_camp from public.video_campaigns where id = p_campaign_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_camp.publisher_id <> v_me and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'not_owner');
  end if;
  if v_camp.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'reason', 'campaign_deleted');
  end if;
  update public.video_campaigns
     set watch_minutes = p_minutes, updated_at = now()
   where id = p_campaign_id;
  return jsonb_build_object('ok', true, 'watch_minutes', p_minutes);
end;
$fn$;
revoke all on function public.set_watch_minutes(uuid, int) from public;
grant execute on function public.set_watch_minutes(uuid, int) to authenticated;

-- 0057 watch_ads patch, idempotent (skip if already applied).
do $$
declare
  v_def text;
  v_fn text;
  v_pairs text[][] := array[
    array['when ''YouTube'' then array[''view'',''like'',''comment'',''subscribe'']',
          'when ''YouTube'' then array[''view'',''like'',''comment'',''subscribe'',''watch_ads'']'],
    array['when ''Facebook'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''Facebook'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''TikTok'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''TikTok'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''Instagram'' then array[''view'',''like'',''comment'',''share'',''follow'']',
          'when ''Instagram'' then array[''view'',''like'',''comment'',''share'',''follow'',''watch_ads'']'],
    array['when ''X (Twitter)'' then array[''view'',''like'',''comment'',''repost'',''follow'']',
          'when ''X (Twitter)'' then array[''view'',''like'',''comment'',''repost'',''follow'',''watch_ads'']'],
    array['when ''Twitch'' then array[''view'',''comment'',''share'',''follow'']',
          'when ''Twitch'' then array[''view'',''comment'',''share'',''follow'',''watch_ads'']']
  ];
  i int;
begin
  foreach v_fn in array array[
    'public.create_video_campaign(text,text,text,text[],numeric,int,int,boolean,text,text,text,text)',
    'public.update_video_campaign(uuid,text,text,text,text[],boolean,text,text,text)'
  ]
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if position('watch_ads' in v_def) = 0 then
      for i in 1 .. array_length(v_pairs, 1) loop
        v_def := replace(v_def, v_pairs[i][1], v_pairs[i][2]);
      end loop;
      v_def := replace(v_def, 'array_length(p_actions, 1) > 5',
                              'array_length(p_actions, 1) > 6');
      if (length(v_def) - length(replace(v_def, 'watch_ads', ''))) / length('watch_ads') < 6 then
        raise exception 'watch_ads patch failed for %', v_fn;
      end if;
      execute v_def;
    end if;
  end loop;
end $$;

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

  -- William 2026-12-17: delete works even with pending submissions;
  -- they are rejected (no pay) and remaining budget refunds.
  update public.video_campaign_submissions
     set status = 'rejected', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where campaign_id = p_campaign_id and status = 'pending';
  get diagnostics v_pending = row_count;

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
    'title', v_camp.title,
    'rejected_pending', v_pending
  );
end;
$$;
comment on function public.delete_video_campaign(uuid) is 'Publisher/admin deletes own video campaign: pending submissions auto-rejected, refunds remaining budget (total_cost - completed x unit) to publisher Deposit balance (boost_refund, vc-refund-{id}), status cancelled. Idempotent.';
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

  update public.task_submissions
     set status = 'rejected', reviewed_by = v_me, reviewed_at = now(), updated_at = now()
   where task_id = p_task_id and status = 'pending';
  get diagnostics v_pending = row_count;

  -- No upfront funding for general tasks, so no refund moves.
  update public.tasks
     set status = 'deleted', updated_at = now()
   where id = p_task_id;

  return jsonb_build_object('ok', true, 'already_deleted', false, 'title', v_task.title, 'rejected_pending', v_pending);
end;
$$;
comment on function public.delete_task(uuid) is 'Publisher/admin deletes own general task: pending submissions auto-rejected, status deleted. No money moves (general tasks pay on approve). Idempotent.';
revoke all on function public.delete_task(uuid) from public;
grant execute on function public.delete_task(uuid) to authenticated;


notify pgrst, 'reload schema';

select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'video_campaigns'
      and column_name = 'watch_minutes') as watch_minutes_col,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'set_watch_minutes') as set_watch_fn,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('delete_video_campaign', 'delete_task')
      and pg_get_functiondef(p.oid) like '%rejected_pending%') as delete_pending_fns,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'create_video_campaign'
      and pg_get_functiondef(p.oid) like '%watch_ads%') as create_watch_ads;
