-- Production candidate. Install after the shared Production browser operation SQL. No gate changes.
begin;
set local lock_timeout = '5s';
do $$
begin
 if to_regclass('neo_private.connect_production_operation_previews') is null
  or not exists (
   select 1 from pg_index i
   where i.indexrelid=to_regclass('neo_private.connect_production_operation_totp_once')
    and i.indrelid=to_regclass('neo_private.connect_production_operation_previews')
    and i.indisunique and i.indisvalid
  )
  or to_regclass('neo_private.campaign_app_groups') is null
  or to_regclass('neo_private.campaign_app_publications') is null
  or to_regclass('neo_private.campaign_editor_versions') is null
  or to_regclass('neo_private.campaign_dispatch_config') is null
  or to_regclass('auth.sessions') is null
  or to_regprocedure('public.neo_campaign_central_v1(text,jsonb)') is null
  or to_regprocedure('public.neo_campaign_dispatch_admin_v1(text,jsonb)') is null
  or to_regprocedure('neo_private.campaign_admin_allowed()') is null
  or to_regprocedure('neo_private.campaign_app_settings_valid(jsonb)') is null
  or to_regprocedure('neo_private.campaign_popup_blocks(uuid,jsonb)') is null
  or to_regprocedure('neo_private.campaign_wall_time(text,text)') is null
  or to_regprocedure('public.neo_campaign_app_report_014(text,jsonb)') is null then
  raise exception 'production_app_operation_dependencies_missing';
 end if;
end;
$$;

create table neo_private.connect_production_app_operation_gate (
 singleton boolean primary key check (singleton),
 owner_id uuid,
 enabled boolean not null default false,
 push_verified boolean not null default false,
 media_verified boolean not null default false,
 check (not enabled or owner_id is not null),
 check (not (push_verified or media_verified) or enabled)
);
insert into neo_private.connect_production_app_operation_gate(singleton) values (true);
alter table neo_private.connect_production_app_operation_gate enable row level security;
revoke all on neo_private.connect_production_app_operation_gate from public, anon, authenticated, service_role;

