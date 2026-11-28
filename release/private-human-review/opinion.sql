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
