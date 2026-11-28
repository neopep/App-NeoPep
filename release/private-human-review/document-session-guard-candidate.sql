-- Candidate only: no activation grants. Compare current definitions before installation.
-- Private module lock precedes session/membership locks and document/capacity locks.
begin;
set local lock_timeout='5s';
create function neo_review_private.assert_review_member(p_actor uuid)
returns void language plpgsql volatile security definer set search_path=pg_catalog as $$
declare member_found boolean; moderator_found boolean;
begin
 if p_actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 perform 1 from neo_private.admin_members where user_id=p_actor for share;
 member_found:=found;
 perform 1 from neo_private.community_moderators where user_id=p_actor for share;
 moderator_found:=found;
 if not (member_found or moderator_found) then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
end $$;
revoke all on function neo_review_private.assert_review_member(uuid) from public,anon,authenticated,service_role;
create function neo_review_private.assert_review_session()
returns void language plpgsql volatile security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
begin
 if actor is null or sid is null or sid !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
  raise exception 'Sessão administrativa inválida' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(642917127);
 perform 1 from auth.sessions s where s.id=sid::uuid and s.user_id=actor and (s.not_after is null or s.not_after>clock_timestamp()) for share;
 if not found then raise exception 'Sessão administrativa inválida' using errcode='42501';end if;
 perform neo_review_private.assert_review_member(actor);
end $$;
revoke all on function neo_review_private.assert_review_session() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION neo_review_private.archive_pdf(p_id uuid, p_expected bigint, p_title text, p_base64 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); bytes bytea; digest text; d neo_review_private.documents%rowtype;
begin
 perform neo_review_private.assert_review_session();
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
end $function$;

CREATE OR REPLACE FUNCTION neo_review_private.read_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare result jsonb;
begin
 perform neo_review_private.assert_review_session();
 if auth.uid() is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select jsonb_build_object('id',document_id,'source_hash',source_sha256,'hash',receipt_sha256,
  'recorded_at',recorded_at,'recorded_by',recorded_by,'rows',receipt) into result
 from neo_review_private.json_intakes where document_id=p_id;
 if result is null then raise exception 'Comprovante indisponível' using errcode='22023';end if;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION neo_review_private.read_pdf(p_id uuid, p_version bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); f neo_review_private.document_files%rowtype;
begin
 perform neo_review_private.assert_review_session();
 if actor is null or public.neo_admin_access() is distinct from true then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 select * into f from neo_review_private.document_files where document_id=p_id and version=p_version;
 if not found then raise exception 'Arquivo não arquivado' using errcode='22023';end if;
 return jsonb_build_object('id',f.document_id,'version',f.version::text,'hash',f.content_sha256,'base64',replace(encode(f.pdf,'base64'),chr(10),''));
end $function$;

CREATE OR REPLACE FUNCTION neo_review_private.record_finding(p_id uuid, p_version bigint, p_hash text, p_finding text, p_opinion text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); reviewer_id uuid; d neo_review_private.documents%rowtype; result_id bigint;
begin
 perform neo_review_private.assert_review_session();
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select user_id into reviewer_id from neo_review_private.responsible where singleton for share;
 if reviewer_id is distinct from actor then
  raise exception 'Somente o responsável designado pode registrar parecer' using errcode='42501';
 end if;
 select * into d from neo_review_private.documents where id=p_id for update;
 if not found or p_version is distinct from d.version or p_hash is distinct from d.content_sha256 then
  raise exception 'Documento ou versão não corresponde' using errcode='22023';
 end if;
 insert into neo_review_private.history(document_id,document_version,content_sha256,reviewer,finding,opinion)
 values(d.id,d.version,d.content_sha256,actor,p_finding,p_opinion) returning id into result_id;
 return result_id;
end $function$;

CREATE OR REPLACE FUNCTION neo_review_private.submit_json(p_source text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); clean jsonb; digest text; id uuid; reviewer_id uuid;
begin
 perform neo_review_private.assert_review_session();
 if actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 perform pg_advisory_xact_lock(642917127);
 if public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select user_id into reviewer_id from neo_review_private.responsible where singleton for share;
 if reviewer_id is null then raise exception 'Designe um responsável ativo pela revisão documental' using errcode='42501';end if;
 perform neo_review_private.assert_review_member(reviewer_id);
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
end $function$;

CREATE OR REPLACE FUNCTION neo_review_private.submit_opinion(p_id uuid, p_version bigint, p_hash text, p_finding text, p_opinion text, p_expected bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); reviewer_id uuid; d neo_review_private.documents%rowtype; latest bigint; result_id bigint;
begin
 perform neo_review_private.assert_review_session();
 if actor is null then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 -- Serialize private review designation changes; membership operations not verified.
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
end $function$;

CREATE OR REPLACE FUNCTION public.neo_private_review_read_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 VOLATILE
 SET search_path TO 'pg_catalog'
BEGIN ATOMIC
 SELECT neo_review_private.read_json(p_id) AS read_json;
END;

CREATE OR REPLACE FUNCTION public.neo_private_review_read_pdf(p_id uuid, p_version bigint)
 RETURNS jsonb
 LANGUAGE sql
 VOLATILE
 SET search_path TO 'pg_catalog'
BEGIN ATOMIC
 SELECT neo_review_private.read_pdf(p_id, p_version) AS read_pdf;
END;

-- Fail closed if a dormant function is already executable by any external role.
do $verify$
begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where ((n.nspname='neo_review_private' and p.proname in ('archive_pdf','read_pdf','submit_json','read_json','submit_opinion','record_finding','assert_review_member','assert_review_session'))
   or (n.nspname='public' and p.proname in ('neo_private_review_archive_pdf','neo_private_review_read_pdf','neo_private_review_submit_json','neo_private_review_read_json','neo_private_review_opinion')))
  and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))) then
  raise exception 'Unexpected grant on dormant document functions';
 end if;
end $verify$;
commit;
