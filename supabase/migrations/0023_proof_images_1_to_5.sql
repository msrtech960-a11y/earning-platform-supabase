-- 0023: publisher types proof image count 1-5 (was fixed 1-2).
-- Money model unchanged: total = (reward + hidden proof fee x proof
-- images) x quantity, deducted upfront from Deposit balance; worker
-- uploads exactly proof_images; approval credits worker + deletes proof.
alter table public.video_campaigns
  drop constraint if exists video_campaigns_proof_images_check;
alter table public.video_campaigns
  add constraint video_campaigns_proof_images_check
  check (proof_images between 1 and 5);
comment on table public.video_campaigns is 'Publisher video campaigns: one combined task, one reward_per_task, one quantity, proof_images 1-5 typed by publisher. Created + funded only via create_video_campaign RPC.';

create or replace function public.preview_video_campaign_total(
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
  v_reward numeric;
  v_proof_price numeric;
  v_total numeric;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  v_reward := round(coalesce(p_reward, 0), 2);
  if v_reward <= 0 or v_reward > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_reward');
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_quantity');
  end if;
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 5 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_proof_images');
  end if;

  select (value)::text::numeric into v_proof_price
    from public.platform_settings
   where key = 'proof_image_price';
  v_proof_price := round(coalesce(v_proof_price, 0.5), 2);
  if v_proof_price < 0 then v_proof_price := 0; end if;

  v_total := round((v_reward + v_proof_price * p_proof_images) * p_quantity, 2);
  return jsonb_build_object('ok', true, 'total_cost', v_total);
end;
$$;
comment on function public.preview_video_campaign_total(numeric, int, int) is 'Live total cost for a video campaign (reward + hidden proof fee) x quantity. Returns the total only — proof price/charge are never exposed to users.';
revoke all on function public.preview_video_campaign_total(numeric, int, int) from public;
grant execute on function public.preview_video_campaign_total(numeric, int, int) to authenticated;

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
  if p_proof_images is null or p_proof_images < 1 or p_proof_images > 5 then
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
comment on function public.create_video_campaign(text, text, text, text[], numeric, int, int) is 'Create + fund a v2 video campaign: one combined task, one reward_per_task, one quantity, proof_images 1-5. Server total = (reward + hidden proof fee) x quantity, deducted upfront (boost_fund, vc-fund-{id}). Returns total only.';
revoke all on function public.create_video_campaign(text, text, text, text[], numeric, int, int) from public;
grant execute on function public.create_video_campaign(text, text, text, text[], numeric, int, int) to authenticated;
