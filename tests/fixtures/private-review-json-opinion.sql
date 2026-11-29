\set ON_ERROR_STOP on
-- Disposable CI database only. Never execute against a remote project.
select current_database()='neo_review_ci' and :'neo_review_disposable'='1' as permitted \gset
\if :permitted
\else
do $$begin raise exception 'Disposable QA database required';end$$;
\endif
\ir private-review-postgres.sql
\ir ../../release/private-human-review/retention-candidate.sql
\ir ../../release/private-human-review/json-opinion-capabilities-candidate.sql
\ir ../../release/private-human-review/essential-json-mode-candidate.sql
-- Match the read guards verified in Production (without changing Production).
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
begin;
insert into auth.users values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into auth.sessions values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',null),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',null),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',null);
insert into neo_private.admin_members values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into neo_review_private.responsible(user_id) values ('10000000-0000-4000-8000-000000000001');
do $$begin
 if (select enabled from neo_review_private.retention_policy) then raise exception 'Retention unexpectedly active';end if;
 if has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute') then raise exception 'Unexpected grant';end if;
end$$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $$begin
 if public.neo_private_review_json_capabilities() is distinct from '{"read_json":false,"submit_json":false,"submit_opinion":false}'::jsonb then raise exception 'Dormant capability unexpectedly enabled';end if;
end$$;
reset role;
-- Verify that the exact activation candidate refuses missing approvals.
savepoint approval_gate;
\set ON_ERROR_STOP off
\ir ../../release/private-human-review/json-opinion-activation-candidate.sql
\set activation_error :SQLSTATE
\set ON_ERROR_STOP on
rollback to savepoint approval_gate;
select :'activation_error'='42501' as refused \gset
\if :refused
\else
do $$begin raise exception 'Activation should reject missing approval';end$$;
\endif
-- Synthetic evidence references only in disposable CI, never copied to Production.
update neo_review_private.retention_policy
 set approval_reference='30000000-0000-4000-8000-000000000010',
 manual_backup_reference='30000000-0000-4000-8000-000000000011'
 where singleton;
\ir ../../release/private-human-review/json-opinion-activation-candidate.sql
do $$begin
 if (select enabled or backup_procedure_reference is not null from neo_review_private.retention_policy) then raise exception 'Deletion or restore evidence unexpectedly activated';end if;
 if not has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute') then raise exception 'JSON activation failed';end if;
 if has_function_privilege('authenticated','public.neo_private_review_archive_pdf(uuid,bigint,text,text)','execute') then raise exception 'PDF unexpectedly enabled';end if;
end$$;
create temporary table result_test (id uuid,hash text,source text,history_id bigint);
grant select,insert,update on result_test to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","session_id":"20000000-0000-4000-8000-000000000002"}',true);
do $$begin
 if public.neo_private_review_json_capabilities() is distinct from '{"read_json":true,"submit_json":true,"submit_opinion":false}'::jsonb then raise exception 'Submitter capability mismatch';end if;
end$$;
do $test$
declare source text:=repeat('a',64); rows jsonb:='[{"id":"30000000-0000-4000-8000-000000000002","name":"Material fictício B","category":"Educação","description":"Exemplo","state":"existing","cost":"should not persist"},{"id":"30000000-0000-4000-8000-000000000001","name":"Material fictício A","category":"Educação","description":"Exemplo","state":"new","private_notes":"should not persist"}]'; result jsonb; again jsonb; saved jsonb; doc uuid; digest text;
begin
 begin perform public.neo_private_review_submit_json(source,rows||rows);raise exception 'Duplicate accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_submit_json('invalid',rows);raise exception 'Invalid source accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_submit_json(source,'{}');raise exception 'Non-array accepted';exception when invalid_parameter_value then null;end;
 result:=public.neo_private_review_submit_json(source,rows);
 doc:=(result->>'id')::uuid; digest:=result->>'hash';
 again:=public.neo_private_review_submit_json(source,jsonb_build_array(rows->1,rows->0));
 if again is distinct from result then raise exception 'Reordered duplicate generated a new receipt';end if;
 saved:=public.neo_private_review_read_json(doc);
 if saved->>'source_hash' is distinct from source or saved->>'hash' is distinct from digest or jsonb_array_length(saved->'rows')<>2 or (saved->'rows'->0) ? 'private_notes' or (saved->'rows'->1) ? 'cost' then raise exception 'Receipt projection invalid';end if;
 if encode(sha256(convert_to((saved->'rows')::text,'UTF8')),'hex') is distinct from digest then raise exception 'Receipt hash invalid';end if;
 if public.neo_private_review_register(null)->'rows'->0->>'kind' is distinct from 'json' then raise exception 'Register omitted JSON kind';end if;
 begin perform public.neo_private_review_opinion(doc,1,digest,'reviewed','Synthetic',0);raise exception 'Non-reviewer accepted';exception when insufficient_privilege then null;end;
 begin perform public.neo_private_review_read_pdf(doc,1);raise exception 'PDF unexpectedly enabled';exception when insufficient_privilege then null;end;
 begin perform 1 from neo_review_private.json_intakes;raise exception 'Direct table access accepted';exception when insufficient_privilege then null;end;
 insert into result_test values(doc,digest,source,null);
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $$begin
 if public.neo_private_review_json_capabilities() is distinct from '{"read_json":true,"submit_json":true,"submit_opinion":true}'::jsonb then raise exception 'Reviewer capability mismatch';end if;
