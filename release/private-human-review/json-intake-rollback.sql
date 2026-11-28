-- Disable entry first if receipts must be retained. This rollback only removes an empty intake.
begin;
set local lock_timeout='5s';
lock table neo_review_private.documents,neo_review_private.json_intakes in access exclusive mode;
do $$
begin
 if exists(select 1 from neo_review_private.json_intakes) then
  raise exception 'Preserve os comprovantes privados antes do rollback';
 end if;
end $$;
drop trigger protect_json_document on neo_review_private.documents;
drop function neo_review_private.protect_json_document();
drop function public.neo_private_review_submit_json(text,jsonb),public.neo_private_review_read_json(uuid);
drop function neo_review_private.submit_json(text,jsonb),neo_review_private.read_json(uuid);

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

drop table neo_review_private.json_intakes;
commit;