create function public.neo_campaign_app_operation_browser_v1(p_phase text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := auth.uid();
 claims jsonb := auth.jwt();
 session_key uuid;
 totp_at bigint;
 gate neo_private.connect_production_app_operation_gate;
 proposed neo_private.connect_production_operation_previews;
 intent jsonb;
 action_name text;
 campaign_key uuid;
 publication_key uuid;
 request_key uuid;
 draft_row neo_private.campaign_editor_versions;
 settings jsonb;
 blocks jsonb;
 media_manifest jsonb:='[]'::jsonb;
 push_body text;
 plans jsonb;
 scheduled_local text;
 starts_at timestamptz;
 ends_at timestamptz;
 snapshot jsonb;
 fingerprint_value text;
 receipt jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
  or rtrim(coalesce(claims->>'iss',''),'/') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
  or jsonb_typeof(p_data) is distinct from 'object' then
  raise exception 'app_operation_unavailable' using errcode='42501';
 end if;
 select * into gate from neo_private.connect_production_app_operation_gate
 where singleton and enabled and owner_id=actor for share;
 if not found then raise exception 'app_operation_unavailable' using errcode='42501'; end if;
 if p_phase in ('review','arm','confirm') then
  session_key := nullif(claims->>'session_id','')::uuid;
  perform 1 from auth.sessions s where s.id=session_key and s.user_id=actor
   and (s.not_after is null or s.not_after>clock_timestamp()) for share;
  if not found then raise exception 'app_operation_browser_required' using errcode='42501'; end if;
 end if;

 if p_phase='preview' then
  intent := p_data;
  if (intent-array['action','campaign_id','publication_id','request_id']) <> '{}'::jsonb
   or coalesce(intent->>'action','') not in ('app_publish','app_schedule','app_activate') then
   raise exception 'app_operation_invalid' using errcode='22023';
  end if;
  request_key := (intent->>'request_id')::uuid;
  if request_key is null then raise exception 'app_operation_request_required' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('connect-app-approval:'||actor::text||':'||request_key::text,0));
  select * into proposed from neo_private.connect_production_operation_previews p
  where p.owner_id=actor and p.intent->>'channel'='app' and p.intent->>'request_id'=request_key::text
  for update;
  intent := intent||jsonb_build_object('channel','app','request_id',request_key);
  if proposed.id is not null and proposed.intent is distinct from intent then
   raise exception 'app_operation_request_conflict' using errcode='23505';
  end if;
  if proposed.result is not null then return jsonb_build_object('id',proposed.id,'result',proposed.result); end if;
 elsif p_phase in ('status','review','arm','confirm') then
  if (p_data-'id') <> '{}'::jsonb then raise exception 'app_operation_invalid' using errcode='22023'; end if;
  select * into proposed from neo_private.connect_production_operation_previews p
  where p.id=(p_data->>'id')::uuid and p.owner_id=actor and p.intent->>'channel'='app' for update;
  if not found then raise exception 'app_operation_unavailable' using errcode='42501'; end if;
  if p_phase='status' then
   return coalesce(proposed.result,jsonb_build_object('state',
    case when proposed.expires_at<=clock_timestamp() then 'expired' else 'pending' end));
  end if;
  if p_phase='confirm' and proposed.result is not null and proposed.browser_session=session_key then
   return proposed.result;
  end if;
  if proposed.result is not null then raise exception 'app_operation_already_recorded' using errcode='55000'; end if;
  intent := proposed.intent;
 else
  raise exception 'app_operation_invalid' using errcode='22023';
 end if;
 if proposed.expires_at<=clock_timestamp() then raise exception 'app_operation_expired' using errcode='55000'; end if;

 if p_phase='confirm' then
  if claims->>'aal' is distinct from 'aal2' or proposed.browser_session is distinct from session_key
   or proposed.armed_at is null then
   raise exception 'app_operation_totp_required' using errcode='42501';
  end if;
  select max((entry->>'timestamp')::bigint) into totp_at
  from jsonb_array_elements(case when jsonb_typeof(claims->'amr')='array' then claims->'amr' else '[]'::jsonb end) entry
  where entry->>'method' in ('totp','mfa/totp') and entry->>'timestamp'~'^[0-9]{1,12}$';
  if totp_at is null or totp_at<=floor(extract(epoch from proposed.armed_at))
   or totp_at>floor(extract(epoch from clock_timestamp()))
   or totp_at<floor(extract(epoch from clock_timestamp()))-120 then
   raise exception 'app_operation_totp_required' using errcode='42501';
  end if;
 end if;

 action_name := intent->>'action';
 campaign_key := (intent->>'campaign_id')::uuid;
 publication_key := (intent->>'publication_id')::uuid;
 perform 1 from neo_private.campaign_app_groups g where g.campaign_id=campaign_key
  and g.owner_id=actor and g.deleted_at is null and g.archived_at is null for update;
 if not found then raise exception 'app_operation_unavailable' using errcode='42501'; end if;
 perform 1 from neo_private.campaign_app_publications p where p.id=publication_key
  and p.campaign_id=campaign_key and p.deleted_at is null for update;
 if not found then raise exception 'app_operation_unavailable' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||publication_key::text,0));
 select * into draft_row from neo_private.campaign_editor_versions
 where editor_id=publication_key and source_id=campaign_key and owner_id=actor and channel='app' order by revision desc limit 1;
 if not found then raise exception 'app_operation_unavailable' using errcode='42501'; end if;

 settings := draft_row.draft->'app_settings';
 if neo_private.campaign_app_settings_valid(settings) is distinct from true then
  raise exception 'app_operation_settings_required' using errcode='22023';
 end if;
 if settings->>'audience'='plan' then
  plans := public.neo_campaign_app_report_014('plans','{}'::jsonb);
  if jsonb_typeof(plans) is distinct from 'array' or exists(
    select 1 from jsonb_array_elements_text(settings->'targets') target(code) where not plans ? target.code
   ) then
   raise exception 'app_operation_plan_unavailable' using errcode='42501';
  end if;
 end if;
 if settings->'push_requested'='true'::jsonb and not gate.push_verified then
  raise exception 'app_operation_push_unverified' using errcode='55000';
 end if;
 -- Media requires a gate separate from App publication and Push.
 blocks := neo_private.campaign_popup_blocks(actor,draft_row.draft->'blocks');
 if jsonb_typeof(blocks) is distinct from 'array' or jsonb_array_length(blocks)=0
  or jsonb_typeof(draft_row.draft->'blocks') is distinct from 'array'
  or jsonb_array_length(blocks)<>jsonb_array_length(draft_row.draft->'blocks')
  or exists(select 1 from jsonb_array_elements(draft_row.draft->'blocks') b
    where coalesce(b->>'type','') not in ('text','link','image','file')) then
  raise exception 'app_operation_content_unverified' using errcode='55000';
 end if;
 if exists(select 1 from jsonb_array_elements(draft_row.draft->'blocks') b where b->>'type' in ('image','file')) then
  if not gate.media_verified
   or to_regprocedure('neo_private.connect_ai_validate_rich_blocks(uuid,jsonb)') is null then
   raise exception 'app_operation_media_unverified' using errcode='55000';
  end if;
  perform neo_private.connect_ai_validate_rich_blocks(actor,draft_row.draft->'blocks');
  select coalesce(jsonb_agg(jsonb_build_object('block_id',b.value->>'id','ordinal',b.ordinality,
    'sha256',t.sha256,'version',t.storage_version,'mime',t.mime,'size',t.size_bytes) order by b.ordinality),'[]')
    into media_manifest
   from jsonb_array_elements(draft_row.draft->'blocks') with ordinality b
   join neo_private.connect_ai_media_tickets t on t.owner_id=actor and t.state='stored' and
    b.value->>'media_path'=actor::text||'/'||t.id::text||
     case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
   where b.value->>'type' in ('image','file');
  if jsonb_array_length(media_manifest) is distinct from
   (select count(*)::integer from jsonb_array_elements(draft_row.draft->'blocks') b where b->>'type' in ('image','file'))
  then raise exception 'app_operation_media_unverified' using errcode='55000'; end if;
 end if;
 if settings->'push_requested'='true'::jsonb then
  select left(coalesce(string_agg(b.value->>'text',E'\n\n' order by b.ordinality),''),2000) into push_body
   from jsonb_array_elements(blocks) with ordinality b;
  if btrim(push_body)='' then push_body:='Conteúdo da campanha'; end if;
 end if;

 if action_name='app_schedule' then
  scheduled_local := nullif(draft_row.draft->>'planned_local','');
  starts_at := neo_private.campaign_wall_time(scheduled_local,'America/Sao_Paulo');
  if starts_at is null or starts_at<=clock_timestamp() or starts_at>clock_timestamp()+interval '90 days' then
   raise exception 'app_operation_time_invalid' using errcode='22023';
  end if;
 elsif nullif(draft_row.draft->>'planned_local','') is not null then
  raise exception 'app_operation_remove_schedule_first' using errcode='22023';
 end if;
 ends_at := neo_private.campaign_wall_time(nullif(settings->>'ends_local',''),'America/Sao_Paulo');
 if ends_at is not null and ends_at <= coalesce(starts_at,clock_timestamp()) then
  raise exception 'app_operation_time_invalid' using errcode='22023';
 end if;
 snapshot := jsonb_build_object('action',action_name,'environment','production','campaign_id',campaign_key,
  'publication_id',publication_key,'revision',draft_row.revision,'draft',draft_row.draft,
  'blocks',blocks,'media_manifest',media_manifest,'push_body',push_body,'settings',settings,'planned_local',scheduled_local,
  'starts_at_epoch',extract(epoch from starts_at),'ends_at_epoch',extract(epoch from ends_at),'timezone','America/Sao_Paulo');
 fingerprint_value := encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
 if proposed.id is not null and proposed.fingerprint is distinct from fingerprint_value then
  raise exception 'app_operation_preview_changed' using errcode='40001';
 end if;

 if p_phase='preview' and proposed.id is null then
  insert into neo_private.connect_production_operation_previews(owner_id,intent,fingerprint,expires_at)
  values(actor,intent,fingerprint_value,clock_timestamp()+interval '5 minutes') returning * into proposed;
 elsif p_phase='review' then
  update neo_private.connect_production_operation_previews set reviewed_browser_session=session_key,
   browser_session=null,armed_at=null where id=proposed.id;
 elsif p_phase='arm' then
  if proposed.reviewed_browser_session is distinct from session_key then
   raise exception 'app_operation_browser_review_required' using errcode='42501';
  end if;
  update neo_private.connect_production_operation_previews set browser_session=session_key,armed_at=clock_timestamp()
   where id=proposed.id;
  return jsonb_build_object('state','armed');
 elsif p_phase='confirm' then
  perform 1 from neo_private.campaign_dispatch_config where singleton and app_enabled for share;
  if not found then raise exception 'app_operation_native_disabled' using errcode='55000'; end if;
  -- The existing unique index also prevents reuse of the same TOTP event by a WhatsApp operation.
  update neo_private.connect_production_operation_previews set confirmed_totp_at=totp_at where id=proposed.id;
  receipt := public.neo_campaign_central_v1(case when action_name='app_schedule' then 'app_schedule' else 'app_publish' end,
   jsonb_build_object('campaign_id',campaign_key,'publication_id',publication_key,'revision',draft_row.revision,
    'request_id',proposed.id,'confirmed',true,'local_time',scheduled_local));
  if receipt->>'batch_id' is distinct from proposed.id::text then
   raise exception 'app_operation_native_receipt_invalid' using errcode='55000';
  end if;
  receipt := jsonb_build_object('state','registered','batch_id',proposed.id,
   'action',action_name,'publication_id',publication_key,'revision',draft_row.revision,'planned_local',scheduled_local);
  update neo_private.connect_production_operation_previews set result=receipt where id=proposed.id;
  return receipt;
 end if;

 return (snapshot-'draft')||jsonb_build_object('id',proposed.id,'expires_at',proposed.expires_at,
  'title',draft_row.draft->'title','fingerprint',fingerprint_value);
end;
$$;
revoke all on function public.neo_campaign_app_operation_browser_v1(text,jsonb) from public, anon, service_role;
grant execute on function public.neo_campaign_app_operation_browser_v1(text,jsonb) to authenticated;
commit;
