-- Candidate, not applied to Production.
-- Essential JSON-only release: retention approved, deletion disabled and documented
-- manual backup or verified recovery. PDF/purge remain locked.
-- The UUID references are evidence pointers, not proof by themselves.
-- Single atomic statement; can be included in a larger transaction.
do $activate$
declare reviewer uuid; guarded integer; signature text;
begin
 perform pg_advisory_xact_lock(642917127);
 perform pg_advisory_xact_lock(642917128);
 perform 1 from neo_review_private.retention_policy
  where singleton and approval_reference is not null and not enabled and (backup_procedure_reference is not null or manual_backup_reference is not null)
  for share;
 if not found then raise exception 'Retenção ou backup manual ainda não confirmados' using errcode='42501';end if;
 select user_id into reviewer from neo_review_private.responsible where singleton for share;
 if reviewer is null then raise exception 'Responsável não designado' using errcode='42501';end if;
 perform neo_review_private.assert_review_member(reviewer);
 select count(*) into guarded from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='neo_review_private'
  and p.proname in ('submit_json','read_json','submit_opinion','record_finding')
  and p.prosrc like '%assert_review_session()%';
 if guarded<>4 then raise exception 'Proteção documental incompleta';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='neo_review_private' and c.relkind='r'
  and (not c.relrowsecurity or has_table_privilege('authenticated',c.oid,'select,insert,update,delete') or has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('service_role',c.oid,'select,insert,update,delete'))) then
  raise exception 'Acesso direto às tabelas privadas';
 end if;
 -- No PDF, direct record_finding, purge, or anonymous/service-role grants.
 foreach signature in array array[
  'public.neo_private_review_archive_pdf(uuid,bigint,text,text)',
  'public.neo_private_review_read_pdf(uuid,bigint)',
  'neo_review_private.archive_pdf(uuid,bigint,text,text)',
  'neo_review_private.read_pdf(uuid,bigint)',
  'neo_review_private.record_finding(uuid,bigint,text,text,text)',
  'neo_review_private.retention_purge(uuid,bigint,text,uuid,uuid)'
 ] loop
  if has_function_privilege('authenticated',signature,'execute') or has_function_privilege('anon',signature,'execute') or has_function_privilege('service_role',signature,'execute') then raise exception 'Permissão fora do escopo';end if;
 end loop;
 foreach signature in array array[
  'public.neo_private_review_submit_json(text,jsonb)',
  'public.neo_private_review_read_json(uuid)',
  'public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint)',
  'neo_review_private.submit_json(text,jsonb)',
  'neo_review_private.read_json(uuid)',
  'neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint)'
 ] loop
  if has_function_privilege('anon',signature,'execute') or has_function_privilege('service_role',signature,'execute') then raise exception 'Permissão externa inesperada';end if;
 end loop;
 grant execute on function public.neo_private_review_submit_json(text,jsonb),public.neo_private_review_read_json(uuid),public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint),neo_review_private.submit_json(text,jsonb),neo_review_private.read_json(uuid),neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint) to authenticated;
end $activate$;
