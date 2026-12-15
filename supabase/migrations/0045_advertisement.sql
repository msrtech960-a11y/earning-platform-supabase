-- 0045 Advertisement (William 2026-12-15): Publisher-only banner ads.
-- Admin packages (days+price) -> publisher pays Deposit balance ->
-- request -> admin accept = live in Home banner slider, auto-expire
-- after package days; reject = refund to Deposit balance.
-- Deposit/reader/payment logic untouched.

create table if not exists public.ad_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  days integer not null check (days > 0),
  price numeric(14,3) not null check (price >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.ad_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  package_id uuid references public.ad_packages(id) on delete set null,
  package_name text not null default '',
  days integer not null,
  price numeric(14,3) not null,
  title text not null,
  link_url text,
  image_url text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  banner_id uuid,
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.home_banners add column if not exists expires_at timestamptz;
alter table public.home_banners add column if not exists ad_request_id uuid;

alter table public.ad_packages enable row level security;
alter table public.ad_requests enable row level security;
drop policy if exists ad_packages_read on public.ad_packages;
create policy ad_packages_read on public.ad_packages for select using (is_active or public.is_admin());
drop policy if exists ad_packages_admin on public.ad_packages;
create policy ad_packages_admin on public.ad_packages for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists ad_requests_own_read on public.ad_requests;
create policy ad_requests_own_read on public.ad_requests for select using (user_id = auth.uid() or public.is_admin());

insert into storage.buckets (id,name,public) values ('ad-banners','ad-banners',true) on conflict (id) do nothing;
drop policy if exists ad_banners_read on storage.objects;
create policy ad_banners_read on storage.objects for select using (bucket_id='ad-banners');
drop policy if exists ad_banners_insert on storage.objects;
create policy ad_banners_insert on storage.objects for insert with check (bucket_id='ad-banners' and auth.uid() is not null);
drop policy if exists ad_banners_delete on storage.objects;
create policy ad_banners_delete on storage.objects for delete using (bucket_id='ad-banners' and (public.is_admin() or owner = auth.uid()));

create or replace function public.submit_ad_request(p_package uuid, p_title text, p_link text, p_image text)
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
  insert into public.ad_requests(id,user_id,package_id,package_name,days,price,title,link_url,image_url)
  values(v_id,v_me,v_pkg.id,v_pkg.name,v_pkg.days,v_pkg.price,trim(p_title),nullif(trim(coalesce(p_link,'')),''),trim(p_image));
  return jsonb_build_object('ok',true,'id',v_id,'price',v_pkg.price);
end $$;

create or replace function public.review_ad_request(p_id uuid, p_approve boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_req public.ad_requests; v_banner uuid; v_exp timestamptz;
begin
  if not public.is_admin() then return jsonb_build_object('ok',false,'reason','admin_only'); end if;
  select * into v_req from public.ad_requests where id=p_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  if v_req.status <> 'pending' then return jsonb_build_object('ok',false,'reason','already_reviewed','status',v_req.status); end if;
  if p_approve then
    v_exp:=now() + make_interval(days=>v_req.days);
    insert into public.home_banners(title,image_url,link_url,sort_order,is_active,created_by,expires_at,ad_request_id)
    values(v_req.title,v_req.image_url,v_req.link_url,0,true,v_req.user_id,v_exp,v_req.id) returning id into v_banner;
    update public.ad_requests set status='approved',banner_id=v_banner,starts_at=now(),expires_at=v_exp,reviewed_at=now() where id=p_id;
    return jsonb_build_object('ok',true,'status','approved','expires_at',v_exp);
  else
    update public.wallets set publisher_balance=publisher_balance+v_req.price,updated_at=now() where user_id=v_req.user_id;
    insert into public.wallet_transactions(id,user_id,type,amount,status,reference_id,idempotency_key)
    values('ad-refund-'||v_req.id::text,v_req.user_id,'refund',v_req.price,'completed','advertisement:'||v_req.id::text,'ad-refund-'||v_req.id::text)
    on conflict (idempotency_key) do nothing;
    update public.ad_requests set status='rejected',reviewed_at=now() where id=p_id;
    return jsonb_build_object('ok',true,'status','rejected','refunded',v_req.price);
  end if;
end $$;

create or replace function public.cleanup_expired_ads()
returns integer language plpgsql security definer set search_path=public as $$
declare n integer;
begin
  delete from public.home_banners where expires_at is not null and expires_at <= now();
  update public.ad_requests set status='expired' where status='approved' and expires_at <= now();
  get diagnostics n=row_count; return n;
end $$;

revoke all on function public.submit_ad_request(uuid,text,text,text) from public;
grant execute on function public.submit_ad_request(uuid,text,text,text) to authenticated;
revoke all on function public.review_ad_request(uuid,boolean) from public;
grant execute on function public.review_ad_request(uuid,boolean) to authenticated;
revoke all on function public.cleanup_expired_ads() from public;
grant execute on function public.cleanup_expired_ads() to authenticated, anon;

insert into public.ad_packages(name,days,price,sort_order)
select '7 Days',7,100,1 where not exists (select 1 from public.ad_packages);
insert into public.ad_packages(name,days,price,sort_order)
select '30 Days',30,300,2 where not exists (select 1 from public.ad_packages where days=30);

notify pgrst,'reload schema';
select (select count(*) from public.ad_packages) as packages,
       (select count(*) from information_schema.columns where table_schema='public' and table_name='home_banners' and column_name='expires_at') as banner_expiry;
