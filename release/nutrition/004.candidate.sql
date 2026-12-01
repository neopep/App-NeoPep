begin;
create table public.neo_nutrition (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  generation uuid not null default gen_random_uuid(),
  revision integer not null default 1 check (revision > 0),
  records jsonb not null check (
    jsonb_typeof(records) = 'array' and jsonb_array_length(records) <= 500
    and octet_length(records::text) <= 524288
  ),
  updated_at timestamptz not null default now()
);
alter table public.neo_nutrition enable row level security;
revoke all on public.neo_nutrition from public, anon, authenticated;
grant select, delete on public.neo_nutrition to authenticated;
grant insert (records), update (records, revision) on public.neo_nutrition to authenticated;
create policy nutrition_owner_read on public.neo_nutrition for select to authenticated
  using ((select auth.uid()) = user_id);
create policy nutrition_owner_delete on public.neo_nutrition for delete to authenticated
  using ((select auth.uid()) = user_id);
create policy nutrition_owner_write on public.neo_nutrition for insert to authenticated
  with check ((select auth.uid()) = user_id and (
    select count(*) = 2 from public.neo_consents
    where user_id = (select auth.uid()) and purpose in ('health', 'terms')
      and version = '2026-11-v1' and granted
  ));
create policy nutrition_owner_update on public.neo_nutrition for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (
    select count(*) = 2 from public.neo_consents
    where user_id = (select auth.uid()) and purpose in ('health', 'terms')
      and version = '2026-11-v1' and granted
  ));
create function public.neo_nutrition_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.revision <> old.revision + 1 then
    raise exception 'Invalid revision';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.records) item
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(item->>'kind','') not in ('meal','water','plan','recipe','shop','food','prefs')
      or coalesce(item->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or (item->>'day')::date is null
      or (item ? 'photo' and (
        item->>'kind' not in ('meal','recipe')
        or coalesce(item->>'photo','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ))
      or (item->>'kind' = 'water' and (
        jsonb_typeof(item->'volume') is distinct from 'number'
        or (item->>'volume')::numeric not between 1 and 5000
      ))
      or (item->>'kind' not in ('prefs','water') and (
        jsonb_typeof(item->'title') is distinct from 'string'
        or length(btrim(item->>'title')) not between 1 and 160
      ))
  ) or (
    select count(distinct item->>'id') <> count(*)
    from jsonb_array_elements(new.records) item
  ) or (
    select count(distinct item->>'photo') <> count(item->>'photo')
    from jsonb_array_elements(new.records) item
  ) then
    raise exception 'Invalid nutrition records';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.neo_nutrition_revision() from public, anon, authenticated;
create trigger nutrition_revision before insert or update on public.neo_nutrition
for each row execute function public.neo_nutrition_revision();
commit;
