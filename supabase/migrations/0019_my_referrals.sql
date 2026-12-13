-- 0019_my_referrals.sql
-- Share & Earn page: a referrer can see who joined with their code.
-- profiles RLS is own-or-admin only, so names come through this
-- SECURITY DEFINER function, masked (first name + last initial).
-- Returns only the caller's own referrals. No money is touched.

create or replace function public.my_referrals()
returns table (
  id uuid,
  member_name text,
  status public.referral_status,
  reward_paid numeric,
  joined_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    r.id,
    case
      when p.name is null or btrim(p.name) = '' then 'TazUp member'
      when position(' ' in btrim(p.name)) > 0
        then split_part(btrim(p.name), ' ', 1) || ' ' ||
             left(split_part(btrim(p.name), ' ', -1), 1) || '.'
      else btrim(p.name)
    end as member_name,
    r.status,
    r.reward_paid,
    r.created_at as joined_at
  from public.referrals r
  join public.profiles p on p.id = r.referred_user_id
  where r.referrer_id = auth.uid()
  order by r.created_at desc;
$$;

revoke all on function public.my_referrals() from public;
grant execute on function public.my_referrals() to authenticated;

comment on function public.my_referrals() is
  'Share & Earn: caller''s referred members with masked names, status and commission paid. Read-only.';
