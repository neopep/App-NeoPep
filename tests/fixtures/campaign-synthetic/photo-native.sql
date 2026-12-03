-- Loaded by the in-memory Production-schema suite. Uses a synthetic device.
do $$
declare
 actor constant uuid:='00000000-0000-0000-0000-000000000001';
 connection constant uuid:='00000000-0000-0000-0000-000000000011';
 device constant uuid:='00000000-0000-0000-0000-000000000010';
 secret constant text:=repeat('a',64);
 caption constant text:='Legenda anexada à foto sintética';
 photo constant text:=actor::text||'/'||gen_random_uuid()||'.jpg';
 wall constant text:=to_char((now() at time zone 'America/Sao_Paulo')+interval '1 day','YYYY-MM-DD"T"HH24:MI');
 campaign jsonb;
 publication uuid;
 block_id uuid;
 draft jsonb;
 args jsonb;
 intent jsonb;
 result jsonb;
 lease jsonb;
 started jsonb;
 operation text;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{"iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}',true);
 insert into storage.objects(id,name,bucket_id,metadata)
 values(gen_random_uuid(),photo,'neo-campaign-images',jsonb_build_object('size',current_setting('fixture.jpeg_size')::integer,'mimetype','image/jpeg'));
 campaign:=public.neo_campaign_central_v1('create',jsonb_build_object('title','Foto sintética','request_id',gen_random_uuid()));
 foreach operation in array array['schedule','publish'] loop
  publication:=gen_random_uuid();
  block_id:=gen_random_uuid();
  draft:=jsonb_build_object('title','Foto '||operation,'blocks',jsonb_build_array(jsonb_build_object(
   'id',block_id,'type','image','text',caption,'layout','caption','media_path',photo)),
   'groups',jsonb_build_array(connection::text||':1@g.us'),'audience','all','timezone','America/Sao_Paulo',
   'planned_local',case when operation='schedule' then wall else '' end);
  args:=campaign||jsonb_build_object('publication_id',publication,'request_id',gen_random_uuid(),'revision',0,'draft',draft);
  perform public.neo_campaign_central_v1('save',args);
  assert public.neo_campaign_central_v1('get',campaign)->'publications' @> jsonb_build_array(jsonb_build_object('id',publication));
  assert public.neo_campaign_central_v1('load',args)->'draft'->'blocks' @> (draft->'blocks');
  -- Manual editor save, using the same native block ID and private object.
  perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',1,
    'draft',jsonb_set(draft,'{title}','"Foto revisada"')));
  intent:=campaign||jsonb_build_object('publication_id',publication,'request_id',gen_random_uuid(),'revision',2);
  if operation='schedule' then intent:=intent||jsonb_build_object('local_time',wall);end if;
  begin
   perform public.neo_campaign_central_v1(operation,intent);
   raise exception 'missing approval accepted';
  exception when invalid_parameter_value then null;end;
  intent:=intent||'{"confirmed":true}'::jsonb;
  update neo_private.connect_wa_connections set status='disconnected' where id=connection;
  begin
   perform public.neo_campaign_central_v1(operation,intent);
   raise exception 'disconnected target accepted';
  exception when insufficient_privilege then null;end;
  update neo_private.connect_wa_connections set status='connected',last_seen_at=now(),last_synced_at=now() where id=connection;
  result:=public.neo_campaign_central_v1(operation,intent);
  assert result->>'batch_id'=public.neo_campaign_central_v1(operation,intent)->>'batch_id';
  assert (select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=(result->>'batch_id')::uuid
    and m.body=caption and m.kind='image' and m.media_path=photo and m.group_jid='1@g.us')=1;
  if operation='schedule' then
   assert (select due_at at time zone 'America/Sao_Paulo' from neo_private.campaign_wa_rich_messages
    where batch_id=(result->>'batch_id')::uuid)=wall::timestamp;
   assert public.neo_campaign_rich_device_v1('claim',device,secret,'{}') is null;
   update neo_private.campaign_wa_rich_messages set due_at=now()-interval '1 second' where batch_id=(result->>'batch_id')::uuid;
  end if;
  lease:=public.neo_campaign_rich_device_v1('claim',device,secret,'{}');
  assert lease is not null;
  started:=public.neo_campaign_rich_device_v1('start',device,secret,lease);
  assert started @> jsonb_build_object('kind','image','text',caption,'media_path',photo,'group_jid','1@g.us');
  assert public.neo_campaign_rich_device_v1('claim',device,secret,'{}') is null;
  begin
   perform public.neo_campaign_rich_device_v1('finish',device,secret,lease||'{"outcome":"accepted"}');
   raise exception 'missing receipt was accepted';
  exception when invalid_parameter_value then null;end;
  assert public.neo_campaign_rich_device_v1('finish',device,secret,lease||
   jsonb_build_object('outcome','accepted','receipt_id','synthetic-'||operation)) @> '{"ok":true}';
  begin
   perform public.neo_campaign_rich_device_v1('finish',device,secret,lease||
    jsonb_build_object('outcome','accepted','receipt_id','duplicate'));
   raise exception 'consumed lease was accepted';
  exception when insufficient_privilege or invalid_parameter_value then null;end;
  assert public.neo_campaign_rich_device_v1('claim',device,secret,'{}') is null;
 end loop;
 assert (select count(*) from neo_private.campaign_wa_rich_messages where receipt_id in ('synthetic-schedule','synthetic-publish'))=2;
end $$;
