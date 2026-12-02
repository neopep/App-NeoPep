-- Isolated contract double for product actions absent from the historical Central fixture.
alter function public.neo_campaign_central_v1(text,jsonb) rename to test_campaign_central_native;
create function public.neo_campaign_central_v1(action text,data jsonb)
returns jsonb language plpgsql as $$
declare
 saved jsonb;
 draft_copy jsonb;
 proposed_local text:=nullif(current_setting('neo_test.replacement_local',true),'');
 fingerprint text:=current_setting('neo_test.commercial_fingerprint',true);
begin
 if action='product_save' then
  perform set_config('neo_test.replacement_local',data#>>'{draft,planned_local}',true);
  return jsonb_build_object('revision',(data->>'revision')::int+1);
 elsif action='product_replace' then
  assert data->'scheduled'='true'::jsonb and data->'confirmed'='true'::jsonb;
  assert proposed_local is not null and data->>'fingerprint'=encode(sha256(convert_to(fingerprint||proposed_local,'UTF8')),'hex');
  saved:=public.test_campaign_central_native('load',data);
  draft_copy:=saved->'draft'||jsonb_build_object('planned_local',proposed_local);
  perform public.test_campaign_central_native('edit_scheduled',data||jsonb_build_object('revision',(saved->>'revision')::int));
  if current_setting('neo_test.fail_commercial_replace',true)='yes' then
   raise exception 'simulated_native_replace_failure' using errcode='55000';
  end if;
  perform public.test_campaign_central_native('save',data||jsonb_build_object('revision',(saved->>'revision')::int,'draft',draft_copy));
  return public.test_campaign_central_native('schedule',data||jsonb_build_object('local_time',proposed_local));
 elsif action='product_preview' and proposed_local is not null then
  if current_setting('neo_test.expired_offer',true)='yes' then
   return jsonb_build_object('preview_valid',false,'reason','offer_revalidation_required');
  end if;
  return jsonb_build_object('preview_valid',true,'publish_enabled',true,
   'confirmation_fingerprint',encode(sha256(convert_to(fingerprint||proposed_local,'UTF8')),'hex'),
   'preview',jsonb_build_object('local_time',proposed_local,'messages',jsonb_build_array(jsonb_build_object('kind','text','body','Oferta fictícia'))));
 elsif action='product_preview' then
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
 totp_epoch bigint:=extract(epoch from now())::bigint-10;
 publication uuid:=gen_random_uuid();
 args jsonb;
 second_publication uuid:=gen_random_uuid();
 batch_claim jsonb;
 cancellation jsonb;
 cancellation_claim jsonb;
 replacement jsonb;
 replacement_claim jsonb;
 replacement_intent jsonb;
 new_local text;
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
  'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',totp_epoch)))::text,true);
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
 begin
  -- A genuine isolated pending batch backs the commercial cancellation double.
  queued:=public.test_campaign_central_native('schedule',args||jsonb_build_object(
   'publication_id',second_publication,'request_id',gen_random_uuid(),'revision',1,
   'local_time',fixture_draft->>'planned_local','confirmed',true));
  -- Replacement is previewed without persisting the private revision or cancelling the old batch.
  begin
   new_local:=to_char((now()+interval '4 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
   replacement_intent:=args||jsonb_build_object('action','replace_schedule','publication_id',second_publication,'batch_id',queued->'batch_id','new_local',new_local);
   perform set_config('neo_test.expired_offer','yes',true);
   begin
    perform public.neo_campaign_operation_browser_v1('preview',replacement_intent);
    raise exception 'expired commercial offer accepted';
   exception when sqlstate '55000' then assert sqlerrm='campaign_operation_commercial_unavailable';end;
   perform set_config('neo_test.expired_offer','no',true);
   replacement:=public.neo_campaign_operation_browser_v1('preview',replacement_intent);
   assert replacement->'commercial'='true'::jsonb and replacement->>'new_local'=new_local;
   assert replacement->'messages'->>0='text · Oferta fictícia';
   assert nullif(current_setting('neo_test.replacement_local',true),'') is null;
   assert (public.test_campaign_central_native('load',replacement_intent)->>'revision')::int=1;
   replacement_claim:=jsonb_build_object('id',replacement->'id');
   perform pg_temp.test_arm_campaign(replacement_claim);
   perform set_config('request.jwt.claims',jsonb_set(current_setting('request.jwt.claims')::jsonb,
    '{amr,0,timestamp}',to_jsonb(totp_epoch+1))::text,true);
   begin
    perform public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
    raise exception 'commercial replacement bypassed media gate';
   exception when sqlstate '55000' then assert sqlerrm='campaign_operation_media_execution_unverified';end;
   update neo_private.connect_campaign_operation_gate set media_execution_verified=true where singleton;
   perform set_config('neo_test.commercial_fingerprint',repeat('b',64),true);
   begin
    perform public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
    raise exception 'changed commercial offer accepted';
   exception when serialization_failure then assert sqlerrm='campaign_operation_preview_changed';end;
   perform set_config('neo_test.commercial_fingerprint',repeat('a',64),true);
   perform set_config('neo_test.fail_commercial_replace','yes',true);
   begin
    perform public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
    raise exception 'simulated failure was ignored';
   exception when sqlstate '55000' then assert sqlerrm='simulated_native_replace_failure';end;
   assert nullif(current_setting('neo_test.replacement_local',true),'') is null;
   assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(queued->>'batch_id')::uuid and cancelled_at is null);
   assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations where id=(replacement_claim->>'id')::uuid);
   assert (public.test_campaign_central_native('load',replacement_intent)->>'revision')::int=1;
   perform set_config('neo_test.fail_commercial_replace','no',true);
   result:=public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
   assert result->>'batch_id'=replacement_claim->>'id';
   assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(queued->>'batch_id')::uuid and cancelled_at is not null);
   assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(result->>'batch_id')::uuid and due_at=new_local::timestamp at time zone 'America/Sao_Paulo' and revision=2);
   assert result=public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
   raise sqlstate 'Z0020';
  exception when sqlstate 'Z0020' then null;
  end;
  cancellation:=public.neo_campaign_operation_browser_v1('preview',args||jsonb_build_object(
   'action','cancel','publication_id',second_publication,'batch_id',queued->'batch_id'));
  cancellation_claim:=jsonb_build_object('id',cancellation->'id');
  perform pg_temp.test_arm_campaign(cancellation_claim);
  perform set_config('request.jwt.claims',jsonb_set(current_setting('request.jwt.claims')::jsonb,
   '{amr,0,timestamp}',to_jsonb(totp_epoch+2))::text,true);
  result:=public.neo_campaign_operation_browser_v1('confirm',cancellation_claim);
  assert result->>'state'='cancelled' and result->>'batch_id'=queued->>'batch_id';
  assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(queued->>'batch_id')::uuid and cancelled_at is not null);
  assert result=public.neo_campaign_operation_browser_v1('confirm',cancellation_claim);
  raise sqlstate 'Z0021';
 exception when sqlstate 'Z0021' then null;
 end;
end;
$$;

drop function public.neo_campaign_central_v1(text,jsonb);
alter function public.test_campaign_central_native(text,jsonb) rename to neo_campaign_central_v1;
