-- Read-only status for the private documentary audit; no catalogue permissions.
begin;
create function neo_review_private.audit_status()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); reviewer_id uuid;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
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
end $$;
revoke all on function neo_review_private.audit_status() from public,anon,authenticated,service_role;
grant execute on function neo_review_private.audit_status() to authenticated;
create function public.neo_private_review_status()
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.audit_status();
end;
revoke all on function public.neo_private_review_status() from public,anon,authenticated,service_role;
grant execute on function public.neo_private_review_status() to authenticated;
commit;
