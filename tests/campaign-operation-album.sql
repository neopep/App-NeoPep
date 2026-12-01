-- Disposable native queue fixture. The installed Teste album publisher and device
-- diagnostics are not distributed in this migration chain. Model the verified
-- album_items ABI; use the production caption fold and native Central wrapper.
alter table neo_private.campaign_wa_rich_messages add column album_items jsonb;
alter table neo_private.campaign_wa_rich_messages drop constraint campaign_wa_rich_messages_kind_check,
 add constraint campaign_wa_rich_messages_kind_check check(kind in ('text','image','link','product','document','community','file','album'));
do $$
declare d text:=pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure);
 editor text:=pg_get_functiondef('public.neo_campaign_editor_v1(text,jsonb)'::regprocedure);
begin
 assert position('''layout'',''media_path'']' in editor)>0;
 execute replace(editor,'''layout'',''media_path'']','''layout'',''media_path'',''album_id'']');
 execute replace(replace(replace(replace(d,
  ' image_path text;',' image_path text; album jsonb; seen text[]:=''{}'';'),
  'if p_action=''diagnostics'' then','if p_action=''diagnostics'' and current_setting(''fixture.album_ready'',true)=''on'' then return ''{"album_ready":true}''; end if; if p_action=''diagnostics'' then'),
  'for bl in select value from jsonb_array_elements(v.draft->''blocks'') loop',
  'for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->''blocks'')) loop'),
  '  n:=n+1;kind:=',$fixture$
    if bl ? 'album_id' then
     if (bl->>'album_id')=any(seen) then continue;end if;
     seen:=array_append(seen,bl->>'album_id');
     select jsonb_agg(jsonb_build_object('media_path',b->>'media_path','text',b->>'text') order by ordinal)
      into album from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks'))
      with ordinality as x(b,ordinal) where b->>'album_id'=bl->>'album_id';
     n:=n+1;
     insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,album_items)
      values(req,actor,n,t.connection_id,t.group_jid,due,'album','',
       case when current_setting('fixture.album_bad_queue',true)='on' then '[]'::jsonb else album end);
     continue;
    end if;
  n:=n+1;kind:=$fixture$);
end $$;

