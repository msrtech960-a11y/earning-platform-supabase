-- 0024: video campaign VPN guideline + publisher profile for detail page.
-- Publisher sets vpn_required + vpn_note (country/note); default no VPN.
-- Money model unchanged.
alter table public.video_campaigns
  add column if not exists vpn_required boolean not null default false,
  add column if not exists vpn_note text not null default '';
comment on column public.video_campaigns.vpn_required is 'Worker must use VPN for this campaign (publisher guideline).';
comment on column public.video_campaigns.vpn_note is 'VPN country / note shown to workers when vpn_required.';

drop function if exists public.create_video_campaign(text, text, text, text[], numeric, int, int);

create or replace function public.create_video_campaign(
  p_platform text,
  p_title text,
  p_link text,
  p_actions text[],
  p_reward numeric,
  p_quantity int,
  p_proof_images int,
  p_vpn_required boolean default false,
  p_vpn_note text default ''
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
  v_vpn_note text;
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

  v_vpn_note := left(trim(coalesce(p_vpn_note, '')), 200);
  if not coalesce(p_vpn_required, false) then v_vpn_note := ''; end if;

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
    proof_images, proof_price, proof_charge, total_cost, status,
    vpn_required, vpn_note
  ) values (
    v_campaign_id, v_me, p_platform, v_title, v_link, to_jsonb(v_actions),
    v_actions, v_reward, p_quantity, 0,
    p_proof_images, v_proof_price, v_proof_charge, v_total, 'active',
    coalesce(p_vpn_required, false), v_vpn_note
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
comment on function public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text) is 'Create + fund a v2 video campaign: one combined task, one reward_per_task, one quantity, proof_images 1-5, VPN guideline. Server total = (reward + hidden proof fee) x quantity, deducted upfront (boost_fund, vc-fund-{id}). Returns total only.';
revoke all on function public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text) from public;
grant execute on function public.create_video_campaign(text, text, text, text[], numeric, int, int, boolean, text) to authenticated;

-- Publisher public profile for the campaign detail page (profiles RLS
-- is own-or-admin, so name/avatar/verified come through this RPC).
create or replace function public.campaign_publisher(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pub record;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'not_signed_in');
  end if;
  select p.display_name, p.avatar_url, p.is_verified, p.created_at
    into v_pub
    from public.video_campaigns c
    join public.profiles p on p.id = c.publisher_id
   where c.id = p_campaign_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'publisher', jsonb_build_object(
    'display_name', v_pub.display_name,
    'avatar_url', v_pub.avatar_url,
    'is_verified', coalesce(v_pub.is_verified, false),
    'created_at', v_pub.created_at
  ));
end;
$$;
comment on function public.campaign_publisher(uuid) is 'Public publisher name/avatar/verified for a video campaign detail page.';
revoke all on function public.campaign_publisher(uuid) from public;
grant execute on function public.campaign_publisher(uuid) to authenticated;
