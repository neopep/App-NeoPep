-- Teste's complete originals publisher isn't checked into this fixture chain.
-- Adapt only the native file branch in the disposable queue and retain its native
-- scheduling, ownership, idempotency and cancellation. No bytes or external sends.
alter table neo_private.campaign_wa_rich_control add column originals_enabled boolean not null default false;
alter table neo_private.campaign_wa_rich_messages drop constraint campaign_wa_rich_messages_kind_check,
 add constraint campaign_wa_rich_messages_kind_check check(kind in ('text','image','link','product','document','community','file'));
alter table neo_private.campaign_wa_rich_messages drop constraint campaign_wa_rich_messages_media_bucket_check,
 add constraint campaign_wa_rich_messages_media_bucket_check check(media_bucket in ('neo-campaign-images','neo-shop-products','neo-campaign-originals'));
do $$
declare definition text:=pg_get_functiondef('public.neo_campaign_editor_v1(text,jsonb)'::regprocedure);
 original constant text:=$native$or (b->>'media_path' is not null and (b->>'type'<>'image'
          or b->>'media_path' !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
          or split_part(b->>'media_path','/',1)<>actor::text))$native$;
begin
 assert position(original in definition)>0;
 execute replace(definition,original,$patch$or (b->>'media_path' is not null and
  (case when b->>'type'='file' then not neo_private.campaign_original_valid(actor,b)
  else (b->>'type'<>'image' or b->>'media_path' !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
    or split_part(b->>'media_path','/',1)<>actor::text) end))$patch$);
end $$;
do $$
declare definition text:=pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure);
begin
 assert position('elsif kind=''product'' then' in definition)>0;
 execute replace(replace(definition,'  elsif kind=''product'' then',$patch$
  elsif kind='file' then
   image_bucket:='neo-campaign-originals';image_path:=bl->>'media_path';
   if length(body)>1000 or not neo_private.campaign_original_valid(actor,bl) then
    raise exception 'rich_original_unavailable' using errcode='22023';end if;
  elsif kind='product' then$patch$),'if image_path is not null then','if image_path is not null and kind<>''file'' then');
end $$;
do $$
declare
 actor uuid:='00000000-0000-0000-0000-000000000001';
 session_id uuid:=gen_random_uuid();
 publication uuid:=gen_random_uuid();
 ticket uuid;
 block_id uuid;
 format text;
 mime text;
 path text;
 args jsonb;
 blocks jsonb:='[]'::jsonb;
 draft jsonb;
 preview jsonb;
 claim jsonb;
 receipt jsonb;
 batch uuid;
 replacement jsonb;
 jwt jsonb;
 queue_count integer;
 due text:=to_char((now()+interval '5 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 insert into auth.sessions(id,user_id) values(session_id,actor);
 perform set_config('request.jwt.claims',jsonb_build_object(
  'iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1','session_id',session_id,'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint-10)))::text,true);
 args:=public.neo_campaign_central_v1('create',jsonb_build_object('title','Originais isolados','request_id',gen_random_uuid()))
   ||jsonb_build_object('publication_id',publication);
 foreach format in array array['pdf','mp4'] loop
  ticket:=gen_random_uuid();
  block_id:=gen_random_uuid();
  mime:=case format when 'pdf' then 'application/pdf' else 'video/mp4' end;
  path:=actor::text||'/'||ticket::text||'.'||format;
  insert into storage.objects(id,name,bucket_id,metadata,version)
   values(gen_random_uuid(),path,'neo-campaign-originals',jsonb_build_object('size',5242880,'mimetype',mime),'validated');
  insert into neo_private.connect_ai_media_tickets
   values(ticket,actor,'whatsapp',(args->>'campaign_id')::uuid,publication,block_id,0,'stored',repeat('b',64),'validated',mime,5242880);
  blocks:=blocks||jsonb_build_array(jsonb_build_object('id',block_id,'type','file','text','Legenda '||format,
   'name','fixture.'||format,'media_path',path));
 end loop;
 draft:=jsonb_build_object('title','Originais isolados','groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),
  'timezone','America/Sao_Paulo','audience','all','planned_local',due,'blocks',blocks||'[{"type":"text","text":"Mensagem final"}]');
 perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',draft));
 args:=args||'{"action":"schedule"}';
 begin
  perform public.neo_campaign_operation_browser_v1('preview',args);
  raise exception 'native originals gate bypassed';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_originals_unavailable';end;
 update neo_private.campaign_wa_rich_control set originals_enabled=true where singleton;
 begin
  update neo_private.connect_ai_media_tickets set size_bytes=5242881 where id=ticket;
  update storage.objects set metadata=jsonb_set(metadata,'{size}','5242881') where name=path;
  perform public.neo_campaign_operation_browser_v1('preview',args);
  raise exception 'oversize accepted';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_unavailable';end;
 preview:=public.neo_campaign_operation_browser_v1('preview',args);
 assert preview->'messages'->>0 like '[application/pdf%fixture.pdf Legenda pdf';
 assert preview->'messages'->>1 like '[video/mp4%fixture.mp4 Legenda mp4';
 assert preview->'messages'->>2='Mensagem final';
 claim:=jsonb_build_object('id',preview->'id');
 perform pg_temp.test_arm_campaign(claim);
 begin
  delete from storage.objects where name=path;
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'removed storage object accepted';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_unavailable';end;
 select count(*) into queue_count from neo_private.campaign_wa_rich_batches;
 begin
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  batch:=(receipt->>'batch_id')::uuid;
  assert (select array_agg(kind order by sequence) from neo_private.campaign_wa_rich_messages where batch_id=batch)=array['file','file','text'];
  assert receipt=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=queue_count+1;
  replacement:=public.neo_campaign_operation_browser_v1('preview',(args-'action')||jsonb_build_object(
   'action','replace_schedule','batch_id',batch,'new_local',to_char((now()+interval '6 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI')));
  perform pg_temp.test_arm_campaign(jsonb_build_object('id',replacement->'id'));
  jwt:=auth.jwt();
  perform set_config('request.jwt.claims',(jwt||jsonb_build_object('amr',jsonb_build_array(
   jsonb_build_object('method','totp','timestamp',(jwt->'amr'->0->>'timestamp')::bigint+1))))::text,true);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',jsonb_build_object('id',replacement->'id'));
  assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=batch and cancelled_at is not null);
  assert (select array_agg(kind order by sequence) from neo_private.campaign_wa_rich_messages where batch_id=(receipt->>'batch_id')::uuid)=array['file','file','text'];
  raise sqlstate 'Z0012';
 exception when sqlstate 'Z0012' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=queue_count;
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',(args-'action')||jsonb_build_object('action','recurrence',
   'weekly_rule',jsonb_build_object('start',((now() at time zone 'America/Sao_Paulo')::date+1)::text,
    'end',((now() at time zone 'America/Sao_Paulo')::date+9)::text,'time','19:00',
    'days',jsonb_build_array(extract(dow from (now() at time zone 'America/Sao_Paulo')::date+1)::integer),'count',2)));
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert jsonb_array_length(receipt->'publications')=2;
  assert (select count(*) from neo_private.campaign_wa_rich_messages where media_path=path and kind='file')=2;
  raise sqlstate 'Z0013';
 exception when sqlstate 'Z0013' then null;end;
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',(args-'action')||'{"action":"publish"}');
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert (select count(*) from neo_private.campaign_wa_rich_messages
   where batch_id=(receipt->>'batch_id')::uuid and kind='file')=2;
  raise sqlstate 'Z0014';
 exception when sqlstate 'Z0014' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=queue_count;
end $$;
