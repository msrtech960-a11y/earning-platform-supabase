-- 0022 — Sequential levels (William 2026-12-13).
-- Levels complete strictly in order: claim_level_rewards() now pays ONLY
-- the lowest unclaimed active level, and only when its earning threshold
-- is reached. First level first (Starter), then the next — no skipping,
-- even if total_earned already passes several thresholds (each call
-- completes one level; the app calls again after the celebration).
-- Zero-reward levels are still recorded as claimed so order progresses.
-- Deposit verification / reader / money paths are NOT touched. Idempotent.

create or replace function public.claim_level_rewards()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_earned numeric;
  v_level record;
  v_inserted int;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthorized');
  end if;
  insert into public.wallets (user_id) values (v_uid)
  on conflict (user_id) do nothing;
  select total_earned into v_earned from public.wallets
   where user_id = v_uid for update;

  -- The one and only target: first unclaimed level in order.
  select l.* into v_level
    from public.levels l
   where l.is_active
     and not exists (
       select 1 from public.user_level_rewards r
        where r.user_id = v_uid and r.level_id = l.id)
   order by l.threshold asc, l.sort_order asc
   limit 1;

  if not found or v_earned < v_level.threshold then
    return jsonb_build_object('ok', true, 'total_reward', 0, 'claimed', '[]'::jsonb);
  end if;

  insert into public.user_level_rewards (user_id, level_id, reward)
  values (v_uid, v_level.id, v_level.reward)
  on conflict (user_id, level_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('ok', true, 'total_reward', 0, 'claimed', '[]'::jsonb);
  end if;

  if v_level.reward > 0 then
    update public.wallets
       set balance = balance + v_level.reward
     where user_id = v_uid;
    insert into public.wallet_transactions
      (id, user_id, type, amount, status, reference_id, idempotency_key)
    values
      ('level-reward-' || v_uid::text || '-' || v_level.id::text,
       v_uid, 'adjustment', v_level.reward, 'completed',
       'level:' || v_level.id::text,
       'level-reward-' || v_uid::text || '-' || v_level.id::text)
    on conflict (idempotency_key) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'total_reward', v_level.reward,
    'claimed', jsonb_build_array(jsonb_build_object(
      'level', v_level.name, 'emoji', v_level.emoji, 'reward', v_level.reward)));
end;
$$;

revoke all on function public.claim_level_rewards() from public;
grant execute on function public.claim_level_rewards() to authenticated;

comment on function public.claim_level_rewards() is
  'Sequential levels: completes only the first unclaimed level when its earning threshold is reached; reward to Earning balance. Idempotent.';
