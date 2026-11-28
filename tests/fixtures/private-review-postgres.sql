-- TEST FIXTURE ONLY: PostgreSQL CI disposable service, never deploy.
-- Original schema candidates from c8e05aa, plus dormant grants and synthetic identities.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create schema neo_private;
create table neo_private.admin_members(user_id uuid primary key references auth.users(id) on delete cascade);
create table neo_private.community_moderators(user_id uuid primary key references auth.users(id) on delete cascade);
create function public.neo_admin_access() returns boolean language sql stable security definer set search_path=pg_catalog as $$select auth.uid() is not null and (exists(select 1 from neo_private.admin_members where user_id=auth.uid()) or exists(select 1 from neo_private.community_moderators where user_id=auth.uid()))$$;
\ir ../../release/private-human-review/candidate.sql
-- Private audit register, independent of commercial product data. Candidate only.
begin;
create function neo_review_private.audit_register(p_before uuid default null)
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
create function neo_review_private.audit_history(p_id uuid,p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if not exists(select 1 from neo_review_private.documents where id=p_id) then
  raise exception 'Documento indisponível' using errcode='22023';
 end if;
 with page as (
  select h.id,h.document_version,h.content_sha256,h.reviewer,h.finding,h.opinion,h.recorded_at
  from neo_review_private.history h where h.document_id=p_id and (p_before is null or h.id<p_before)
  order by h.id desc limit 51
 ), visible as(select * from page order by id desc limit 50)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(
  jsonb_build_object('id',v.id::text,'version',v.document_version::text,'hash',v.content_sha256,
  'reviewer',v.reviewer,'finding',v.finding,'opinion',v.opinion,'recorded_at',v.recorded_at)
  order by v.id desc) from visible v),'[]'::jsonb),'next_cursor',
  case when (select count(*) from page)>50 then (select min(id)::text from visible) else null end)
 into result;
 return result;
