-- Independent read-only documentary archive. No relationship or write path to the shop.
create table neo_review_private.documentary_backup_archive_v1 (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 projection_sha256 text not null check(projection_sha256 ~ '^[0-9a-f]{64}$'),
 records jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(owner_id,source_sha256,projection_sha256)
);
alter table neo_review_private.documentary_backup_archive_v1 enable row level security;
revoke all on neo_review_private.documentary_backup_archive_v1 from public,anon,authenticated,service_role;
create function public.neo_private_documentary_backup_v1(p_action text,p_source text default null,p_records jsonb default null,p_id uuid default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; normalized jsonb; digest text; saved uuid;
begin
 perform neo_review_private.assert_catalog_admin_session();
 actor:=auth.uid();
 if actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 if p_action='list' and p_source is null and p_records is null and p_id is null then
  return (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from
   (select id,created_at,source_sha256,projection_sha256,jsonb_array_length(records) as record_count
    from neo_review_private.documentary_backup_archive_v1 where owner_id=actor order by created_at desc limit 20) a);
 elsif p_action='read' and p_source is null and p_records is null and p_id is not null then
  return (select jsonb_build_object('id',id,'created_at',created_at,'records',records) from neo_review_private.documentary_backup_archive_v1 where owner_id=actor and id=p_id);
 elsif p_action='save' and p_id is null then
  if p_source is null or p_source !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_records) is distinct from 'array' or octet_length(p_records::text)>524288 then raise exception 'Arquivo inválido' using errcode='22023';end if;
  if jsonb_array_length(p_records) not between 1 and 100 then raise exception 'Limite de registros excedido' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(p_records) r where jsonb_typeof(r) is distinct from 'object'
    or (r-array['id','name','category','description'])<>'{}'::jsonb
    or coalesce(r->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or jsonb_typeof(r->'name') is distinct from 'string' or char_length(btrim(r->>'name')) not between 1 and 120
    or jsonb_typeof(r->'category') is distinct from 'string' or char_length(btrim(r->>'category')) not between 1 and 40
    or jsonb_typeof(r->'description') is distinct from 'string' or char_length(r->>'description')>5000)
   or (select count(distinct r->>'id') from jsonb_array_elements(p_records) r)<>jsonb_array_length(p_records) then
   raise exception 'Registros inválidos ou duplicados' using errcode='22023';
  end if;
  select jsonb_agg(r order by r->>'id') into normalized from jsonb_array_elements(p_records) r;
  digest:=encode(sha256(convert_to(normalized::text,'UTF8')),'hex');
  select id into saved from neo_review_private.documentary_backup_archive_v1 where owner_id=actor and source_sha256=p_source and projection_sha256=digest;
  if saved is null then
   if (select count(*) from neo_review_private.documentary_backup_archive_v1 where owner_id=actor)>=20 then raise exception 'Limite de arquivos privados atingido' using errcode='22023';end if;
   insert into neo_review_private.documentary_backup_archive_v1(owner_id,source_sha256,projection_sha256,records)
    values(actor,p_source,digest,normalized) returning id into saved;
  end if;
  return jsonb_build_object('id',saved,'record_count',jsonb_array_length(normalized));
 end if;
 raise exception 'Operação inválida' using errcode='22023';
end $$;
revoke all on function public.neo_private_documentary_backup_v1(text,text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_documentary_backup_v1(text,text,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
