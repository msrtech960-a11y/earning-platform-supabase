-- 0050 — Publisher spend fee percent (William 2026-12-15).
-- Admin Settings sets publisher_spend_fee_percent (default 0, e.g. 7).
-- Every publisher spend charges amount + percent, calculated
-- server-side; publisher UI shows only the final total, never a fee
-- line. Worker reward is unchanged. Deposit/reader logic untouched.

insert into public.platform_settings (key, value)
values ('publisher_spend_fee_percent', '0'::jsonb)
on conflict (key) do nothing;

create or replace function public.publisher_spend_total(p_amount numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pct numeric;
begin
  select (value)::text::numeric into v_pct
    from public.platform_settings
   where key = 'publisher_spend_fee_percent';
  v_pct := least(greatest(coalesce(v_pct, 0), 0), 100);
  return round(coalesce(p_amount, 0) * (1 + v_pct / 100), 3);
end;
$$;
revoke all on function public.publisher_spend_total(numeric) from public;
-- Internal only: spend RPCs (security definer) call it.

-- Patch live spend RPCs from their current definitions.
do $$
declare
  v_def text;
  v_old text;
begin
  -- Video campaign create (0044): total incl. percent; reward 3-dec.
  v_def := pg_get_functiondef(
    'public.create_video_campaign(text,text,text,text[],numeric,int,int,boolean,text,text,text,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def, 'round(coalesce(p_reward, 0), 2)', 'round(coalesce(p_reward, 0), 3)');
  v_def := replace(v_def,
    'v_total := round(v_reward * p_quantity, 2) + v_proof_charge;',
    'v_total := public.publisher_spend_total(round(v_reward * p_quantity, 3) + v_proof_charge);');
  if v_def = v_old or position('publisher_spend_total' in v_def) = 0 then
    raise exception 'create_video_campaign patch failed';
  end if;
  execute v_def;

  -- Video campaign total preview (0023 + 0043 rounding).
  v_def := pg_get_functiondef(
    'public.preview_video_campaign_total(numeric,int,int)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'v_total := round((v_reward + v_proof_price * p_proof_images) * p_quantity, 3);',
    'v_total := public.publisher_spend_total(round((v_reward + v_proof_price * p_proof_images) * p_quantity, 3));');
  if v_def = v_old then
    v_def := replace(v_def,
      'v_total := round((v_reward + v_proof_price * p_proof_images) * p_quantity, 2);',
      'v_total := public.publisher_spend_total(round((v_reward + v_proof_price * p_proof_images) * p_quantity, 3));');
  end if;
  if position('publisher_spend_total' in v_def) = 0 then
    raise exception 'preview_video_campaign_total patch failed';
  end if;
  execute v_def;

  -- General task approve-pay (0042): publisher charged reward+percent,
  -- worker still receives exactly v_reward.
  v_def := pg_get_functiondef(
    'public.approve_task_submission(uuid)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def,
    'if coalesce(v_pub_balance, 0) < v_reward then',
    'if coalesce(v_pub_balance, 0) < public.publisher_spend_total(v_reward) then');
  v_def := replace(v_def,
    'values (v_txn_id, v_task.created_by, ''boost_fund'', -v_reward,',
    'values (v_txn_id, v_task.created_by, ''boost_fund'', -public.publisher_spend_total(v_reward),');
  v_def := replace(v_def,
    'set publisher_balance = publisher_balance - v_reward, updated_at = now()',
    'set publisher_balance = publisher_balance - public.publisher_spend_total(v_reward), updated_at = now()');
  if v_def = v_old or position('publisher_spend_total' in v_def) = 0 then
    raise exception 'approve_task_submission patch failed';
  end if;
  execute v_def;

  -- Advertisement purchase (0046): charged price+percent; stored
  -- request price = charged total, so reject refunds the full charge.
  v_def := pg_get_functiondef(
    'public.submit_ad_request(uuid,text,text,text,text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def, 'v_pkg.price', 'public.publisher_spend_total(v_pkg.price)');
  if v_def = v_old then
    raise exception 'submit_ad_request patch failed';
  end if;
  execute v_def;
end $$;

notify pgrst, 'reload schema';

select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'publisher_spend_total') as spend_total_fn,
  (select value from public.platform_settings
    where key = 'publisher_spend_fee_percent') as fee_percent;
