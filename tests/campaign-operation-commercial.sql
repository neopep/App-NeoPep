-- Isolated contract double for product actions absent from the historical Central fixture.
alter function public.neo_campaign_central_v1(text,jsonb) rename to test_campaign_central_native;
create function public.neo_campaign_central_v1(action text,data jsonb)
returns jsonb language plpgsql as $$
declare
 saved jsonb;
 fingerprint text:=current_setting('neo_test.commercial_fingerprint',true);
begin
 if action='product_preview' then
  return jsonb_build_object('preview_valid',true,'publish_enabled',true,'confirmation_fingerprint',fingerprint,
    'preview',jsonb_build_object('messages',jsonb_build_array(jsonb_build_object('kind','text','body','Oferta fictícia'))));
 elsif action='product_publish' then
  assert data->'scheduled'='true'::jsonb and data->>'fingerprint'=fingerprint;
  if current_setting('neo_test.fail_commercial_after_first',true)='yes'
   and nullif(current_setting('neo_test.commercial_published',true),'') is not null then
   raise exception 'simulated_second_native_publish_failure' using errcode='55000';
  end if;
  perform set_config('neo_test.commercial_published',data->>'request_id',true);
  return jsonb_build_object('batch_id',data->'request_id');
 elsif action in ('cancel','product_cancel') and data->>'publication_id'=any(string_to_array(current_setting('neo_test.commercial_publication',true),',')) then
  assert action='product_cancel' and data->'confirmed'='true'::jsonb;
  return public.test_campaign_central_native('cancel',data);
 end if;
 saved:=public.test_campaign_central_native(action,data);
 if action='load' and data->>'publication_id'=any(string_to_array(current_setting('neo_test.commercial_publication',true),',')) then
  saved:=jsonb_set(saved,'{draft,blocks,0,type}','"product_draft"'::jsonb)||jsonb_build_object('productRemote',true);
 end if;
 return saved;
end;
$$;

