-- This installation fixture does not include the interactive catalog RPC.
-- Project the selected groups from the installed fixture tables. Schedule
-- and queue mutation below still use the native Central implementation.
create function public.neo_campaign_wa_sync(text,uuid,jsonb)
returns jsonb language sql as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id::text||':'||g.group_jid,
  'name',g.display_name,'state','eligible')),'[]'::jsonb)
 from neo_private.connect_wa_connections c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.id
 where c.owner_id=auth.uid() and c.status='connected'
$$;

create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
create function pg_temp.test_arm_campaign(claim jsonb) returns void language plpgsql as $$
begin
 perform public.neo_campaign_operation_browser_v1('arm',claim);
 update neo_private.connect_campaign_operation_previews set armed_at=clock_timestamp()-interval '30 seconds'
  where id=(claim->>'id')::uuid;
end $$;
do $$
declare
 actor uuid:='00000000-0000-0000-0000-000000000001';
 other uuid:='00000000-0000-0000-0000-000000000002';
 parent jsonb;
 draft jsonb;
 publication uuid:=gen_random_uuid();
 intent jsonb;
 preview jsonb;
 receipt jsonb;
 cancellation jsonb;
 claim jsonb;
 original_count integer;
 totp_epoch bigint:=floor(extract(epoch from clock_timestamp()))::bigint-10;
 session_id uuid:=gen_random_uuid();
 jwt_aal1 jsonb;
 jwt_aal2 jsonb;
 second_id uuid:=gen_random_uuid();
 last_item jsonb;
 replacement jsonb;
 replacement_claim jsonb;
 replacement_result jsonb;

begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{"iss":"https://qnuluspqfazdppciermw.supabase.co/auth/v1"}',true);
 insert into auth.sessions(id,user_id) values(session_id,actor);
 jwt_aal1:=jsonb_build_object('iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1','session_id',session_id,'aal','aal1');
 jwt_aal2:=jwt_aal1||jsonb_build_object('aal','aal2','amr',jsonb_build_array(
  jsonb_build_object('method','totp','timestamp',totp_epoch)));
 assert not has_function_privilege('anon','public.neo_campaign_operation_browser_v1(text,jsonb)','execute');
 begin
  perform public.neo_campaign_operation_browser_v1('preview','{}');
  raise exception 'disabled gate accepted';
 exception when insufficient_privilege then null;end;
 update neo_private.connect_campaign_operation_gate set enabled=true,owner_id=actor where singleton;
 parent:=public.neo_campaign_central_v1('create',jsonb_build_object('title','Operação isolada','request_id',gen_random_uuid()));
 draft:=jsonb_build_object('title','Operação isolada','blocks',jsonb_build_array(jsonb_build_object('type','text','text','Fixture')),
  'groups',jsonb_build_array('00000000-0000-0000-0000-000000000011:1@g.us'),'timezone','America/Sao_Paulo','audience','all',
  'planned_local',to_char((now()+interval '3 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'));
 intent:=parent||jsonb_build_object('publication_id',publication);
 perform public.neo_campaign_central_v1('save',intent||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',draft));
 intent:=intent||'{"action":"schedule"}';
 preview:=public.neo_campaign_operation_browser_v1('preview',intent);
 assert preview->'messages'='["Fixture"]'::jsonb;
 assert jsonb_array_length(preview->'destinations')=1;
 assert preview->>'planned_local'=draft->>'planned_local';
 claim:=jsonb_build_object('id',preview->'id');
 assert public.neo_campaign_operation_browser_v1('review',claim)=preview;
 assert public.neo_campaign_operation_browser_v1('status',claim)->>'state'='pending';
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'cross-owner approval accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{"iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}',true);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'cross-environment approval accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims','{"iss":"https://qnuluspqfazdppciermw.supabase.co/auth/v1"}',true);
 perform set_config('request.jwt.claims',jwt_aal1::text,true);
 perform pg_temp.test_arm_campaign(claim);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'broker assurance was accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',(jwt_aal2||jsonb_build_object('amr',jsonb_build_array(
  jsonb_build_object('method','totp','timestamp',totp_epoch-180))))::text,true);
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'expired assurance was accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jwt_aal2::text,true);
 begin
  update auth.sessions set not_after=clock_timestamp() where id=session_id;
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'revoked session was accepted';
 exception when insufficient_privilege then null;end;
 perform public.neo_campaign_central_v1('save',(intent-'action')||jsonb_build_object('request_id',gen_random_uuid(),'revision',1,
  'draft',draft||'{"title":"Revisada"}'));
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'stale approval accepted';
 exception when serialization_failure then null;end;
 preview:=public.neo_campaign_operation_browser_v1('preview',intent);
 claim:=jsonb_build_object('id',preview->'id');
 perform pg_temp.test_arm_campaign(claim);
 select count(*) into original_count from neo_private.campaign_wa_rich_batches;
 update neo_private.campaign_wa_rich_control set enabled=false;
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'native dispatch gate bypassed';
 exception when insufficient_privilege then null;end;
 assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations);
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 update neo_private.campaign_wa_rich_control set enabled=true;
 begin
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert receipt->>'state'='registered';
  assert public.neo_campaign_operation_browser_v1('status',claim)=receipt;
  assert receipt=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+1;
  assert (select count(*) from neo_private.connect_campaign_operation_confirmations where consumed_at is not null)=1;
  begin
   replacement:=public.neo_campaign_operation_browser_v1('preview',intent||jsonb_build_object(
    'action','replace_schedule','batch_id',receipt->>'batch_id',
    'new_local',to_char((now()+interval '4 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI')));
   assert replacement->>'planned_local'=draft->>'planned_local';
   assert replacement->>'new_local'<>replacement->>'planned_local';
   replacement_claim:=jsonb_build_object('id',replacement->'id');
   perform pg_temp.test_arm_campaign(replacement_claim);
   perform set_config('request.jwt.claims',(jwt_aal2||jsonb_build_object('amr',jsonb_build_array(
    jsonb_build_object('method','totp','timestamp',totp_epoch+2))))::text,true);
   begin
    update neo_private.campaign_wa_rich_messages set attempts=1 where batch_id=(receipt->>'batch_id')::uuid;
    perform public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
    raise exception 'attempted message appeared replaceable';
   exception when object_not_in_prerequisite_state then null;end;
   begin
    update neo_private.campaign_wa_rich_control set enabled=false;
    perform public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
    raise exception 'disabled dispatch gate accepted replacement';
   exception when insufficient_privilege then null;end;
   assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(receipt->>'batch_id')::uuid and cancelled_at is null);
   assert public.neo_campaign_operation_browser_v1('status',replacement_claim)->>'state'='pending';
   replacement_result:=public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
   assert replacement_result->>'state'='registered';
   assert replacement_result=public.neo_campaign_operation_browser_v1('confirm',replacement_claim);
   assert exists(select 1 from neo_private.campaign_wa_rich_batches where id=(receipt->>'batch_id')::uuid and cancelled_at is not null);
   assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+2;
   raise sqlstate 'Z0008';
  exception when sqlstate 'Z0008' then null;end;
  cancellation:=public.neo_campaign_operation_browser_v1('preview',
   intent||jsonb_build_object('action','cancel','batch_id',receipt->>'batch_id'));
  assert (cancellation->>'pending_count')::integer=1;
  assert cancellation->'messages'='["Fixture"]'::jsonb;
  assert cancellation->'destinations'='["Isolado"]'::jsonb;
  begin
   update neo_private.campaign_wa_rich_messages set attempts=1 where batch_id=(receipt->>'batch_id')::uuid;
   perform public.neo_campaign_operation_browser_v1('review',jsonb_build_object('id',cancellation->'id'));
   raise exception 'attempted message appeared cancellable';
  exception when object_not_in_prerequisite_state then null;end;
  perform pg_temp.test_arm_campaign(jsonb_build_object('id',cancellation->'id'));
  begin
   perform public.neo_campaign_operation_browser_v1('confirm',jsonb_build_object('id',cancellation->'id'));
   raise exception 'TOTP event accepted twice';
  exception when unique_violation then null;end;
  perform set_config('request.jwt.claims',(jwt_aal2||jsonb_build_object('amr',jsonb_build_array(
   jsonb_build_object('method','totp','timestamp',totp_epoch+1))))::text,true);
  assert public.neo_campaign_operation_browser_v1('confirm',jsonb_build_object('id',cancellation->'id'))->>'state'='cancelled';
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations);
 assert (select result is null from neo_private.connect_campaign_operation_previews where id=(claim->>'id')::uuid);
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',intent||'{"action":"publish"}');
  assert preview->'planned_local'='null'::jsonb;
  perform pg_temp.test_arm_campaign(jsonb_build_object('id',preview->'id'));
  receipt:=public.neo_campaign_operation_browser_v1('confirm',jsonb_build_object('id',preview->'id'));
  assert receipt->>'state'='registered';
  raise sqlstate 'Z0002';
 exception when sqlstate 'Z0002' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 update neo_private.connect_campaign_operation_previews set expires_at=clock_timestamp() where id=(claim->>'id')::uuid;
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'expired preview accepted';
 exception when object_not_in_prerequisite_state then null;end;
 perform public.neo_campaign_central_v1('save',parent||jsonb_build_object(
  'publication_id',second_id,'request_id',gen_random_uuid(),'revision',0,'draft',draft||'{"title":"Segunda"}'));
 begin
  perform public.neo_campaign_operation_browser_v1('preview',parent||jsonb_build_object(
   'action','schedule_batch','publication_ids',jsonb_build_array(publication,publication)));
  raise exception 'duplicate publication accepted';
 exception when invalid_parameter_value then null;end;
 preview:=public.neo_campaign_operation_browser_v1('preview',parent||jsonb_build_object(
  'action','schedule_batch','publication_ids',jsonb_build_array(second_id,publication)));
 assert jsonb_array_length(preview->'publications')=2;
 assert not (preview->'publications'->0 ? 'id');
 claim:=jsonb_build_object('id',preview->'id');
 assert public.neo_campaign_operation_browser_v1('review',claim)=preview;
 perform pg_temp.test_arm_campaign(claim);
 last_item:=preview->'publications'->1;
 begin
  -- The second native mutation will fail after the first has been attempted.
  perform public.neo_campaign_central_v1('schedule',parent||jsonb_build_object(
   'publication_id',last_item->'publication_id','revision',last_item->'revision',
   'request_id',gen_random_uuid(),'local_time',last_item->'planned_local','confirmed',true));
  begin
   perform public.neo_campaign_operation_browser_v1('confirm',claim);
   raise exception 'occupied publication was accepted';
  exception when object_not_in_prerequisite_state then null;end;
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+1;
  assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations);
  assert public.neo_campaign_operation_browser_v1('status',claim)->>'state'='pending';
  raise sqlstate 'Z0003';
 exception when sqlstate 'Z0003' then null;end;
 begin
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert receipt->>'state'='registered' and jsonb_array_length(receipt->'publications')=2;
  assert receipt=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert receipt=public.neo_campaign_operation_browser_v1('status',claim);
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+2;
  assert (select count(*) from neo_private.connect_campaign_operation_confirmations where consumed_at is not null)=1;
  raise sqlstate 'Z0004';
 exception when sqlstate 'Z0004' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',parent||jsonb_build_object('action','recurrence',
   'publication_id',publication,'weekly_rule',jsonb_build_object(
    'start',((now() at time zone 'America/Sao_Paulo')::date+1)::text,
    'end',((now() at time zone 'America/Sao_Paulo')::date+9)::text,
    'time','19:00','days',jsonb_build_array(extract(dow from (now() at time zone 'America/Sao_Paulo')::date+1)::integer),'count',2)));
  assert jsonb_array_length(preview->'weekly_dates')=2;
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert receipt->>'series_id'=preview->>'id' and jsonb_array_length(receipt->'publications')=2;
  assert receipt=public.neo_campaign_operation_browser_v1('status',claim);
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+2;
  raise sqlstate 'Z0005';
 exception when sqlstate 'Z0005' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',parent||jsonb_build_object('action','recurrence',
   'publication_id',publication,'weekly_rule',jsonb_build_object(
    'start',((now() at time zone 'America/Sao_Paulo')::date+1)::text,
    'end',((now() at time zone 'America/Sao_Paulo')::date+2)::text,
    'frequency','daily','times',jsonb_build_array('19:00','09:00'),'count',4)));
  assert jsonb_array_length(preview->'weekly_dates')=4;
  assert right(preview->'weekly_dates'->>0,5)='09:00';
  assert right(preview->'weekly_dates'->>1,5)='19:00';
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert jsonb_array_length(receipt->'publications')=4;
  assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count+4;
  raise sqlstate 'Z0006';
 exception when sqlstate 'Z0006' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',parent||jsonb_build_object('action','recurrence',
   'publication_id',publication,'weekly_rule',jsonb_build_object(
    'start',((now() at time zone 'America/Sao_Paulo')::date+1)::text,
    'end',((now() at time zone 'America/Sao_Paulo')::date+2)::text,
    'days',jsonb_build_array(extract(dow from (now() at time zone 'America/Sao_Paulo')::date+1)::integer,
      extract(dow from (now() at time zone 'America/Sao_Paulo')::date+2)::integer),
    'day_times',jsonb_build_object(extract(dow from (now() at time zone 'America/Sao_Paulo')::date+1)::integer::text,'09:00',
      extract(dow from (now() at time zone 'America/Sao_Paulo')::date+2)::integer::text,'14:00'),'count',2)));
  assert jsonb_array_length(preview->'weekly_dates')=2;
  assert right(preview->'weekly_dates'->>0,5)='09:00' and right(preview->'weekly_dates'->>1,5)='14:00';
  claim:=jsonb_build_object('id',preview->'id');
  perform pg_temp.test_arm_campaign(claim);
  receipt:=public.neo_campaign_operation_browser_v1('confirm',claim);
  assert jsonb_array_length(receipt->'publications')=2;
  raise sqlstate 'Z0007';
 exception when sqlstate 'Z0007' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
end;
$$;
