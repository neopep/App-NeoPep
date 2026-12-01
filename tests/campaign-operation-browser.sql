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
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{"iss":"https://qnuluspqfazdppciermw.supabase.co/auth/v1"}',true);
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
 perform public.neo_campaign_central_v1('save',(intent-'action')||jsonb_build_object('request_id',gen_random_uuid(),'revision',1,
  'draft',draft||'{"title":"Revisada"}'));
 begin
  perform public.neo_campaign_operation_browser_v1('confirm',claim);
  raise exception 'stale approval accepted';
 exception when serialization_failure then null;end;
 preview:=public.neo_campaign_operation_browser_v1('preview',intent);
 claim:=jsonb_build_object('id',preview->'id');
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
  cancellation:=public.neo_campaign_operation_browser_v1('preview',
   intent||jsonb_build_object('action','cancel','batch_id',receipt->>'batch_id'));
  assert (cancellation->>'pending_count')::integer=1;
  assert public.neo_campaign_operation_browser_v1('confirm',jsonb_build_object('id',cancellation->'id'))->>'state'='cancelled';
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 assert (select count(*) from neo_private.campaign_wa_rich_batches)=original_count;
 assert not exists(select 1 from neo_private.connect_campaign_operation_confirmations);
 assert (select result is null from neo_private.connect_campaign_operation_previews where id=(claim->>'id')::uuid);
 begin
  preview:=public.neo_campaign_operation_browser_v1('preview',intent||'{"action":"publish"}');
  assert preview->'planned_local'='null'::jsonb;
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
end;
$$;