end$$;
do $test$
declare d result_test%rowtype; p jsonb; h jsonb; last_id bigint;
begin
 select * into d from result_test;
 begin perform public.neo_private_review_opinion(d.id,2,d.hash,'reviewed','Synthetic',0);raise exception 'Stale version accepted';exception when invalid_parameter_value then null;end;
 begin perform public.neo_private_review_opinion(d.id,1,repeat('b',64),'reviewed','Synthetic',0);raise exception 'Wrong hash accepted';exception when invalid_parameter_value then null;end;
 p:=public.neo_private_review_opinion(d.id,1,d.hash,'needs_changes','Parecer fictício inicial',0);
 last_id:=(p->>'id')::bigint;
 begin perform public.neo_private_review_opinion(d.id,1,d.hash,'reviewed','Synthetic',0);raise exception 'Stale history accepted';exception when invalid_parameter_value then null;end;
 p:=public.neo_private_review_opinion(d.id,1,d.hash,'reviewed','Parecer fictício final',last_id);
 h:=public.neo_private_review_history(d.id,null);
 if jsonb_array_length(h->'rows')<>2 or h->'rows'->0->>'finding' is distinct from 'reviewed' or h->'rows'->1->>'finding' is distinct from 'needs_changes' then raise exception 'Opinion history invalid';end if;
 if public.neo_private_review_register(null)->'rows'->0->>'finding' is distinct from 'reviewed' then raise exception 'Register not updated';end if;
 update result_test set history_id=(p->>'id')::bigint;
end $test$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","session_id":"20000000-0000-4000-8000-000000000003"}',true);
do $test$
declare d result_test%rowtype;
begin
 select * into d from result_test;
 begin perform public.neo_private_review_read_json(d.id);raise exception 'Ordinary account read accepted';exception when insufficient_privilege then null;end;
 begin perform public.neo_private_review_history(d.id,null);raise exception 'Ordinary account history accepted';exception when insufficient_privilege then null;end;
end $test$;
reset role;
delete from auth.sessions where id='20000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $test$
declare d result_test%rowtype;
begin
 select * into d from result_test;
 begin perform public.neo_private_review_read_json(d.id);raise exception 'Revoked session read accepted';exception when insufficient_privilege then null;end;
 begin perform public.neo_private_review_opinion(d.id,1,d.hash,'withdrawn','Synthetic',d.history_id);raise exception 'Revoked session opinion accepted';exception when insufficient_privilege then null;end;
 begin perform public.neo_private_review_register(null);raise exception 'Revoked session register accepted';exception when insufficient_privilege then null;end;
end $test$;
reset role;
do $$begin
 if (select count(*) from neo_review_private.documents)<>1 or (select count(*) from neo_review_private.json_intakes)<>1 or (select count(*) from neo_review_private.history)<>2 or exists(select 1 from neo_review_private.document_files) then raise exception 'Unexpected persisted records';end if;
end$$;
\ir ../../release/private-human-review/json-opinion-suspend.sql
do $$begin
 if has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute') or has_function_privilege('authenticated','public.neo_private_review_read_json(uuid)','execute') or has_function_privilege('authenticated','public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint)','execute') then raise exception 'Suspension failed';end if;
 if (select count(*) from neo_review_private.documents)<>1 or (select count(*) from neo_review_private.history)<>2 or (select count(*) from neo_review_private.responsible)<>1 then raise exception 'Suspension changed records';end if;
end$$;
rollback;
do $$begin
 if exists(select 1 from neo_review_private.documents) or exists(select 1 from neo_review_private.history) or has_function_privilege('authenticated','public.neo_private_review_submit_json(text,jsonb)','execute') or has_function_privilege('authenticated','public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint)','execute') then raise exception 'Rollback did not restore dormancy';end if;
end$$;
\echo PASS: JSON, opinions, role enforcement, integrity and rollback
