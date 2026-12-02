-- Replace final COMMIT of candidate with this fixture; always rollback.

-- Synthetic transaction, no persisted data.
insert into auth.users(id) values ('a9024000-0000-4000-8000-000000000001');
insert into neo_private.admin_members(user_id) values ('a9024000-0000-4000-8000-000000000001');
insert into neo_private.connect_ai_connections(id,owner_id,client_id,label,scopes) values
 ('a9024000-0000-4000-8000-000000000011','a9024000-0000-4000-8000-000000000001','fixture-batch','Fixture',array['campaigns:read','campaigns:drafts']),
 ('a9024000-0000-4000-8000-000000000012','a9024000-0000-4000-8000-000000000001','fixture-preview','Fixture',array['campaigns:read']);
insert into neo_private.connect_ai_sessions(connection_id,iv,ciphertext,expires_at) select id,'fixture','fixture',now()+interval '10 minutes' from neo_private.connect_ai_connections where id in ('a9024000-0000-4000-8000-000000000011','a9024000-0000-4000-8000-000000000012');
update neo_private.connect_ai_environment set app_drafts_enabled=true,text_batch_enabled=true,recurrence_preview_enabled=true where project_ref='cpslafpzjtbpmoxxysaa';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a9024000-0000-4000-8000-000000000001","role":"authenticated","iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}',true);
do $test$
declare c uuid:='a9024000-0000-4000-8000-000000000011'; ro uuid:='a9024000-0000-4000-8000-000000000012'; ch text; a uuid; p uuid; i integer; r jsonb; items jsonb; d jsonb; req jsonb; day date:=(now() at time zone 'America/Sao_Paulo')::date+1; rule jsonb; ids uuid[]:='{}';
begin
 foreach ch in array array['app','whatsapp'] loop
  r:=case when ch='app' then public.neo_connect_ai_app_text_draft_v1(c,'create',jsonb_build_object('title','Fixture batch App','request_id',gen_random_uuid()))
   else public.neo_connect_ai_text_draft_v1(c,'create',jsonb_build_object('title','Fixture batch WA','request_id',gen_random_uuid())) end;
  a:=(r->>'campaign_id')::uuid;ids:=array_append(ids,a);items:='[]'::jsonb;
  for i in 1..6 loop
   d:=jsonb_build_object('title','Fixture '||i,'groups','[]'::jsonb,'audience','all','planned_local','','timezone','America/Sao_Paulo','blocks',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type','text','text','Synthetic text '||i)));
   items:=items||jsonb_build_array(jsonb_build_object('publication_id',gen_random_uuid(),'request_id',gen_random_uuid(),'revision',0,'draft',d));
  end loop;
  req:=jsonb_build_object('channel',ch,'campaign_id',a,'items',items);
  begin perform public.neo_connect_ai_text_batch_v1(ro,req);raise exception 'read only accepted';exception when insufficient_privilege then null;end;
  begin perform public.neo_connect_ai_text_batch_v1(c,req||jsonb_build_object('items',items||jsonb_build_array(items->0)));raise exception 'seven accepted';exception when invalid_parameter_value then null;end;
  begin perform public.neo_connect_ai_text_batch_v1(c,req||jsonb_build_object('items',jsonb_build_array(items->0,items->0)));raise exception 'duplicate accepted';exception when invalid_parameter_value then null;end;
  -- Last payload invalid: first native write must be rolled back.
  begin perform public.neo_connect_ai_text_batch_v1(c,req||jsonb_build_object('items',jsonb_set(items,'{5,draft,planned_local}','"2099-01-01T10:00"')));raise exception 'invalid last item accepted';exception when invalid_parameter_value then null;end;
  r:=public.neo_connect_ai_text_batch_v1(c,req);
  if jsonb_array_length(r->'results')<>6 then raise exception 'batch count';end if;
  r:=public.neo_connect_ai_text_batch_v1(c,req);
  if jsonb_array_length(r->'results')<>6 or exists(select 1 from jsonb_array_elements(r->'results') x where x->>'revision'<>'1') then raise exception 'batch replay failed';end if;
  p:=(items->0->>'publication_id')::uuid;
  rule:=jsonb_build_object('start',day,'end',day+2,'frequency','daily','times',jsonb_build_array('09:00','17:00'),'days','[]'::jsonb,'count',5);
  r:=public.neo_connect_ai_recurrence_preview_v1(ro,jsonb_build_object('channel',ch,'campaign_id',a,'publication_id',p,'source_revision',1,'rule',rule));
  if r->'preview_only' is distinct from 'true'::jsonb or r->'dates' is distinct from jsonb_build_array(day::text||'T09:00',day::text||'T17:00',(day+1)::text||'T09:00',(day+1)::text||'T17:00',(day+2)::text||'T09:00') then raise exception 'preview mismatch';end if;
  begin perform public.neo_connect_ai_recurrence_preview_v1(ro,jsonb_build_object('channel',ch,'campaign_id',a,'publication_id',p,'source_revision',2,'rule',rule));raise exception 'stale source accepted';exception when serialization_failure then null;end;
 end loop;
 perform set_config('neo.fixture_batch_ids',to_jsonb(ids)::text,true);
end $test$;
reset role;
do $test$ declare ids uuid[]; begin
 select array_agg(x::uuid) into ids from jsonb_array_elements_text(current_setting('neo.fixture_batch_ids')::jsonb)x;
 if (select count(*) from neo_private.campaign_editor_versions where source_id=any(ids))<>12
 or exists(select 1 from neo_private.campaign_editor_versions where source_id=any(ids) and revision<>1)
 or exists(select 1 from neo_private.campaigns where (id=any(ids) or id in(select campaign_id from neo_private.campaign_editor_versions where source_id=any(ids))) and (status<>'draft' or popup_enabled or push_requested or whatsapp_enabled))
 or exists(select 1 from neo_private.campaign_dispatch_batch b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 or exists(select 1 from neo_private.campaign_wa_rich_batches b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 or exists(select 1 from neo_private.campaign_app_official_batches b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 or exists(select 1 from neo_private.campaign_weekly_series where campaign_id=any(ids))
 then raise exception 'unexpected revisions or delivery';end if;
end $test$;
select 'Both channels: six-item atomic batch, replay, invalid input, read-only denial, five-date preview and no dispatch passed' result;
rollback;