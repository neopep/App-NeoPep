-- Read-only private review activation. Requires installed private review schema.
-- Do not enable archive, opinion, assignment or intake through this script.
begin;
set local lock_timeout='5s';
CREATE OR REPLACE FUNCTION neo_review_private.audit_history(p_id uuid, p_before bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or public.neo_admin_access() is distinct from true or not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>statement_timestamp())) then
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
end $function$;
CREATE OR REPLACE FUNCTION neo_review_private.audit_register(p_before uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or public.neo_admin_access() is distinct from true or not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>statement_timestamp())) then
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
end $function$;
CREATE OR REPLACE FUNCTION neo_review_private.audit_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); reviewer_id uuid;
begin
 if actor is null or public.neo_admin_access() is distinct from true or not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>statement_timestamp())) then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select user_id into reviewer_id from neo_review_private.responsible where singleton;
 return jsonb_build_object(
  'designated', reviewer_id is not null,
  'current_reviewer', coalesce(reviewer_id=actor,false),
  'documents', (select count(*) from neo_review_private.documents),
  'pending', (select count(*) from neo_review_private.documents d where not exists
   (select 1 from neo_review_private.history h where h.document_id=d.id and h.document_version=d.version and h.content_sha256=d.content_sha256)),
  'findings', (select count(*) from neo_review_private.history)
 );
end $function$;
grant execute on function neo_review_private.audit_status(),neo_review_private.audit_register(uuid),neo_review_private.audit_history(uuid,bigint) to authenticated;
grant execute on function public.neo_private_review_status(),public.neo_private_review_register(uuid),public.neo_private_review_history(uuid,bigint) to authenticated;
commit;
