-- Candidate paired with the installed JSON review and session guard.
begin;
-- Reproduce the catalog-specific administrator guard in disposable installs.
create or replace function neo_review_private.assert_catalog_admin_session()
returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform neo_review_private.assert_review_session();
 perform 1 from neo_private.admin_members where user_id=auth.uid() for share;
 if not found then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
end $$;
revoke all on function neo_review_private.assert_catalog_admin_session() from public,anon,authenticated,service_role;

create table neo_review_private.catalog_import_authorizations (
 document_id uuid not null references neo_review_private.documents(id) on delete cascade,
 opinion_id bigint not null references neo_review_private.history(id),
 product_id uuid not null,
 evidence_reference uuid not null,
 expires_at timestamptz not null,
 primary key (document_id, opinion_id, product_id)
);
create table neo_review_private.catalog_import_drafts (
 product_id uuid primary key,
 document_id uuid not null,
 document_version bigint not null,
 receipt_sha256 text not null,
 source_sha256 text not null,
 opinion_id bigint not null,
 evidence_reference uuid not null,
 name text not null,
 category text not null,
 description text not null,
 imported_by uuid,
 imported_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.catalog_import_authorizations enable row level security;
alter table neo_review_private.catalog_import_drafts enable row level security;
revoke all on neo_review_private.catalog_import_authorizations, neo_review_private.catalog_import_drafts
 from public, anon, authenticated, service_role;

create function public.neo_private_catalog_import(
 p_actor uuid, p_source text, p_rows jsonb, p_selected uuid[] default null, p_opinion bigint default null, p_session text default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 intake record;
 finding neo_review_private.history%rowtype;
 projection jsonb;
 row_data jsonb;
 product uuid;
 evidence uuid;
 state text;
 result jsonb:='[]';
 matched boolean:=false;
begin
 perform neo_review_private.assert_catalog_admin_session();
 if p_actor is null or auth.uid() is distinct from p_actor or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if p_source is null or p_source !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_rows) is distinct from 'array'
  or octet_length(p_rows::text)>1048576 then
  raise exception 'Projeção inválida' using errcode='22023';
 end if;
 if jsonb_array_length(p_rows) not between 1 and 100 or exists (
  select 1 from jsonb_array_elements(p_rows) r
  where jsonb_typeof(r) is distinct from 'object'
   or coalesce(r->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or jsonb_typeof(r->'name') is distinct from 'string'
   or jsonb_typeof(r->'category') is distinct from 'string'
   or jsonb_typeof(r->'description') is distinct from 'string'
 ) or (select count(distinct r->>'id') from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows) then
  raise exception 'Projeção inválida ou duplicada' using errcode='22023';
 end if;
 if p_selected is not null and (p_session is distinct from auth.jwt()->>'session_id'
  or cardinality(p_selected) not between 1 and 100 or p_opinion is null
  or (select count(distinct s) from unnest(p_selected) s)<>cardinality(p_selected)
  or exists(select 1 from unnest(p_selected) s where not exists(
   select 1 from jsonb_array_elements(p_rows) r where r->>'id'=s::text))) then
  raise exception 'Seleção inválida' using errcode='22023';
 end if;
 select jsonb_agg(r order by r->>'id') into projection from jsonb_array_elements(p_rows) r;
 -- Documents are locked in the same order as recording a finding. Intake state is
 -- checked as part of its original receipt hash, independently of live classification.
 for intake in
  select d.id, d.version, d.content_sha256, j.receipt, j.receipt_sha256
  from neo_review_private.json_intakes j join neo_review_private.documents d on d.id=j.document_id
  where j.source_sha256=p_source order by d.id for update of d
 loop
  if intake.version<>1 or intake.content_sha256 is distinct from intake.receipt_sha256
   or intake.receipt_sha256 is distinct from encode(sha256(convert_to(intake.receipt::text,'UTF8')),'hex')
   or exists(select 1 from jsonb_array_elements(intake.receipt) r where r->>'state' not in ('new','existing')
      or r->>'state' is null)
   or projection is distinct from (select jsonb_agg(r-'state' order by r->>'id')
      from jsonb_array_elements(intake.receipt) r) then
   continue;
  end if;
  select * into finding from neo_review_private.history where document_id=intake.id order by id desc limit 1;
  if found and finding.finding='reviewed' and finding.document_version=intake.version
   and finding.content_sha256=intake.receipt_sha256
   and (p_opinion is null or p_opinion=finding.id) then
   matched:=true;
   exit;
  end if;
 end loop;
 if not matched then raise exception 'Comprovante e parecer vigente não correspondem' using errcode='22023'; end if;

 for row_data in select r from jsonb_array_elements(intake.receipt) r
   where p_selected is null or (r->>'id')::uuid=any(p_selected) order by r->>'id'
 loop
  product:=(row_data->>'id')::uuid;
  select a.evidence_reference into evidence from neo_review_private.catalog_import_authorizations a
   where a.document_id=intake.id and a.opinion_id=finding.id and a.product_id=product
    and a.expires_at>clock_timestamp() for share;
  if exists(select 1 from neo_private.shop_products p where p.id=product) then
   select case when p.name=row_data->>'name' and p.category=row_data->>'category'
     and p.description=row_data->>'description' then 'existing' else 'changed' end into state
   from neo_private.shop_products p where p.id=product;
  elsif exists(select 1 from neo_review_private.catalog_import_drafts d where d.product_id=product) then
   state:='draft';
  elsif evidence is null then
   state:='blocked';
  elsif p_selected is null then
   state:='new';
  else
   insert into neo_review_private.catalog_import_drafts(
    product_id,document_id,document_version,receipt_sha256,source_sha256,opinion_id,
    evidence_reference,name,category,description,imported_by)
   values(product,intake.id,intake.version,intake.receipt_sha256,p_source,finding.id,
    evidence,row_data->>'name',row_data->>'category',row_data->>'description',p_actor)
   on conflict (product_id) do nothing;
   state:=case when found then 'imported' else 'draft' end;
  end if;
  result:=result||jsonb_build_array(jsonb_build_object('id',product,'state',state));
 end loop;
 return jsonb_build_object('opinion',finding.id::text,'session',auth.jwt()->>'session_id','rows',result);
end $$;
revoke all on function public.neo_private_catalog_import(uuid,text,jsonb,uuid[],bigint,text)
 from public, anon, authenticated, service_role;
create function public.neo_private_catalog_drafts(p_actor uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform neo_review_private.assert_catalog_admin_session();
 if p_actor is null or auth.uid() is distinct from p_actor or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(d) order by imported_at desc, product_id),'[]'::jsonb)
  from (select product_id,name,category,imported_at from neo_review_private.catalog_import_drafts
   order by imported_at desc,product_id limit 100) d);
end $$;
revoke all on function public.neo_private_catalog_drafts(uuid) from public, anon, authenticated, service_role;
-- After isolated verification, grant execute to authenticated at the approved target.
commit;
