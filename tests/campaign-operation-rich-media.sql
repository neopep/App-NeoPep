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
 draft:=jsonb_build_object('title','JPEG isolado','groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),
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
 begin
  result:=public.neo_campaign_operation_browser_v1('confirm',claim);
  select count(*) into queue_count from neo_private.campaign_wa_rich_messages;
  assert public.neo_campaign_operation_browser_v1('confirm',claim)=result;
  assert (select count(*) from neo_private.campaign_wa_rich_messages)=queue_count;
  assert exists(select 1 from neo_private.campaign_wa_rich_messages where media_path=path and kind='image' and body='Legenda');
  raise sqlstate 'Z0011';
 exception when sqlstate 'Z0011' then null;
 end;
end;
$$;
