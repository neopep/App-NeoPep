\set ON_ERROR_STOP on
-- Synthetic SQL contract test only: no real scanner result or production credentials.
select current_database()='neo_review_ci' and :'neo_review_disposable'='1' as permitted \gset
\if :permitted
\else
do $$begin raise exception 'Disposable QA database required';end$$;
\endif
\ir private-review-postgres.sql
\ir ../../release/private-human-review/retention-candidate.sql
\ir ../../release/private-human-review/pdf-archive-validated-candidate.sql
begin;
insert into auth.users values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into auth.sessions values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',null);
insert into neo_private.admin_members values ('10000000-0000-4000-8000-000000000001');
insert into neo_review_private.responsible(user_id) values ('10000000-0000-4000-8000-000000000001');
do $$begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','neo_review_private') and p.proname in ('archive_validated_pdf','neo_private_review_archive_validated_pdf','archive_pdf','neo_private_review_archive_pdf') and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'Unexpected grant';end if;
end$$;
-- Test only: service role permitted to call the new wrapper, never the old one.
grant execute on function public.neo_private_review_archive_validated_pdf(uuid,uuid,uuid,uuid,bigint,text,text,jsonb,jsonb),neo_review_private.archive_validated_pdf(uuid,uuid,uuid,uuid,bigint,text,text,jsonb,jsonb) to service_role;
create temporary table qa_pdf(bytes text,structure jsonb,scan jsonb);
insert into qa_pdf
 select encode(b,'base64'),jsonb_build_object('ok',true,'profile','private-review-pdf-preflight-v1','sha256',encode(sha256(b),'hex'),'bytes',octet_length(b),'pages',1),jsonb_build_object('profile','private-review-malware-v1','clean',true,'signatures_current',true,'sha256',encode(sha256(b),'hex'))
 from (select convert_to('%PDF-1.4 synthetic fixture only','UTF8') b) s;
grant select on qa_pdf to service_role,authenticated;
set local role service_role;
do $test$
declare q qa_pdf%rowtype;
begin
 select * into q from qa_pdf;
 begin
  perform public.neo_private_review_archive_validated_pdf('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',null,0,'Teste',q.bytes,q.structure,q.scan);
  raise exception 'Missing approval accepted';
 exception when insufficient_privilege then null;end;
end $test$;
reset role;
update neo_review_private.retention_policy set approval_reference='40000000-0000-4000-8000-000000000001',backup_procedure_reference='40000000-0000-4000-8000-000000000002' where singleton;
set local role authenticated;
do $test$
declare q qa_pdf%rowtype;
begin
 select * into q from qa_pdf;
 begin
  perform public.neo_private_review_archive_validated_pdf('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',null,0,'Teste',q.bytes,q.structure,q.scan);
  raise exception 'Client call accepted';
 exception when insufficient_privilege then null;end;
end $test$;
reset role;
insert into neo_review_private.documents(id,title,content_sha256) values ('50000000-0000-4000-8000-000000000001','JSON fictício',encode(sha256(convert_to('[]','UTF8')),'hex'));
insert into neo_review_private.json_intakes(document_id,source_sha256,receipt,receipt_sha256) values ('50000000-0000-4000-8000-000000000001',repeat('a',64),'[]',encode(sha256(convert_to('[]','UTF8')),'hex'));
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $test$
declare q qa_pdf%rowtype; actor uuid:='10000000-0000-4000-8000-000000000001'; sid uuid:='20000000-0000-4000-8000-000000000001'; req uuid:='30000000-0000-4000-8000-000000000001'; first jsonb; again jsonb;
begin
 select * into q from qa_pdf;
 begin perform public.neo_private_review_archive_validated_pdf(actor,'20000000-0000-4000-8000-000000000002',req,null,0,'Teste',q.bytes,q.structure,q.scan);raise exception 'Invalid session accepted';exception when insufficient_privilege then null;end;
 begin perform public.neo_private_review_archive_validated_pdf(actor,sid,req,null,0,'Teste',q.bytes,q.structure,q.scan||'{"clean":false}');raise exception 'Rejected scan accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_archive_validated_pdf(actor,sid,req,null,0,'Teste',q.bytes,q.structure||jsonb_build_object('sha256',repeat('0',64)),q.scan);raise exception 'Wrong hash accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_archive_validated_pdf(actor,sid,req,'50000000-0000-4000-8000-000000000001',1,'Teste',q.bytes,q.structure,q.scan);raise exception 'JSON conversion accepted';exception when invalid_parameter_value then null;end;
 first:=public.neo_private_review_archive_validated_pdf(actor,sid,req,null,0,'Teste',q.bytes,q.structure,q.scan);
 again:=public.neo_private_review_archive_validated_pdf(actor,sid,req,null,0,'Teste',q.bytes,q.structure,q.scan);
 if first is distinct from again or first->>'hash' is distinct from q.structure->>'sha256' or first->>'version' is distinct from '1' then raise exception 'Idempotency or receipt mismatch';end if;
 if current_setting('request.jwt.claims',true) is distinct from '{"role":"service_role"}' then raise exception 'Claims leaked';end if;
 begin perform public.neo_private_review_archive_validated_pdf(actor,sid,req,null,0,'Different title',q.bytes,q.structure,q.scan);raise exception 'Request reuse accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_archive_pdf(null,0,'Teste',q.bytes);raise exception 'Old endpoint accepted';exception when insufficient_privilege then null;end;
end $test$;
reset role;
do $$begin
 if (select count(*) from neo_review_private.documents)<>2 or (select count(*) from neo_review_private.json_intakes)<>1 or (select count(*) from neo_review_private.document_files)<>1 or (select count(*) from neo_review_private.pdf_archive_requests)<>1 then raise exception 'Unexpected archive count';end if;
end$$;
rollback;
do $$begin
 if exists(select 1 from neo_review_private.documents) or exists(select 1 from neo_review_private.pdf_archive_requests) or has_function_privilege('service_role','public.neo_private_review_archive_validated_pdf(uuid,uuid,uuid,uuid,bigint,text,text,jsonb,jsonb)','execute') then raise exception 'Rollback did not restore dormancy';end if;
end$$;
\echo PASS: trusted archive SQL contract with synthetic reports, no persistent data or grants