do $$
declare
 actor uuid:='00000000-0000-0000-0000-000000000001';
 session_id uuid:=gen_random_uuid();
 publication constant uuid:='a0000000-0000-0000-0000-000000001784';
 album_id uuid:=gen_random_uuid();
 text_publication constant uuid:='00000000-0000-0000-0000-000000001783';
 queued_count integer;
 receipt_count integer;
 automated_queue jsonb;
 manual_queue jsonb;
 comparison_batch uuid;
 ticket uuid;
 block_id uuid;
 path text;
 paths text[]:='{}';
 blocks jsonb:='[]'::jsonb;
 args jsonb;
 draft jsonb;
 preview jsonb;
 claim jsonb;
 result jsonb;
 enqueued jsonb;
 placement text;
 revision integer:=0;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 insert into auth.sessions(id,user_id) values(session_id,actor);
 perform set_config('request.jwt.claims',jsonb_build_object(
  'iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1','session_id',session_id,'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint-10)))::text,true);
 args:=public.neo_campaign_central_v1('create',jsonb_build_object('title','Álbum isolado','request_id',gen_random_uuid()))
   ||jsonb_build_object('publication_id',publication);
 for i in 1..2 loop
  ticket:=gen_random_uuid();
  block_id:=ticket;
  path:=actor::text||'/'||ticket::text||'.jpg';
  paths:=array_append(paths,path);
  insert into storage.objects(id,name,bucket_id,metadata,version)
   values(gen_random_uuid(),path,'neo-campaign-images','{"size":1048576,"mimetype":"image/jpeg"}','approved');
  insert into neo_private.connect_ai_media_tickets
   values(ticket,actor,'whatsapp',(args->>'campaign_id')::uuid,publication,block_id,0,'stored',repeat('a',64),'approved','image/jpeg',1048576);
  blocks:=blocks||jsonb_build_array(jsonb_build_object('id',block_id,'type','image','text','Foto '||i,
   'album_id',album_id,'media_path',path));
 end loop;
 draft:=jsonb_build_object('title','Álbum isolado','groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),
  'timezone','America/Sao_Paulo','audience','all',
  'planned_local',to_char((now()+interval '4 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'));
 foreach placement in array array['01432001','01432002','01421000'] loop
  perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',revision,
   'draft',draft||jsonb_build_object('blocks',blocks||jsonb_build_array(jsonb_build_object(
    'id',placement||'-0000-0000-0000-000000000000','type','text','text','Geral')))));
  revision:=revision+1;
  perform set_config('fixture.album_ready','off',true);
  begin
   perform public.neo_campaign_operation_browser_v1('preview',args||jsonb_build_object('action',case when placement='01421000' then 'schedule' else 'publish' end));
   raise exception 'unavailable album accepted';
  exception when sqlstate '55000' then assert sqlerrm='campaign_operation_album_unavailable';end;
  perform set_config('fixture.album_ready','on',true);
  preview:=public.neo_campaign_operation_browser_v1('preview',args||jsonb_build_object('action',case when placement='01421000' then 'schedule' else 'publish' end));
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  begin
   perform set_config('fixture.album_bad_queue','on',true);
   perform public.neo_campaign_operation_browser_v1('confirm',claim);
   raise exception 'native album composition drift accepted';
  exception when serialization_failure then assert sqlerrm='campaign_operation_album_queue_changed';end;
  begin
   result:=public.neo_campaign_operation_browser_v1('confirm',claim);
   select album_items into strict enqueued from neo_private.campaign_wa_rich_messages
    where batch_id=(result->>'batch_id')::uuid and kind='album';
   assert enqueued->0->>'media_path'=paths[1] and enqueued->1->>'media_path'=paths[2];
   assert enqueued->0->>'text'=case when placement='01432001' then E'Foto 1\n\nGeral' else 'Foto 1' end;
   assert enqueued->1->>'text'=case when placement='01432002' then E'Foto 2\n\nGeral' else 'Foto 2' end;
   assert (preview->'messages'->>0) like ('%'||(enqueued->0->>'text'));
   assert (preview->'messages'->>1) like ('%'||(enqueued->1->>'text'));
   assert exists(select 1 from neo_private.campaign_wa_rich_messages
    where batch_id=(result->>'batch_id')::uuid and kind='text' and sequence=2 and body='Geral')=(placement='01421000');
   -- Record the post-commit risk: the existing queue holds paths, not versions.
   update storage.objects set version='substituida' where name=paths[1];
   assert exists(select 1 from storage.objects where name=enqueued->0->>'media_path' and version='substituida');
   delete from storage.objects where name=paths[1];
   assert not exists(select 1 from storage.objects where name=enqueued->0->>'media_path');
   assert exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=(result->>'batch_id')::uuid and kind='album');
   raise sqlstate 'Z0015';
  exception when sqlstate 'Z0015' then null;end;
 end loop;
 -- The text publication is first in native lock order. A later mismatch
 -- must undo even its successful native schedule and the collective TOTP.
 assert text_publication<publication;
 perform public.neo_campaign_central_v1('save',args||jsonb_build_object(
  'publication_id',text_publication,'request_id',gen_random_uuid(),'revision',0,
  'draft',draft||'{"blocks":[{"type":"text","text":"Primeira publicação"}]}'));
 preview:=public.neo_campaign_operation_browser_v1('preview',(args-'publication_id')||
  jsonb_build_object('action','schedule_batch','publication_ids',jsonb_build_array(publication,text_publication)));
 claim:=jsonb_build_object('id',preview->'id');
 perform pg_temp.test_arm_campaign(claim);
 update neo_private.connect_campaign_operation_gate set media_execution_verified=false where singleton;
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'batch bypassed media execution guard';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_execution_unverified';end;
 update neo_private.connect_campaign_operation_gate set media_execution_verified=true where singleton;
 select count(*) into queued_count from neo_private.campaign_wa_rich_batches;
 select count(*) into receipt_count from neo_private.connect_campaign_operation_confirmations;
 begin
  perform set_config('fixture.album_bad_queue','on',true);
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'batch album composition drift accepted';
 exception when serialization_failure then assert sqlerrm='campaign_operation_album_queue_changed';end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=queued_count;
 assert (select count(*) from neo_private.connect_campaign_operation_confirmations)=receipt_count;
 assert (select p.confirmed_totp_at is null and p.result is null from neo_private.connect_campaign_operation_previews p where p.id=(claim->>'id')::uuid);
 begin
  result:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert jsonb_array_length(result->'publications')=2;
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=queued_count+2;
  assert (select count(*) from neo_private.connect_campaign_operation_confirmations)=receipt_count+1;
  select (item->>'batch_id')::uuid into strict comparison_batch
   from jsonb_array_elements(result->'publications') item where item->>'publication_id'=publication::text;
  select jsonb_agg(to_jsonb(m)-array['id','batch_id'] order by m.sequence) into automated_queue
   from neo_private.campaign_wa_rich_messages m where m.batch_id=comparison_batch;
  raise sqlstate 'Z0016';
 exception when sqlstate 'Z0016' then null;end;
 -- Compare the AI approval with the manual editor's native schedule call against
 -- the same fixture, excluding generated identities from the queue projection.
 begin
  result:=public.neo_campaign_central_v1('schedule',args||jsonb_build_object(
   'request_id',gen_random_uuid(),'revision',revision,'local_time',draft->'planned_local','confirmed',true));
  select jsonb_agg(to_jsonb(m)-array['id','batch_id'] order by m.sequence) into manual_queue
   from neo_private.campaign_wa_rich_messages m where m.batch_id=(result->>'batch_id')::uuid;
  assert manual_queue is not null and manual_queue=automated_queue;
  raise sqlstate 'Z0017';
 exception when sqlstate 'Z0017' then null;end;
end $$;
