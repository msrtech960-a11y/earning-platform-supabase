-- 0043 — 3-decimal Taka rewards (William 2026-12-15).
-- Publishers can set rewards like 0.555 Tk on general tasks and video
-- campaigns, and workers see 3 decimals everywhere (Account / Tasks /
-- Videos / Wallet / Home). Money columns that carry a reward, a
-- campaign total, a wallet balance or a ledger amount move from
-- numeric(12,2) to numeric(14,3) so 0.555 is stored and paid exactly
-- (never rounded to 0.56). Deposit / withdrawal / reader amounts are
-- untouched (real bKash/Nagad amounts stay 2-decimal).
-- Functions that rounded the reward to 2 decimals now round to 3,
-- patched from their live definition so no other logic changes.

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('tasks', 'reward'),
      ('video_campaigns', 'reward_per_task'),
      ('video_campaigns', 'proof_price'),
      ('video_campaigns', 'proof_charge'),
      ('video_campaigns', 'total_cost'),
      ('video_campaign_submissions', 'reward'),
      ('wallets', 'balance'),
      ('wallets', 'publisher_balance'),
      ('wallets', 'total_earned'),
      ('wallets', 'total_withdrawn'),
      ('wallet_transactions', 'amount'),
      ('boosts', 'reward_per_view'),
      ('boosts', 'total_cost'),
      ('boosts', 'spent'),
      ('boost_claims', 'reward'),
      ('videos', 'reward')
    ) as t(tbl, col)
  loop
    if exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = r.tbl
         and column_name = r.col
    ) then
      execute format(
        'alter table public.%I alter column %I type numeric(14,3)',
        r.tbl, r.col
      );
    end if;
  end loop;
end $$;

-- Patch live function definitions: reward/total rounding 2 -> 3.
do $$
declare
  v_def text;
begin
  -- create_video_campaign (latest: 0039)
  v_def := pg_get_functiondef(
    'public.create_video_campaign(text,text,text,text[],numeric,int,int,boolean,text,text,text)'::regprocedure);
  v_def := replace(v_def, 'round(coalesce(p_reward, 0), 2)', 'round(coalesce(p_reward, 0), 3)');
  v_def := replace(v_def, 'round(v_reward * p_quantity, 2)', 'round(v_reward * p_quantity, 3)');
  execute v_def;

  -- preview_video_campaign_total (latest: 0023)
  v_def := pg_get_functiondef(
    'public.preview_video_campaign_total(numeric,int,int)'::regprocedure);
  v_def := replace(v_def, 'round(coalesce(p_reward, 0), 2)', 'round(coalesce(p_reward, 0), 3)');
  v_def := replace(v_def,
    'round((v_reward + v_proof_price * p_proof_images) * p_quantity, 2)',
    'round((v_reward + v_proof_price * p_proof_images) * p_quantity, 3)');
  execute v_def;

  -- update_own_task (latest: 0042)
  v_def := pg_get_functiondef(
    'public.update_own_task(uuid,text,text,text,text,text,numeric,text,boolean,boolean,text,text[],int,int,boolean,text)'::regprocedure);
  v_def := replace(v_def, 'reward = round(p_reward, 2)', 'reward = round(p_reward, 3)');
  execute v_def;

  -- delete_video_campaign refund (latest: 0041)
  v_def := pg_get_functiondef(
    'public.delete_video_campaign(uuid)'::regprocedure);
  v_def := replace(v_def,
    'round(coalesce(v_camp.completed_count, 0) * v_unit, 2), 2)',
    'round(coalesce(v_camp.completed_count, 0) * v_unit, 3), 3)');
  execute v_def;
end $$;

comment on column public.tasks.reward is 'Reward per task in Tk, 3 decimals allowed (e.g. 0.555).';
comment on column public.video_campaigns.reward_per_task is 'Reward per worker in Tk, 3 decimals allowed (e.g. 0.555).';

-- Verify: these must all show numeric_scale = 3.
select table_name, column_name, numeric_precision, numeric_scale
  from information_schema.columns
 where table_schema = 'public'
   and (table_name, column_name) in (
     ('tasks', 'reward'),
     ('video_campaigns', 'reward_per_task'),
     ('video_campaigns', 'total_cost'),
     ('video_campaign_submissions', 'reward'),
     ('wallets', 'balance'),
     ('wallets', 'publisher_balance'),
     ('wallet_transactions', 'amount')
   )
 order by table_name, column_name;
