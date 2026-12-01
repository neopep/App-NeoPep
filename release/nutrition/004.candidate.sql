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
-- A claim is a permanent tombstone for an object name. Writes and claims
-- share a per-account lock; Storage API performs the physical deletion.
create table public.neo_nutrition_photo_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  primary key (user_id, name)
);
alter table public.neo_nutrition_photo_claims enable row level security;
revoke all on public.neo_nutrition_photo_claims from public, anon, authenticated;
grant select on public.neo_nutrition_photo_claims to authenticated;
create policy nutrition_own_claim on public.neo_nutrition_photo_claims
  for select to authenticated using (user_id = (select auth.uid()));

create function public.neo_nutrition_claim_orphans() returns setof text
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nutrition:'||owner_id::text,0));
  insert into public.neo_nutrition_photo_claims(user_id,name)
  select owner_id,o.name from storage.objects o
  where o.bucket_id='neo-private' and o.name ~ (
    '^'||owner_id::text||'/nutrition-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$'
  ) and o.created_at < now() - interval '24 hours'
    and not exists (select 1 from public.neo_nutrition n, jsonb_array_elements(n.records) item
      where n.user_id=owner_id and o.name=owner_id::text||'/nutrition-'||(item->>'photo')||'.jpg')
  order by o.created_at limit 100
  on conflict do nothing;
  return query
    select o.name from storage.objects o
    join public.neo_nutrition_photo_claims c on c.name=o.name and c.user_id=owner_id
    where o.bucket_id='neo-private'
    order by o.created_at limit 100;
end;
$$;
revoke all on function public.neo_nutrition_claim_orphans() from public, anon, authenticated;
grant execute on function public.neo_nutrition_claim_orphans() to authenticated;
create policy nutrition_claim_delete on storage.objects as restrictive
  for delete to authenticated using (
    bucket_id <> 'neo-private' or name !~ '/nutrition-[0-9a-f-]+\.jpg$'
    or exists (select 1 from public.neo_nutrition_photo_claims c
      where c.user_id=(select auth.uid()) and c.name=objects.name)
  );

create function public.neo_nutrition_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.revision <> old.revision + 1 then
    raise exception 'Invalid revision';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.records) item
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(item->>'kind','') not in ('meal','water','plan','recipe','shop','list','food','prefs')
      or coalesce(item->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or (item->>'day')::date is null
      or (coalesce(item->>'listId','') <> '' and (
        item->>'kind' <> 'shop' or not exists (
          select 1 from jsonb_array_elements(new.records) heading
          where heading->>'kind' = 'list' and heading->>'id' = item->>'listId'
        )
      ))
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
  perform pg_advisory_xact_lock(hashtextextended('nutrition:'||new.user_id::text,0));
  if exists (
    select 1 from jsonb_array_elements(new.records) item
    cross join lateral (select new.user_id::text||'/nutrition-'||(item->>'photo')||'.jpg' as path) file
    where item ? 'photo' and (
      exists (select 1 from public.neo_nutrition_photo_claims c
        where c.user_id=new.user_id and c.name=file.path)
      or not exists (select 1 from storage.objects o where o.bucket_id='neo-private' and o.name=file.path)
    )
  ) then raise exception 'Invalid nutrition photograph'; end if;
  if exists (
    select 1 from jsonb_array_elements(new.records) item
    where item ? 'photo' and not exists (
      select 1 from jsonb_array_elements(case when tg_op='UPDATE' then old.records else '[]'::jsonb end) previous
      where previous->>'photo'=item->>'photo' and previous->>'id'=item->>'id'
    )
  ) and not exists (
    select 1 from public.neo_consents c where c.user_id=new.user_id
      and c.purpose='photos' and c.version='2026-11-v1' and c.granted
  ) then raise exception 'Photo consent required'; end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.neo_nutrition_revision() from public, anon, authenticated;
create trigger nutrition_revision before insert or update on public.neo_nutrition
for each row execute function public.neo_nutrition_revision();
commit;
