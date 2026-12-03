-- Disposable Storage and validated-upload receipt metadata. No object bytes or sends.
alter table storage.objects add column version text, add column metadata jsonb;
create table neo_private.connect_ai_media_tickets(
 id uuid primary key,owner_id uuid,channel text,campaign_id uuid,publication_id uuid,
 block_id uuid,revision integer,state text,sha256 text,storage_version text,mime text,size_bytes integer
);
do $$
declare
 actor uuid:='00000000-0000-0000-0000-000000000001';
 ticket uuid:=gen_random_uuid();
 publication uuid:=gen_random_uuid();
 block_id uuid:=gen_random_uuid();
 path text:=actor::text||'/'||ticket::text||'.jpg';
 args jsonb;
 draft jsonb;
 preview jsonb;
 claim jsonb;
 result jsonb;
 queue_count bigint;
 action_name text;
 wall text:=to_char((now()+interval '2 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 session_id uuid:=gen_random_uuid();
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 insert into auth.sessions(id,user_id) values(session_id,actor);
 perform set_config('request.jwt.claims',jsonb_build_object(
  'iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1','session_id',session_id,'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint-10)))::text,true);
 args:=public.neo_campaign_central_v1('create',jsonb_build_object('title','JPEG isolado','request_id',gen_random_uuid()))
   ||jsonb_build_object('publication_id',publication);
 insert into storage.objects(id,name,bucket_id,metadata,version)
 values(gen_random_uuid(),path,'neo-campaign-images','{"size":100,"mimetype":"image/jpeg"}','validated');
 draft:=jsonb_build_object('planned_local',wall,'title','JPEG isolado','groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),
  'timezone','America/Sao_Paulo','audience','all','blocks',jsonb_build_array(
  jsonb_build_object('id',block_id,'type','image','text','Legenda','media_path',path),
  jsonb_build_object('type','link','text','Ver material','url','https://example.com/a')));
 perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',draft));
 args:=args||'{"action":"publish"}';
 begin
  perform public.neo_campaign_operation_browser_v1('preview',args);
  raise exception 'missing receipt accepted';
 exception when sqlstate '55000' then
  assert sqlerrm='campaign_operation_media_unavailable';
 end;
 insert into neo_private.connect_ai_media_tickets
 values(ticket,actor,'whatsapp',(args->>'campaign_id')::uuid,publication,block_id,0,'stored',
  repeat('a',64),'validated','image/jpeg',100);
 preview:=public.neo_campaign_operation_browser_v1('preview',args);
 assert (preview->'messages'->>0) like '%Legenda';
 assert preview->'messages'->>1='Ver material https://example.com/a';
 claim:=jsonb_build_object('id',preview->'id');
 perform pg_temp.test_arm_campaign(claim);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'unverified media execution was accepted';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_execution_unverified';end;
 update neo_private.connect_campaign_operation_gate set media_execution_verified=true where singleton;

 begin
  update storage.objects set version='replaced' where name=path;
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'replaced storage version accepted';
 exception when sqlstate '55000' then
  assert sqlerrm='campaign_operation_media_unavailable';
 end;
 foreach action_name in array array['publish','schedule'] loop
  begin
   if action_name='schedule' then
    preview:=public.neo_campaign_operation_browser_v1('preview',args||jsonb_build_object('action',action_name));
    assert preview->>'planned_local'=wall;
    claim:=jsonb_build_object('id',preview->'id');
    perform pg_temp.test_arm_campaign(claim);
   end if;
   assert public.neo_campaign_operation_browser_v1('status',claim)->>'state'='pending';
   assert not exists(select 1 from neo_private.campaign_wa_rich_messages where media_path=path);
   result:=public.neo_campaign_operation_browser_v1('confirm',claim);
   assert result->>'state'='registered';
   select count(*) into queue_count from neo_private.campaign_wa_rich_messages;
   -- Recover a committed result when the first confirmation response was lost.
   assert public.neo_campaign_operation_browser_v1('status',claim)=result;
   assert public.neo_campaign_operation_browser_v1('confirm',claim)=result;
   assert (select count(*) from neo_private.campaign_wa_rich_messages)=queue_count;
   assert exists(select 1 from neo_private.campaign_wa_rich_messages
    where batch_id=(result->>'batch_id')::uuid and media_path=path and kind='image' and body='Legenda'
     and group_jid='1@g.us' and state='waiting' and attempts=0
     and case when action_name='schedule' then due_at=wall::timestamp at time zone 'America/Sao_Paulo'
              else due_at<=clock_timestamp() end);
   raise sqlstate 'Z0011';
  exception when sqlstate 'Z0011' then null;end;
  assert not exists(select 1 from neo_private.campaign_wa_rich_messages where media_path=path);
 end loop;
end;
$$;
