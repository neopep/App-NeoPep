-- Append to candidate before final COMMIT; always rollback.

insert into auth.users(id) values ('a9023000-0000-4000-8000-000000000001');
insert into neo_private.admin_members(user_id) values ('a9023000-0000-4000-8000-000000000001');
insert into neo_private.connect_ai_connections(id,owner_id,client_id,label,scopes) values ('a9023000-0000-4000-8000-000000000011','a9023000-0000-4000-8000-000000000001','fixture-copy','Fixture',array['campaigns:read','campaigns:drafts']);
insert into neo_private.connect_ai_sessions(connection_id,iv,ciphertext,expires_at) values ('a9023000-0000-4000-8000-000000000011','fixture','fixture',now()+interval '10 minutes');
update neo_private.connect_ai_environment set app_drafts_enabled=true,copy_text_enabled=true where project_ref='cpslafpzjtbpmoxxysaa';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a9023000-0000-4000-8000-000000000001","role":"authenticated","iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}',true);
do $test$
declare c uuid:='a9023000-0000-4000-8000-000000000011';a uuid;w uuid;a2 uuid;r jsonb;d jsonb;req jsonb;
begin
 r:=public.neo_connect_ai_app_text_draft_v1(c,'create',jsonb_build_object('title','Fixture copy','request_id',gen_random_uuid()));
 a:=(r->>'campaign_id')::uuid;
 d:='{"title":"Fixture post","groups":[],"planned_local":"","timezone":"America/Sao_Paulo","audience":"all","blocks":[{"id":"a9023000-0000-4000-8000-000000000041","type":"text","text":"Synthetic content"}]}'::jsonb;
 perform public.neo_connect_ai_app_text_draft_v1(c,'save',jsonb_build_object('campaign_id',a,'publication_id','a9023000-0000-4000-8000-000000000021','request_id',gen_random_uuid(),'revision',0,'draft',d));
 req:=jsonb_build_object('campaign_id',a,'channel','app','request_id','a9023000-0000-4000-8000-000000000031','confirmed',true);
 begin perform public.neo_connect_ai_copy_text_v1(c,req||'{"confirmed":false}'::jsonb);raise exception 'unconfirmed copy accepted';exception when invalid_parameter_value then null;end;
 r:=public.neo_connect_ai_copy_text_v1(c,req);w:=(r->>'campaign_id')::uuid;
 if w is null or r->>'channel'<>'whatsapp' or r->>'publications'<>'1' then raise exception 'App to WhatsApp copy failed';end if;
 r:=public.neo_connect_ai_copy_text_v1(c,req);
 if r->>'campaign_id' is distinct from w::text or r->'reused' is distinct from 'true'::jsonb then raise exception 'copy replay failed';end if;
 begin perform public.neo_connect_ai_copy_text_v1(c,req||jsonb_build_object('channel','whatsapp','campaign_id',w));raise exception 'copy collision accepted';exception when unique_violation then null;end;
 r:=public.neo_connect_ai_copy_text_v1(c,jsonb_build_object('campaign_id',w,'channel','whatsapp','request_id',gen_random_uuid(),'confirmed',true));
 a2:=(r->>'campaign_id')::uuid;
 if a2 is null or r->>'channel'<>'app' or r->>'publications'<>'1' then raise exception 'WhatsApp to App copy failed';end if;
 perform set_config('neo.fixture_copy_ids',jsonb_build_array(a,w,a2)::text,true);
end $test$;
reset role;
do $test$ declare ids uuid[]; begin
 select array_agg(x::uuid) into ids from jsonb_array_elements_text(current_setting('neo.fixture_copy_ids')::jsonb)x;
 if (select count(*) from neo_private.campaign_editor_versions where source_id=any(ids))<>3
 or exists(select 1 from neo_private.campaign_editor_versions where source_id=any(ids) and draft->'blocks'->0->>'text' is distinct from 'Synthetic content')
 or exists(select 1 from neo_private.campaigns where (id=any(ids) or id in(select campaign_id from neo_private.campaign_editor_versions where source_id=any(ids))) and (status<>'draft' or popup_enabled or push_requested or whatsapp_enabled))
 or exists(select 1 from neo_private.campaign_dispatch_batch b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 or exists(select 1 from neo_private.campaign_wa_rich_batches b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 or exists(select 1 from neo_private.campaign_app_official_batches b join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id where v.source_id=any(ids))
 then raise exception 'copy changed text or created delivery';end if;
end $test$;
select 'Bidirectional native text copy, replay, confirmation, collision and no delivery passed' result;
rollback;