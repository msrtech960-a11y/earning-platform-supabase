-- 0046 Advertisement description (William 2026-12-15): publisher gives
-- title + description + link; admin clicks a request, checks everything,
-- then Accept (live) or Reject (refund to Deposit balance).
-- Deposit/reader/payment logic untouched.

alter table public.ad_requests add column if not exists description text;

create or replace function public.submit_ad_request(p_package uuid, p_title text, p_description text, p_link text, p_image text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_me uuid:=auth.uid(); v_pkg public.ad_packages; v_bal numeric; v_id uuid; v_mode text;
begin
  if v_me is null then return jsonb_build_object('ok',false,'reason','not_signed_in'); end if;
  select account_mode into v_mode from public.profiles where id=v_me;
  if coalesce(v_mode,'worker') <> 'publisher' then return jsonb_build_object('ok',false,'reason','publisher_only'); end if;
  select * into v_pkg from public.ad_packages where id=p_package and is_active;
  if not found then return jsonb_build_object('ok',false,'reason','package_not_found'); end if;
  if coalesce(trim(p_title),'')='' or coalesce(trim(p_image),'')='' then return jsonb_build_object('ok',false,'reason','missing_fields'); end if;
  select publisher_balance into v_bal from public.wallets where user_id=v_me for update;
  if coalesce(v_bal,0) < v_pkg.price then return jsonb_build_object('ok',false,'reason','insufficient_balance','price',v_pkg.price,'balance',coalesce(v_bal,0)); end if;
  v_id:=gen_random_uuid();
  update public.wallets set publisher_balance=publisher_balance-v_pkg.price, updated_at=now() where user_id=v_me;
  insert into public.wallet_transactions(id,user_id,type,amount,status,reference_id,idempotency_key)
  values('ad-'||v_id::text,v_me,'boost_fund',-v_pkg.price,'completed','advertisement:'||v_id::text,'ad-'||v_id::text);
  insert into public.ad_requests(id,user_id,package_id,package_name,days,price,title,description,link_url,image_url)
  values(v_id,v_me,v_pkg.id,v_pkg.name,v_pkg.days,v_pkg.price,trim(p_title),nullif(trim(coalesce(p_description,'')),''),nullif(trim(coalesce(p_link,'')),''),trim(p_image));
  return jsonb_build_object('ok',true,'id',v_id,'price',v_pkg.price);
end $$;

revoke all on function public.submit_ad_request(uuid,text,text,text,text) from public;
grant execute on function public.submit_ad_request(uuid,text,text,text,text) to authenticated;

notify pgrst,'reload schema';
select (select count(*) from information_schema.columns
        where table_schema='public' and table_name='ad_requests' and column_name='description') as description_column;