end $$;
revoke all on function neo_review_private.audit_register(uuid),neo_review_private.audit_history(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function neo_review_private.audit_register(uuid),neo_review_private.audit_history(uuid,bigint) to authenticated;
create function public.neo_private_review_register(p_before uuid default null)
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.audit_register(p_before);
end;
create function public.neo_private_review_history(p_id uuid,p_before bigint default null)
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.audit_history(p_id,p_before);
end;
revoke all on function public.neo_private_review_register(uuid),public.neo_private_review_history(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_review_register(uuid),public.neo_private_review_history(uuid,bigint) to authenticated;
commit;

-- Private immutable PDF evidence. Independent from any product or delivery system.
begin;
create table neo_review_private.document_files (
 document_id uuid not null references neo_review_private.documents(id),
 version bigint not null check(version>0),
 content_sha256 text not null,
 pdf bytea not null check(octet_length(pdf) between 8 and 2097152),
 recorded_by uuid references auth.users(id) on delete set null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(document_id,version),
 check(content_sha256=encode(sha256(pdf),'hex')),
 check(substring(pdf from 1 for 5)=decode('255044462d','hex'))
);
alter table neo_review_private.document_files enable row level security;
revoke all on neo_review_private.document_files from public,anon,authenticated,service_role;
create function neo_review_private.archive_pdf(p_id uuid,p_expected bigint,p_title text,p_base64 text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); bytes bytea; digest text; d neo_review_private.documents%rowtype;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if p_title is null or length(btrim(p_title)) not between 1 and 120 or
  p_base64 is null or length(p_base64) not between 12 and 2796204 or
  p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
  raise exception 'Arquivo ou título inválido' using errcode='22023';
 end if;
 bytes:=decode(p_base64,'base64');
 if octet_length(bytes) not between 8 and 2097152 or substring(bytes from 1 for 5)<>decode('255044462d','hex') then
  raise exception 'PDF inválido ou acima de 2 MiB' using errcode='22023';
 end if;
 digest:=encode(sha256(bytes),'hex');
 -- Serialize capacity checks and archive writes within the isolated module.
 perform pg_advisory_xact_lock(642917128);
 if p_id is null then
  if p_expected is distinct from 0::bigint then raise exception 'Versão inválida' using errcode='22023';end if;
  if (select count(*) from neo_review_private.documents)>=100 then raise exception 'Limite de 100 documentos privados atingido' using errcode='22023';end if;
  insert into neo_review_private.documents(submitted_by,title,content_sha256) values(actor,btrim(p_title),digest) returning * into d;
 else
  select * into d from neo_review_private.documents where id=p_id for update;
  if not found or p_expected is distinct from d.version then raise exception 'Versão alterada; consulte novamente' using errcode='22023';end if;
  if d.content_sha256=digest and d.title=btrim(p_title) and exists(select 1 from neo_review_private.document_files where document_id=d.id and version=d.version) then
   return jsonb_build_object('id',d.id,'version',d.version::text,'hash',digest);
  end if;
  update neo_review_private.documents set version=version+1,content_sha256=digest,title=btrim(p_title) where id=d.id returning * into d;
 end if;
 if (select count(*) from neo_review_private.document_files)>=500 or (select coalesce(sum(octet_length(pdf)),0) from neo_review_private.document_files)+octet_length(bytes)>104857600 then
  raise exception 'Capacidade do arquivo privado atingida' using errcode='22023';
 end if;
 insert into neo_review_private.document_files(document_id,version,content_sha256,pdf,recorded_by) values(d.id,d.version,digest,bytes,actor);
 return jsonb_build_object('id',d.id,'version',d.version::text,'hash',digest);
end $$;
create function neo_review_private.read_pdf(p_id uuid,p_version bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); f neo_review_private.document_files%rowtype;
begin
 if actor is null or public.neo_admin_access() is distinct from true then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 select * into f from neo_review_private.document_files where document_id=p_id and version=p_version;
 if not found then raise exception 'Arquivo não arquivado' using errcode='22023';end if;
 return jsonb_build_object('id',f.document_id,'version',f.version::text,'hash',f.content_sha256,'base64',replace(encode(f.pdf,'base64'),chr(10),''));
end $$;
revoke all on function neo_review_private.archive_pdf(uuid,bigint,text,text),neo_review_private.read_pdf(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function neo_review_private.archive_pdf(uuid,bigint,text,text),neo_review_private.read_pdf(uuid,bigint) to authenticated;
create function public.neo_private_review_archive_pdf(p_id uuid,p_expected bigint,p_title text,p_base64 text)
returns jsonb language sql security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.archive_pdf(p_id,p_expected,p_title,p_base64);
end;
create function public.neo_private_review_read_pdf(p_id uuid,p_version bigint)
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.read_pdf(p_id,p_version);
end;
revoke all on function public.neo_private_review_archive_pdf(uuid,bigint,text,text),public.neo_private_review_read_pdf(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_review_archive_pdf(uuid,bigint,text,text),public.neo_private_review_read_pdf(uuid,bigint) to authenticated;
commit;

-- Private documentary findings only. No catalog, checkout or publication authorization.
begin;
create function neo_review_private.submit_opinion(p_id uuid,p_version bigint,p_hash text,p_finding text,p_opinion text,p_expected bigint)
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
 if not exists(select 1 from neo_review_private.document_files f where f.document_id=d.id and f.version=d.version and f.content_sha256=d.content_sha256) then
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
revoke all on function neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint) to authenticated;
create function public.neo_private_review_opinion(p_id uuid,p_version bigint,p_hash text,p_finding text,p_opinion text,p_expected bigint)
returns jsonb language sql security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.submit_opinion(p_id,p_version,p_hash,p_finding,p_opinion,p_expected);
end;
revoke all on function public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint) to authenticated;
commit;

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

-- Reproduce dormant installation and retain the original constraints and triggers.
revoke all on function public.neo_private_review_archive_pdf(uuid,bigint,text,text),public.neo_private_review_read_pdf(uuid,bigint),public.neo_private_review_submit_json(text,jsonb),public.neo_private_review_read_json(uuid),public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint),neo_review_private.archive_pdf(uuid,bigint,text,text),neo_review_private.read_pdf(uuid,bigint),neo_review_private.submit_json(text,jsonb),neo_review_private.read_json(uuid),neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint),neo_review_private.record_finding(uuid,bigint,text,text,text) from public,anon,authenticated,service_role;
\ir ../../release/private-human-review/document-session-guard-candidate.sql
