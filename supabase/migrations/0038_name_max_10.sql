-- 0038: display name max 10 characters including spaces (William,
-- 2026-12-14). Server-side guard: any insert, or update that changes
-- name/display_name, is truncated to 10 characters. Existing longer
-- names are left untouched until they are next edited, so unrelated
-- profile updates (mode switch etc.) never break.
create or replace function public.enforce_name_max_10()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' or new.name is distinct from old.name then
    new.name := left(new.name, 10);
  end if;
  if new.display_name is not null
     and (tg_op = 'INSERT' or new.display_name is distinct from old.display_name) then
    new.display_name := left(new.display_name, 10);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_name_max_10 on public.profiles;
create trigger profiles_name_max_10
  before insert or update on public.profiles
  for each row execute function public.enforce_name_max_10();
