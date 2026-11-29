-- Candidate: essential JSON only; manual backup confirmation is not a restore test.
begin;
alter table neo_review_private.retention_policy add column manual_backup_reference uuid;
create or replace function neo_review_private.json_opinion_capabilities()
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); assigned uuid; approved boolean;
begin
 perform neo_review_private.assert_review_session();
 select user_id into assigned from neo_review_private.responsible where singleton;
 select approval_reference is not null and not enabled and (backup_procedure_reference is not null or manual_backup_reference is not null) into approved
 from neo_review_private.retention_policy where singleton;
 return jsonb_build_object(
 'read_json',coalesce(approved,false) and has_function_privilege('authenticated','public.neo_private_review_read_json(uuid)','execute') and has_function_privilege('authenticated','neo_review_private.read_json(uuid)','execute'),
 'submit_json',coalesce(approved,false) and assigned is not null and has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute') and has_function_privilege('authenticated','neo_review_private.submit_json(text,jsonb)','execute'),
 'submit_opinion',coalesce(approved,false) and assigned is not distinct from actor and assigned is not null and has_function_privilege('authenticated','public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint)','execute') and has_function_privilege('authenticated','neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint)','execute')
 );
end $$;
commit;
