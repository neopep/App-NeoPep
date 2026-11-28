-- Dormant candidate. Archives a normalized review receipt, never a catalog backup.
begin;
create table neo_review_private.json_intakes (
 document_id uuid primary key references neo_review_private.documents(id),
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 receipt jsonb not null check(octet_length(receipt::text)<=1048576),
 receipt_sha256 text not null check(receipt_sha256=encode(sha256(convert_to(receipt::text,'UTF8')),'hex')),
 recorded_by uuid references auth.users(id) on delete set null,
 recorded_at timestamptz not null default clock_timestamp(),
 unique(source_sha256,receipt_sha256)
);
alter table neo_review_private.json_intakes enable row level security;
revoke all on neo_review_private.json_intakes from public,anon,authenticated,service_role;

create function neo_review_private.protect_json_document()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if exists(select 1 from neo_review_private.json_intakes where document_id=old.id) then
  raise exception 'Comprovante JSON é imutável' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function neo_review_private.protect_json_document() from public,anon,authenticated,service_role;
create trigger protect_json_document before update of version,content_sha256,title on neo_review_private.documents
 for each row execute function neo_review_private.protect_json_document();

create function neo_review_private.submit_json(p_source text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); clean jsonb; digest text; id uuid;
begin
 if actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 perform pg_advisory_xact_lock(642917127);
 if public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if not exists(select 1 from neo_review_private.responsible r where r.singleton and
  (exists(select 1 from neo_private.admin_members a where a.user_id=r.user_id) or
   exists(select 1 from neo_private.community_moderators m where m.user_id=r.user_id))) then
  raise exception 'Designe um responsável ativo pela revisão documental' using errcode='42501';
 end if;
 if p_source is null or p_source !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_rows) is distinct from 'array'
  or octet_length(p_rows::text)>1048576 then raise exception 'Comprovante JSON inválido' using errcode='22023';end if;
 if jsonb_array_length(p_rows) not between 1 and 100 or exists(
  select 1 from jsonb_array_elements(p_rows) r
  where jsonb_typeof(r) is distinct from 'object'
   or coalesce(r->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or jsonb_typeof(r->'name') is distinct from 'string' or length(btrim(r->>'name')) not between 1 and 120
   or jsonb_typeof(r->'category') is distinct from 'string' or length(btrim(r->>'category')) not between 1 and 40
   or jsonb_typeof(r->'description') is distinct from 'string' or length(r->>'description')>5000
   or coalesce(r->>'state','') not in ('new','existing')
 ) or (select count(distinct r->>'id') from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows) then
  raise exception 'Registros inválidos ou duplicados no comprovante' using errcode='22023';
 end if;
 select jsonb_agg(jsonb_build_object('id',r->>'id','name',r->>'name','category',r->>'category',
  'description',r->>'description','state',r->>'state') order by r->>'id')
 into clean from jsonb_array_elements(p_rows) r;
 digest:=encode(sha256(convert_to(clean::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(642917128);
 select document_id into id from neo_review_private.json_intakes where source_sha256=p_source and receipt_sha256=digest;
 if id is null then
  if (select count(*) from neo_review_private.documents)>=100 then
   raise exception 'Limite de documentos privados atingido' using errcode='22023';
  end if;
  insert into neo_review_private.documents(submitted_by,title,content_sha256)
   values(actor,'Conferência JSON · '||left(p_source,12),digest) returning documents.id into id;
  insert into neo_review_private.json_intakes(document_id,source_sha256,receipt,receipt_sha256,recorded_by)
   values(id,p_source,clean,digest,actor);
 end if;
 return jsonb_build_object('id',id,'hash',digest);
end $$;

create function neo_review_private.read_json(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
 if auth.uid() is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select jsonb_build_object('id',document_id,'source_hash',source_sha256,'hash',receipt_sha256,
  'recorded_at',recorded_at,'recorded_by',recorded_by,'rows',receipt) into result
 from neo_review_private.json_intakes where document_id=p_id;
 if result is null then raise exception 'Comprovante indisponível' using errcode='22023';end if;
 return result;
end $$;

revoke all on function neo_review_private.submit_json(text,jsonb),neo_review_private.read_json(uuid)
 from public,anon,authenticated,service_role;
create function public.neo_private_review_submit_json(p_source text,p_rows jsonb)
returns jsonb language sql security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.submit_json(p_source,p_rows);
end;
create function public.neo_private_review_read_json(p_id uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.read_json(p_id);
end;
revoke all on function public.neo_private_review_submit_json(text,jsonb),public.neo_private_review_read_json(uuid)
 from public,anon,authenticated,service_role;

create or replace function neo_review_private.submit_opinion(p_id uuid,p_version bigint,p_hash text,p_finding text,p_opinion text,p_expected bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); reviewer_id uuid; d neo_review_private.documents%rowtype; latest bigint; result_id bigint;
begin
 if actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 -- Serialize with existing administrator membership and designation changes.
 perform pg_advisory_xact_lock(642917127);
 if public.neo_admin_access() is distinct from true then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 select user_id into reviewer_id from neo_review_private.responsible where singleton for share;
 if reviewer_id is distinct from actor then raise exception 'Somente o responsável designado' using errcode='42501';end if;
 select * into d from neo_review_private.documents where id=p_id for update;
 if not found or p_version is distinct from d.version or p_hash is distinct from d.content_sha256 then
  raise exception 'Versão alterada; consulte novamente' using errcode='22023';
 end if;
 if not exists(select 1 from neo_review_private.document_files f where f.document_id=d.id and f.version=d.version and f.content_sha256=d.content_sha256)
  and not exists(select 1 from neo_review_private.json_intakes j where j.document_id=d.id and d.version=1 and j.receipt_sha256=d.content_sha256) then
  raise exception 'Arquivo da versão não arquivado' using errcode='22023';
 end if;
 if p_finding is null or p_finding not in ('reviewed','needs_changes','withdrawn') or p_opinion is null or length(btrim(p_opinion)) not between 1 and 4000 then
  raise exception 'Parecer inválido' using errcode='22023';
 end if;
 select coalesce(max(id),0) into latest from neo_review_private.history where document_id=d.id;
 if p_expected is distinct from latest then raise exception 'Histórico alterado; consulte novamente' using errcode='22023';end if;
 result_id:=neo_review_private.record_finding(p_id,p_version,p_hash,p_finding,btrim(p_opinion));
 return jsonb_build_object('id',result_id::text,'version',d.version::text,'finding',p_finding);
end $$;

create or replace function neo_review_private.audit_register(p_before uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 with page as (
  select d.id,d.title,d.version,d.content_sha256
  from neo_review_private.documents d where p_before is null or d.id>p_before
  order by d.id limit 51
 ), visible as (select * from page order by id limit 50)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(
  jsonb_build_object('id',v.id,'title',v.title,'version',v.version::text,'hash',v.content_sha256,
  'kind',case when exists(select 1 from neo_review_private.json_intakes j where j.document_id=v.id) then 'json' else 'pdf' end,
  'finding',h.finding,'reviewed_at',h.recorded_at)
  order by v.id) from visible v left join lateral (
   select f.finding,f.recorded_at from neo_review_private.history f
   where f.document_id=v.id and f.document_version=v.version and f.content_sha256=v.content_sha256
   order by f.id desc limit 1
  ) h on true),'[]'::jsonb),'next_cursor',
  case when (select count(*) from page)>50 then (select id from visible order by id desc limit 1) else null end)
 into result;
 return result;
end $$;

commit;