do $$
declare
 actor uuid:='00000000-0000-0000-0000-000000000001';
 session_key uuid:=gen_random_uuid();
 publication uuid:=gen_random_uuid();
 args jsonb;
 second_publication uuid:=gen_random_uuid();
 batch_claim jsonb;
 cancellation jsonb;
 cancellation_claim jsonb;
 queued jsonb;
 fixture_draft jsonb;
 asset_ticket uuid:=gen_random_uuid();
 asset_block uuid:=gen_random_uuid();
 asset_path text:=actor::text||'/'||asset_ticket::text||'.jpg';
 claim jsonb;
 preview jsonb;
 result jsonb;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 insert into auth.sessions(id,user_id) values(session_key,actor);
 perform set_config('request.jwt.claims',jsonb_build_object(
  'iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1','session_id',session_key,'aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',extract(epoch from now())::bigint-10)))::text,true);
 update neo_private.connect_campaign_operation_gate set enabled=true,owner_id=actor,media_execution_verified=false where singleton;
 args:=public.neo_campaign_central_v1('create',jsonb_build_object('title','Galeria isolada','request_id',gen_random_uuid()))
  ||jsonb_build_object('publication_id',publication);
 fixture_draft:=jsonb_build_object('title','Galeria isolada','timezone','America/Sao_Paulo','audience','all',
  'groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),
  'planned_local',to_char((now()+interval '3 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'),
  'blocks',jsonb_build_array(jsonb_build_object('type','text','text','Fixture')));
 perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',fixture_draft));
 perform public.neo_campaign_central_v1('save',args||jsonb_build_object('publication_id',second_publication,
  'request_id',gen_random_uuid(),'revision',0,'draft',fixture_draft));
 perform set_config('neo_test.commercial_publication',publication::text||','||second_publication::text,true);
 perform set_config('neo_test.commercial_fingerprint',repeat('a',64),true);
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',jsonb_build_object('action','schedule_batch',
   'campaign_id',args->'campaign_id','publication_ids',jsonb_build_array(publication,second_publication)));
  assert jsonb_array_length(preview->'publications')=2;
  batch_claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(batch_claim);
  begin
   perform public.neo_campaign_operation_browser_v1('confirm',batch_claim);
   raise exception 'commercial batch bypassed media gate';
  exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_execution_unverified';end;
  assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations where id=(batch_claim->>'id')::uuid);
  update neo_private.connect_campaign_operation_gate set media_execution_verified=true where singleton;
  perform set_config('neo_test.fail_commercial_after_first','yes',true);
  begin
   perform public.neo_campaign_operation_browser_v1('confirm',batch_claim);
   raise exception 'second native mutation should fail';
  exception when sqlstate '55000' then assert sqlerrm='simulated_second_native_publish_failure';end;
  assert nullif(current_setting('neo_test.commercial_published',true),'') is null;
  assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations where id=(batch_claim->>'id')::uuid);
  perform set_config('neo_test.fail_commercial_after_first','no',true);
  result:=public.neo_campaign_operation_browser_v1('confirm',batch_claim);
  assert jsonb_array_length(result->'publications')=2;
  assert result=public.neo_campaign_operation_browser_v1('confirm',batch_claim);
  raise sqlstate 'Z0017';
 exception when sqlstate 'Z0017' then null;
 end;
 begin
  fixture_draft:=jsonb_set(fixture_draft,'{blocks}',fixture_draft->'blocks'||jsonb_build_array(
   jsonb_build_object('id',asset_block,'type','image','text','Anexo independente','media_path',asset_path)));
  insert into storage.objects(id,name,bucket_id,metadata,version)
   values(gen_random_uuid(),asset_path,'neo-campaign-images','{"size":100,"mimetype":"image/jpeg"}','bound');
  perform public.neo_campaign_central_v1('save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',1,'draft',fixture_draft));
  begin
   perform public.neo_campaign_operation_browser_v1('preview',args||'{"action":"schedule"}');
   raise exception 'commercial independent media missing receipt accepted';
  exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_unavailable';end;
  insert into neo_private.connect_ai_media_tickets values(asset_ticket,actor,'whatsapp',(args->>'campaign_id')::uuid,
   publication,asset_block,1,'stored',repeat('e',64),'bound','image/jpeg',100);
  preview:=public.neo_campaign_operation_browser_v1('preview',args||'{"action":"schedule"}');
  assert preview->'commercial'='true'::jsonb;
  update storage.objects set version='other' where name=asset_path;
  begin
   perform public.neo_campaign_operation_browser_v1('review',jsonb_build_object('id',preview->'id'));
   raise exception 'replaced commercial attachment accepted';
  exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_unavailable';end;
  raise sqlstate 'Z0018';
 exception when sqlstate 'Z0018' then null;
 end;
 preview:=public.neo_campaign_operation_browser_v1('preview',args||'{"action":"schedule"}');
 assert preview->'commercial'='true'::jsonb;
 assert preview->'messages'->>0='text · Oferta fictícia';
 claim:=jsonb_build_object('id',preview->'id');
 perform pg_temp.test_arm_campaign(claim);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'commercial media gate bypassed';
 exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_execution_unverified';end;
 assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations where id=(claim->>'id')::uuid);
 update neo_private.connect_campaign_operation_gate set media_execution_verified=true where singleton;
 perform set_config('neo_test.commercial_fingerprint',repeat('b',64),true);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'commercial fingerprint change ignored';
 exception when serialization_failure then assert sqlerrm='campaign_operation_preview_changed';end;
 perform set_config('neo_test.commercial_fingerprint',repeat('a',64),true);
 result:=public.neo_campaign_operation_browser_v1('confirm',claim);
 assert result->>'batch_id'=claim->>'id';
 assert current_setting('neo_test.commercial_published',true)=claim->>'id';
 update neo_private.connect_campaign_operation_gate set media_execution_verified=false where singleton;
 -- A genuine isolated pending batch backs the commercial cancellation double.
 queued:=public.test_campaign_central_native('schedule',args||jsonb_build_object(
  'publication_id',second_publication,'request_id',gen_random_uuid(),'revision',1,
  'local_time',fixture_draft->>'planned_local','confirmed',true));
 cancellation:=public.neo_campaign_operation_browser_v1('preview',args||jsonb_build_object(
  'action','cancel','publication_id',second_publication,'batch_id',queued->'batch_id'));
 cancellation_claim:=jsonb_build_object('id',cancellation->'id');
 perform pg_temp.test_arm_campaign(cancellation_claim);
 result:=public.neo_campaign_operation_browser_v1('confirm',cancellation_claim);
 assert result->>'state'='cancelled' and result->>'batch_id'=queued->>'batch_id';
 assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(queued->>'batch_id')::uuid and cancelled_at is not null);
 assert result=public.neo_campaign_operation_browser_v1('confirm',cancellation_claim);
end;
$$;

drop function public.neo_campaign_central_v1(text,jsonb);
alter function public.test_campaign_central_native(text,jsonb) rename to neo_campaign_central_v1;
