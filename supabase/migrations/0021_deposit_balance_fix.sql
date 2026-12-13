-- ===========================================================================
-- 0021 — Deposit balance fix + Starter trophy icon.
-- Live credit_deposit was still the pre-0013 version: verified deposits
-- credited wallets.balance (Earning) and inflated total_earned, so
-- publisher_balance (Deposit balance) stayed 0 for everyone.
-- This re-applies the 0013 functions (deposit -> publisher_balance,
-- campaign funding deducts publisher_balance), stops deposits counting
-- as earnings, and moves existing misplaced deposit money to the
-- Deposit balance for wallets with no earning transactions yet
-- (total money per user unchanged).
-- ===========================================================================

alter table public.wallets
  add column if not exists publisher_balance numeric(12,2) not null default 0
  check (publisher_balance >= 0);

update public.levels set emoji = 'icon:trophy' where name = 'Starter';

create or replace function public.credit_deposit(p_deposit_id text, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dep public.deposits%rowtype;
  v_txn_id text;
  v_inserted boolean;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  end if;

  select * into v_dep from public.deposits where id = p_deposit_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_found');
  end if;
  if v_dep.status = 'approved' and v_dep.verified then
    -- Already credited (retry): make sure the referrer was paid too.
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, v_dep.amount);
    exception when others then
      null;
    end;
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', v_dep.amount);
  end if;
  if v_dep.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'deposit_not_pending', 'status', v_dep.status);
  end if;

  v_txn_id := 'dep-' || v_dep.trx_id;

  -- Ledger row. The UNIQUE idempotency_key is the duplicate-payment guard.
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_dep.user_id, 'deposit', p_amount, 'completed', v_dep.trx_id, v_txn_id)
  on conflict (idempotency_key) do nothing;
  v_inserted := found;

  if not v_inserted then
    -- A ledger row already exists: a previous credit committed the money.
    -- Converge the deposit + reader payment to the credited state without
    -- moving money again.
    update public.deposits
       set status = 'approved', verified = true,
           verified_at = coalesce(verified_at, now()),
           verified_method = coalesce(verified_method, 'auto'),
           amount = p_amount, updated_at = now()
     where id = p_deposit_id;
    update public.reader_payments
       set used = true, status = 'verified', updated_at = now()
     where trx_id = v_dep.trx_id;
    begin
      perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, p_amount);
    exception when others then
      null;
    end;
    return jsonb_build_object('ok', true, 'already_credited', true, 'amount', p_amount);
  end if;

  -- Move the money (create the wallet row if it is missing).
  -- 0013: verified deposit credits the PUBLISHER balance only.
  -- Worker balance (wallets.balance) is untouched by deposits.
  insert into public.wallets (user_id, balance, publisher_balance, total_earned, total_withdrawn)
  values (v_dep.user_id, 0, p_amount, 0, 0)
  on conflict (user_id) do update
    set publisher_balance = public.wallets.publisher_balance + p_amount,
        updated_at = now();

  -- Mark the deposit approved/verified with the real amount.
  update public.deposits
     set status = 'approved', verified = true, verified_at = now(),
         verified_method = 'auto', amount = p_amount, updated_at = now()
   where id = p_deposit_id;

  -- Lock the reader payment so it can never be used again.
  update public.reader_payments
     set used = true, status = 'verified', updated_at = now()
   where trx_id = v_dep.trx_id;

  -- Referral commission for the referrer (platform bonus, never deducted
  -- from the depositor). Idempotent; never blocks the deposit credit.
  begin
    perform public.pay_referral_commission(v_dep.user_id, v_dep.trx_id, p_amount);
  exception when others then
    null;
  end;

  return jsonb_build_object('ok', true, 'already_credited', false, 'amount', p_amount);
end;
$$;
comment on function public.credit_deposit(text, numeric) is 'Atomic deposit credit (single transaction, idempotent via dep-{trxId}). Pays referral commission to the referrer when one exists. Service role only.';
revoke all on function public.credit_deposit(text, numeric) from public;
grant execute on function public.credit_deposit(text, numeric) to service_role;

