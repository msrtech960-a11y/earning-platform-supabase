-- 0054 — Worker earning refer commission (William 2026-12-15).
-- Admin Refer sets worker_earning_commission_percent (default 1).
-- When a referred worker earns from an approved task/video (reward
-- credited to their Earning balance), the referrer instantly gets
-- that % into Earning balance, paid by TazUp, never deducted from
-- the worker. Idempotent per earning via ref-earn-comm-{ref}.
-- Deposit/reader logic untouched.

insert into public.platform_settings (key, value)
values ('worker_earning_commission_percent', '1'::jsonb)
on conflict (key) do nothing;

drop policy if exists "platform_settings_worker_earning_percent_anon_read" on public.platform_settings;
create policy "platform_settings_worker_earning_percent_anon_read"
  on public.platform_settings for select
  to anon, authenticated
  using (key = 'worker_earning_commission_percent');

create or replace function public.pay_worker_earning_commission(p_worker_id uuid, p_ref text, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pct numeric := 0;
  v_ref uuid;
  v_comm numeric;
  v_comm_id text;
  v_inserted boolean;
begin
  if p_amount is null or p_amount <= 0 or p_ref is null or p_ref = '' or p_worker_id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_input');
  end if;
  select (value)::text::numeric into v_pct
    from public.platform_settings
   where key = 'worker_earning_commission_percent';
  v_pct := coalesce(v_pct, 0);
  if v_pct <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'commission_off');
  end if;
  if v_pct > 100 then v_pct := 100; end if;
  select referrer_id into v_ref
    from public.referrals
   where referred_user_id = p_worker_id and status in ('pending', 'active')
   order by created_at asc limit 1;
  if v_ref is null or v_ref = p_worker_id then
    return jsonb_build_object('ok', false, 'reason', 'no_referrer');
  end if;
  v_comm := round(p_amount * v_pct / 100, 3);
  if v_comm < 0.001 then
    return jsonb_build_object('ok', false, 'reason', 'too_small');
  end if;
  v_comm_id := 'ref-earn-comm-' || p_ref;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_comm_id, v_ref, 'referral_commission', v_comm, 'completed', p_ref, v_comm_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;
  if not v_inserted then
    return jsonb_build_object('ok', true, 'already_paid', true, 'amount', v_comm);
  end if;
  insert into public.wallets (user_id, balance, total_earned, total_withdrawn)
  values (v_ref, v_comm, v_comm, 0)
  on conflict (user_id) do update
    set balance = public.wallets.balance + v_comm,
        total_earned = public.wallets.total_earned + v_comm,
        updated_at = now();
  update public.referrals
     set reward_paid = reward_paid + v_comm, status = 'active'
   where referred_user_id = p_worker_id and referrer_id = v_ref;
  return jsonb_build_object('ok', true, 'already_paid', false, 'amount', v_comm, 'referrer_id', v_ref);
end;
$$;
revoke all on function public.pay_worker_earning_commission(uuid, text, numeric) from public;
-- Internal only: approve RPCs (security definer) call it.

-- Patch live approve RPCs from their current definitions so the
-- commission fires inside the same transaction as the worker credit.
do $$
declare
  v_def text;
  v_old text;
begin
  -- General task approve-pay (0042 + 0050 spend-fee patch).
  v_def := pg_get_functiondef('public.approve_task_submission(uuid)'::regprocedure);
  v_old := v_def;
  if position('pay_worker_earning_commission' in v_def) = 0 then
    v_def := replace(v_def,
      'return jsonb_build_object(''ok'', true, ''already_approved'', false, ''reward'', v_reward);',
      'perform public.pay_worker_earning_commission(v_sub.user_id, ''task-'' || v_sub.id::text, v_reward);'
      || chr(10) || '  return jsonb_build_object(''ok'', true, ''already_approved'', false, ''reward'', v_reward);');
  end if;
  if position('pay_worker_earning_commission' in v_def) = 0 then
    raise exception 'approve_task_submission commission patch failed';
  end if;
  if v_def <> v_old then execute v_def; end if;

  -- Video campaign approve (0010 v2).
  v_def := pg_get_functiondef('public.approve_video_submission(uuid)'::regprocedure);
  v_old := v_def;
  if position('pay_worker_earning_commission' in v_def) = 0 then
    -- Insert the commission call right before the final success return,
    -- anchored on the completed_count field of that return.
    v_def := replace(v_def,
      'return jsonb_build_object(' || chr(10) ||
      '    ''ok'', true, ''already_approved'', false,' || chr(10) ||
      '    ''reward'', v_reward,' || chr(10) ||
      '    ''completed_count'', v_completed,',
      'perform public.pay_worker_earning_commission(v_sub.worker_id, ''vc-'' || v_sub.id::text, v_reward);'
      || chr(10) || '  return jsonb_build_object(' || chr(10) ||
      '    ''ok'', true, ''already_approved'', false,' || chr(10) ||
      '    ''reward'', v_reward,' || chr(10) ||
      '    ''completed_count'', v_completed,');
  end if;
  if position('pay_worker_earning_commission' in v_def) = 0 then
    raise exception 'approve_video_submission commission patch failed';
  end if;
  if v_def <> v_old then execute v_def; end if;
end $$;

notify pgrst, 'reload schema';

select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'pay_worker_earning_commission') as pay_fn,
  (select count(*) from pg_policies where tablename = 'platform_settings'
     and policyname = 'platform_settings_worker_earning_percent_anon_read') as anon_policy,
  (select value from public.platform_settings
    where key = 'worker_earning_commission_percent') as percent_value,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('approve_task_submission', 'approve_video_submission')
      and pg_get_functiondef(p.oid) like '%pay_worker_earning_commission%') as patched_approve_fns;
