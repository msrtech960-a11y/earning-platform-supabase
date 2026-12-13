-- 0020 — Levels system (William 2026-12-13).
-- Admin-managed levels: reaching a level's total-earning threshold pays a
-- one-time reward Tk into the Earning balance. Server-side only:
-- claim_level_rewards() checks the threshold from wallets.total_earned,
-- user_level_rewards PK makes each level pay exactly once, ledger row
-- idempotency_key level-reward-{user}-{level}. No earning = no reward.
-- Deposit verification / reader logic is NOT touched. Idempotent.

create table if not exists public.levels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  emoji text not null default '⭐',
  threshold numeric(12,2) not null default 0 check (threshold >= 0),
  reward numeric(12,2) not null default 0 check (reward >= 0),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_level_rewards (
  user_id uuid not null references public.profiles (id) on delete cascade,
  level_id uuid not null references public.levels (id) on delete cascade,
  reward numeric(12,2) not null default 0,
  claimed_at timestamptz not null default now(),
  primary key (user_id, level_id)
);

insert into public.levels (name, emoji, threshold, reward, sort_order)
select v.name, v.emoji, v.threshold, 0, v.sort_order
from (values
  ('Starter','🌱',0,0),('Bronze','🥉',100,1),('Silver','🥈',500,2),
  ('Gold','🥇',2000,3),('Diamond','💎',10000,4),('Legend','👑',50000,5)
) as v(name, emoji, threshold, sort_order)
where not exists (select 1 from public.levels);

alter table public.levels enable row level security;
alter table public.user_level_rewards enable row level security;

drop policy if exists "levels_public_read" on public.levels;
create policy "levels_public_read" on public.levels
  for select using (true);

drop policy if exists "levels_admin_write" on public.levels;
create policy "levels_admin_write" on public.levels
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "user_level_rewards_own_read" on public.user_level_rewards;
create policy "user_level_rewards_own_read" on public.user_level_rewards
  for select using (user_id = auth.uid() or public.is_admin());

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
  v_total numeric := 0;
  v_claimed jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'unauthorized');
  end if;
  insert into public.wallets (user_id) values (v_uid)
  on conflict (user_id) do nothing;
  select total_earned into v_earned from public.wallets
   where user_id = v_uid for update;

  for v_level in
    select * from public.levels
     where is_active and reward > 0 and threshold <= v_earned
     order by threshold asc, sort_order asc
  loop
    insert into public.user_level_rewards (user_id, level_id, reward)
    values (v_uid, v_level.id, v_level.reward)
    on conflict (user_id, level_id) do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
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
      v_total := v_total + v_level.reward;
      v_claimed := v_claimed || jsonb_build_object(
        'level', v_level.name, 'emoji', v_level.emoji, 'reward', v_level.reward);
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'total_reward', v_total, 'claimed', v_claimed);
end;
$$;

revoke all on function public.claim_level_rewards() from public;
grant execute on function public.claim_level_rewards() to authenticated;

comment on function public.claim_level_rewards() is
  'Levels: pays one-time reward per reached earning threshold into Earning balance. Idempotent.';