create or replace function public.create_video_campaign(
  p_platform text,
  p_title text,
  p_link text,
  p_actions text[],
  p_reward numeric,
  p_quantity int,
  p_proof_images int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid;
  v_title text;
  v_link text;
  v_actions text[] := '{}';
  v_action text;
  v_reward numeric;
  v_proof_price numeric;
  v_proof_charge numeric;
  v_total numeric;
  v_campaign_id uuid;
  v_balance numeric;
  v_txn_id text;
begin
  v_me := auth.uid();
  if v_me is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  if p_platform is null or p_platform not in (
    'YouTube', 'Facebook', 'TikTok', 'Instagram', 'X (Twitter)', 'Telegram',
    'WhatsApp', 'Snapchat', 'LinkedIn', 'Pinterest', 'Website', 'Other'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_platform');
  end if;
  v_title := trim(coalesce(p_title, ''));
  if v_title = '' or length(v_title) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_title');
  end if;
  v_link := trim(coalesce(p_link, ''));
  if v_link !~ '^https?://' or length(v_link) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_link');
  end if;
  if p_actions is null or coalesce(array_length(p_actions, 1), 0) < 1
     or array_length(p_actions, 1) > 4 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_actions');
  end if;
  foreach v_action in array p_actions
  loop
    if v_action is null or v_action not in ('view', 'like', 'comment', 'share') then
      return jsonb_build_object('ok', false, 'reason', 'invalid_action_type');
    end if;
    if v_action = any (v_actions) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_action');
    end if;
    v_actions := v_actions || v_action;
  end loop;
  v_reward := round(coalesce(p_reward, 0), 2);
  if v_reward <= 0 or v_reward > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
  end if;
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 2 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;

  -- Proof price is read server-side (admin setting), never from the client,
  -- and never returned to the client.
  select (value)::text::numeric into v_proof_price
    from public.platform_settings
   where key = 'proof_image_price';
  v_proof_price := round(coalesce(v_proof_price, 0.5), 2);
  if v_proof_price < 0 then v_proof_price := 0; end if;

  v_proof_charge := round(v_proof_price * p_proof_images * p_quantity, 2);
  v_total := round(v_reward * p_quantity, 2) + v_proof_charge;

  -- Lock the publisher wallet and check the balance before any write.
  select publisher_balance into v_balance
    from public.wallets
   where user_id = v_me
   for update;
  if v_balance is null then v_balance := 0; end if;
  if v_balance < v_total then
    return jsonb_build_object(
      'ok', false, 'reason', 'insufficient_balance',
      'balance', v_balance, 'total_cost', v_total
    );
  end if;

  v_campaign_id := gen_random_uuid();
  insert into public.video_campaigns (
    id, publisher_id, platform, title, link, actions,
    required_actions, reward_per_task, quantity, completed_count,
    proof_images, proof_price, proof_charge, total_cost, status
  ) values (
    v_campaign_id, v_me, p_platform, v_title, v_link, to_jsonb(v_actions),
    v_actions, v_reward, p_quantity, 0,
    p_proof_images, v_proof_price, v_proof_charge, v_total, 'active'
  );

  -- Ledger row first (idempotency vc-fund-{campaignId}), then deduct.
  v_txn_id := 'vc-fund-' || v_campaign_id::text;
  insert into public.wallet_transactions (id, user_id, type, amount, status, reference_id, idempotency_key)
  values (v_txn_id, v_me, 'boost_fund', -v_total, 'completed', v_campaign_id::text, v_txn_id)
  on conflict (idempotency_key) do nothing;
  if not found then
    raise exception 'duplicate campaign funding';
  end if;

  update public.wallets
     set publisher_balance = publisher_balance - v_total, updated_at = now()
   where user_id = v_me;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'total_cost', v_total,
    'balance', v_balance - v_total
  );
end;
$$;
comment on function public.create_video_campaign(text, text, text, text[], numeric, int, int) is 'Create + fund a v2 video campaign: one combined task, one reward_per_task, one quantity, proof_images 1-2. Server total = (reward + hidden proof fee) x quantity, deducted upfront (boost_fund, vc-fund-{id}). Returns total only.';
revoke all on function public.create_video_campaign(text, text, text, text[], numeric, int, int) from public;
grant execute on function public.create_video_campaign(text, text, text, text[], numeric, int, int) to authenticated;


-- One-time correction of misplaced deposits (guarded, idempotent):
-- only wallets that never had earning/withdrawal/adjustment activity.
update public.wallets w
   set publisher_balance = w.publisher_balance + w.balance,
       balance = 0,
       total_earned = greatest(0, w.total_earned - coalesce((
         select sum(amount) from public.wallet_transactions t
          where t.user_id = w.user_id and t.type = 'deposit'), 0)),
       updated_at = now()
 where w.balance > 0
   and exists (select 1 from public.wallet_transactions t
                where t.user_id = w.user_id and t.type = 'deposit')
   and not exists (select 1 from public.wallet_transactions t
                where t.user_id = w.user_id
                  and t.type in ('boost_claim','referral_commission','adjustment','withdrawal'));

notify pgrst, 'reload schema';
