begin;
do $guard$ begin
 if md5(pg_get_functiondef('public.neo_campaign_dispatch_admin_v1(text,jsonb)'::regprocedure))<>'3c1098bc4c3bdcd73bae47e1ebfb0df9' then raise exception 'Definição inesperada: public.neo_campaign_dispatch_admin_v1(text,jsonb)';end if;
 if md5(pg_get_functiondef('public.neo_campaign_push_claim()'::regprocedure))<>'35b2b86fde5a7dc53e43abea36a988b7' then raise exception 'Definição inesperada: public.neo_campaign_push_claim()';end if;
end $guard$;
alter table neo_private.campaign_app_official_control add column push_enabled_014 boolean not null default false;
alter table neo_private.campaign_push_delivery add column publication_editor_id uuid;
create unique index campaign_push_delivery_editor_device_014 on neo_private.campaign_push_delivery(publication_editor_id,device_id)
 where publication_editor_id is not null;
create function neo_private.campaign_official_push_enabled_014() returns boolean language sql stable set search_path=pg_catalog as $$
 select coalesce((select push_enabled_014 from neo_private.campaign_app_official_control where singleton),false)
$$;
revoke all on function neo_private.campaign_official_push_enabled_014() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.neo_campaign_dispatch_admin_v1(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 target uuid;
 key uuid;
 v neo_private.campaign_editor_versions;
 intent neo_private.campaign_dispatch_batch;
 config neo_private.campaign_dispatch_config;
 response jsonb;
 start_at timestamptz;
 occurrences integer;
 destination record;
 dest_count int;
 payload text;
 desired_revision int;
 audience_kind text;
 request_data jsonb;
 app_settings jsonb;
 rendered_blocks jsonb;
 app_end timestamptz;
 official_app_enabled boolean;
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'campaign_dispatch_admin_required' using errcode='42501';
 end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'invalid_payload' using errcode='22023'; end if;
 select * into strict config from neo_private.campaign_dispatch_config for share;
 select enabled into strict official_app_enabled from neo_private.campaign_app_official_control where singleton for share;
 if p_action in ('publish_app','cancel_app','reschedule_app') and coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then raise exception 'official_app_issuer_required' using errcode='42501';end if;
 if p_action='diagnostics' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.last_seen desc nulls last),'[]') into response from (
   select d.id,d.label,d.state,d.last_seen,d.version,p.bridge_version,c.status session_status,
     c.last_synced_at,
     (d.state='approved' and d.last_seen>now()-interval '90 seconds' and p.seen_at>now()-interval '90 seconds'
       and p.session_ready and c.status='connected' and c.last_seen_at>now()-interval '90 seconds'
       and c.last_synced_at>now()-interval '24 hours' and not (select paused from neo_private.connect_config)) is true as ready
   from neo_private.connect_devices d
   left join neo_private.campaign_dispatch_presence p on p.device_id=d.id
   left join neo_private.connect_wa_connections c on c.id=p.connection_id and c.device_id=d.id
   where d.owner_id=actor order by d.last_seen desc nulls last limit 30
  ) x;
  return jsonb_build_object('devices',response,'whatsapp_enabled',config.whatsapp_enabled,'app_enabled',official_app_enabled,'app_official_push',neo_private.campaign_official_push_enabled_014(),'app_rich_popup',true,'app_product_gallery',true);
 end if;
 if p_action='review' then
  select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]') into response from (
   select distinct on (ev.editor_id) ev.campaign_id,ev.channel,ev.revision,ev.created_at,c.title,
     jsonb_array_length(ev.draft->'groups') as destinations,
     ev.draft->>'planned_local' as planned_local,ev.draft->>'timezone' as timezone,
     case when c.structured_review_only and exists(
       select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=ev.editor_id)
       then 'tracking' when c.structured_review_only then 'blocked' else 'app' end as state
   from neo_private.campaign_editor_versions ev
   join neo_private.campaigns c on c.id=ev.campaign_id
   where ev.owner_id=actor
   order by ev.editor_id,ev.revision desc
  ) x;
  return response;
 end if;
 if p_action='app_status' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at desc),'[]') into response from (
   select b.id,c.title,c.status,c.starts_at,c.push_requested,b.cancelled_at
   from neo_private.campaign_dispatch_batch b
   join neo_private.campaign_editor_versions ev on ev.editor_id=b.editor_id and ev.revision=b.revision and ev.channel='app'
   join neo_private.campaigns c on c.id=ev.campaign_id
   where b.owner_id=actor and b.editor_id=(p_data->>'editor_id')::uuid
   order by c.starts_at desc limit 20
  ) x;
  return response;
 end if;
 if p_action='status' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.scheduled_at,x.id),'[]') into response from (
   select p.id,p.dispatch_batch,p.dispatch_jid,p.dispatch_state,p.dispatch_attempts,p.scheduled_at,
     p.dispatch_due,p.dispatch_cancel_requested,
     (select coalesce(jsonb_agg(to_jsonb(h) order by h.id desc),'[]') from (
       select a.id,a.event,a.receipt_id,a.recorded_at from neo_private.campaign_dispatch_audit a
       where a.publication_id=p.id order by a.id desc limit 25) h) as attempts
   from neo_private.campaign_wa_publications p
   join neo_private.campaign_dispatch_batch b on b.id=p.dispatch_batch and b.owner_id=actor
   where (p_data->>'batch_id' is null or b.id=(p_data->>'batch_id')::uuid)
     and (p_data->>'editor_id' is null or b.editor_id=(p_data->>'editor_id')::uuid)
   order by p.scheduled_at desc,p.id limit 180
  ) x;
  return response;
 end if;
 if p_action in ('cancel_app','reschedule_app') then
  key:=(p_data->>'batch_id')::uuid;
  select * into intent from neo_private.campaign_dispatch_batch b
   where b.id=key and b.owner_id=actor and b.manifest->>'action'='publish_app' for update;
  if not found then raise exception 'campaign_batch_unavailable' using errcode='42501'; end if;
  if not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id where p.id=intent.editor_id and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null) then raise exception 'official_app_central_scope_required' using errcode='42501';end if;
  if p_action='cancel_app' and intent.cancelled_at is not null then return jsonb_build_object('ok',true); end if;
  select * into strict v from neo_private.campaign_editor_versions ev
   where ev.editor_id=intent.editor_id and ev.revision=intent.revision and ev.channel='app';
  if p_action='reschedule_app' then
   if not official_app_enabled or not neo_private.campaign_parent_enabled(intent.editor_id,'app') then raise exception 'campaign_channel_disabled' using errcode='42501'; end if;
   start_at:=neo_private.campaign_wall_time(p_data->>'local_time','America/Sao_Paulo');
   if start_at is null or start_at<=now() or start_at>now()+interval '90 days' then
    raise exception 'campaign_schedule_invalid' using errcode='22023';
   end if;
  end if;
  update neo_private.campaigns c set updated_at=now(),
    status=case when p_action='cancel_app' then 'paused' else c.status end,
    starts_at=case when p_action='reschedule_app' then start_at else c.starts_at end
   where c.id=v.campaign_id and c.status='active' and c.starts_at>now();
  if not found then raise exception 'campaign_schedule_no_longer_editable' using errcode='40001'; end if;
  if p_action='cancel_app' then
   update neo_private.campaign_dispatch_batch set cancelled_at=now() where id=key;
  end if;
  return jsonb_build_object('ok',true);
 end if;
 if p_action in ('cancel','reschedule') then
  key:=(p_data->>'batch_id')::uuid;
  perform 1 from neo_private.campaign_dispatch_batch b where b.id=key and b.owner_id=actor for update;
  if not found then raise exception 'campaign_batch_unavailable' using errcode='42501'; end if;
  if p_action='reschedule' then
   start_at:=neo_private.campaign_wall_time(p_data->>'local_time','America/Sao_Paulo');
   if start_at is null or start_at<=now() or start_at>now()+interval '90 days' then
    raise exception 'campaign_schedule_invalid' using errcode='22023';
   end if;
   -- Per occurrence. Active leases have to finish or expire before editing.
   update neo_private.campaign_wa_publications p set dispatch_due=start_at
     where p.dispatch_batch=key and p.id=(p_data->>'publication_id')::uuid and p.dispatch_state='waiting'
       and p.dispatch_due>now() returning p.id into target;
   if not found then raise exception 'campaign_schedule_no_longer_editable' using errcode='40001'; end if;
   insert into neo_private.campaign_dispatch_audit(publication_id,event,actor_id) values(target,'rescheduled',actor);
  else
   with cancelled as (
    update neo_private.campaign_wa_publications p set dispatch_cancel_requested=true,
      dispatch_state=case when dispatch_state='started' then 'started' else 'cancelled' end
    where p.dispatch_batch=key and dispatch_state in ('waiting','leased','started') and not dispatch_cancel_requested
    returning id,dispatch_state
   ) insert into neo_private.campaign_dispatch_audit(publication_id,event,actor_id)
     select id,case when dispatch_state='started' then 'cancel_requested' else 'cancelled' end,actor from cancelled;
  end if;
  return jsonb_build_object('ok',true);
 end if;

 if p_action is null or p_action not in ('schedule_whatsapp','publish_app') then
  raise exception 'campaign_action_unavailable' using errcode='22023';
 end if;
 target:=(p_data->>'editor_id')::uuid;
 key:=(p_data->>'request_id')::uuid;
 desired_revision:=(p_data->>'revision')::int;
 if target is null or key is null or desired_revision is null then raise exception 'campaign_ids_required' using errcode='22023'; end if;
 request_data:=p_data||jsonb_build_object('action',p_action);
 perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||target,0));
 select * into intent from neo_private.campaign_dispatch_batch b where b.id=key;
 if found then
  if intent.owner_id<>actor or intent.manifest<>request_data then raise exception 'campaign_request_conflict' using errcode='23505'; end if;
  return jsonb_build_object('batch_id',key);
 end if;
 select * into v from neo_private.campaign_editor_versions x
 where x.editor_id=target and x.owner_id=actor order by x.revision desc limit 1;
 if not found or v.revision<>desired_revision then raise exception 'campaign_revision_changed' using errcode='40001'; end if;
 if (p_action='schedule_whatsapp' and (not config.whatsapp_enabled or v.channel<>'whatsapp'))
    or (p_action='publish_app' and (not official_app_enabled or v.channel<>'app')) then
  raise exception 'campaign_channel_disabled' using errcode='42501';
 end if;
 if p_action='publish_app' then
  if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  if not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id where p.id=v.editor_id and p.campaign_id=v.source_id and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null and g.paused_at is null)
   or not neo_private.campaign_parent_enabled(v.editor_id,'app') then raise exception 'official_app_central_scope_required' using errcode='42501';end if;
  if (coalesce((v.draft->'app_settings'->>'push_requested')::boolean,false) or coalesce((p_data->>'push')::boolean,false) or v.draft->'app_settings'->'popup_enabled'='false'::jsonb) and not neo_private.campaign_official_push_enabled_014() then raise exception 'official_app_popup_only' using errcode='42501';end if;
  if p_data->>'local_time' is not null and p_data->>'local_time' is distinct from v.draft->>'planned_local' then raise exception 'campaign_app_time_changed' using errcode='40001';end if;
  if exists(select 1 from jsonb_array_elements(v.draft->'blocks') b where b->>'type'='product_draft') then
   if not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
     where p.id=v.editor_id and p.campaign_id=v.source_id and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null and g.paused_at is null)
   then raise exception 'official_app_product_scope_required' using errcode='42501';end if;
   rendered_blocks:=neo_private.campaign_product_app_blocks(actor,v.draft->'blocks');
  else
   rendered_blocks:=neo_private.campaign_popup_blocks(actor,v.draft->'blocks');
  end if;
  select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into payload from jsonb_array_elements(rendered_blocks) x where x->>'type' is distinct from 'product_draft';
  if btrim(payload)='' then payload:='Conteúdo da campanha';end if;
 else
 -- Only content with an end-to-end transport proof can enter the dispatch lane.
 if exists(select 1 from jsonb_array_elements(v.draft->'blocks') b where b->>'type'<>'text') then
  raise exception 'campaign_requires_text_only' using errcode='22023';
 end if;
 select btrim(string_agg(b->>'text',E'\n\n' order by pos)) into payload
 from jsonb_array_elements(v.draft->'blocks') with ordinality x(b,pos);
 if payload ~* '(https?://|www[.]|/storage/v1/|[?&](token|signature|apikey)=)' then
  raise exception 'campaign_links_require_revalidation' using errcode='22023';
 end if;
 if coalesce(length(payload),0) not between 1 and 2000 then raise exception 'campaign_text_limit' using errcode='22023'; end if;
 end if;
 start_at:=coalesce(neo_private.campaign_wall_time(p_data->>'local_time','America/Sao_Paulo'),now());
 if start_at<now()-interval '1 minute' or start_at>now()+interval '90 days' then raise exception 'campaign_schedule_invalid' using errcode='22023'; end if;
 occurrences:=coalesce((p_data->>'weekly_count')::int,1);
 if occurrences not between 1 and 6 then raise exception 'campaign_recurrence_limit' using errcode='22023'; end if;

 if p_action='publish_app' then
  if occurrences<>1 then raise exception 'campaign_app_recurrence_unavailable' using errcode='22023'; end if;
  audience_kind:=v.draft->>'audience';
  app_settings:=coalesce(v.draft->'app_settings',jsonb_build_object('audience',case when audience_kind='all' then 'all' else 'plan' end,
    'targets',case when audience_kind='all' then '[]'::jsonb else jsonb_build_array(audience_kind) end,
    'popup_enabled',true,'push_requested',coalesce((p_data->>'push')::boolean,false),'frequency_hours',24,'max_views',1,'priority',0,
    'weekdays','[0,1,2,3,4,5,6]'::jsonb,'opens_at','00:00','closes_at','24:00','ends_local',''));
  if not neo_private.campaign_app_settings_valid(app_settings) then raise exception 'campaign_app_settings_invalid' using errcode='22023';end if;
  app_end:=neo_private.campaign_wall_time(nullif(app_settings->>'ends_local',''),'America/Sao_Paulo');
  if app_end is not null and app_end<=start_at then raise exception 'campaign_app_end_invalid' using errcode='22023';end if;
  -- Keep the existing matching and push opt-in mechanism; only activate via existing disabled-by-default gate.
  update neo_private.campaigns set structured_review_only=false,status='active',title=v.draft->>'title',
    body=payload,rich_blocks=rendered_blocks,starts_at=start_at,ends_at=app_end,timezone='America/Sao_Paulo',
    audience=app_settings->>'audience',targets=array(select jsonb_array_elements_text(app_settings->'targets')),
    weekdays=array(select jsonb_array_elements_text(app_settings->'weekdays')::integer),
    opens_at=(app_settings->>'opens_at')::time,closes_at=(app_settings->>'closes_at')::time,
    frequency_hours=(app_settings->>'frequency_hours')::int,max_views=(app_settings->>'max_views')::int,priority=(app_settings->>'priority')::int,
    popup_enabled=(app_settings->>'popup_enabled')::boolean,push_requested=(app_settings->>'push_requested')::boolean,updated_at=now()
    where id=v.campaign_id and structured_review_only and status='draft';
  if not found then raise exception 'campaign_app_already_activated' using errcode='40001'; end if;
  insert into neo_private.campaign_dispatch_batch(id,owner_id,editor_id,revision,manifest) values(key,actor,target,v.revision,request_data);
  return jsonb_build_object('batch_id',key);
 end if;

 if exists(select 1 from neo_private.campaign_wa_publications p
   join neo_private.campaign_dispatch_batch b on b.id=p.dispatch_batch
   where b.editor_id=target and p.dispatch_state in ('waiting','leased','started')) then
   raise exception 'campaign_previous_schedule_pending' using errcode='40001';
 end if;
 dest_count:=jsonb_array_length(v.draft->'groups');
 if dest_count not between 1 and 30 or (select count(distinct split_part(g,':',2))
     from jsonb_array_elements_text(v.draft->'groups') g)<>dest_count then
  raise exception 'campaign_destination_limit' using errcode='22023';
 end if;
 insert into neo_private.campaign_dispatch_batch(id,owner_id,editor_id,revision,manifest) values(key,actor,target,v.revision,request_data);
 for destination in
  select split_part(g,':',1)::uuid connection_id,split_part(g,':',2) jid
  from jsonb_array_elements_text(v.draft->'groups') g
 loop
  if not exists(select 1 from neo_private.connect_wa_connections c
    join neo_private.connect_wa_selected_groups sg on sg.connection_id=c.id
    join neo_private.connect_devices d on d.id=c.device_id
    where c.id=destination.connection_id and sg.group_jid=destination.jid and c.owner_id=actor and d.state='approved') then
   raise exception 'campaign_destination_unavailable' using errcode='42501';
  end if;
  with created as (insert into neo_private.campaign_wa_publications(campaign_id,scheduled_at,timezone,status,
    dispatch_batch,dispatch_connection,dispatch_jid,dispatch_state,dispatch_due)
  select v.campaign_id, occurrence,'America/Sao_Paulo','cancelled',key,
    destination.connection_id,destination.jid,'waiting',occurrence
  from generate_series(0,occurrences-1) n
  cross join lateral (
    select ((start_at at time zone 'America/Sao_Paulo')+n*interval '7 days') at time zone 'America/Sao_Paulo' occurrence
  ) x returning id)
  insert into neo_private.campaign_dispatch_audit(publication_id,event,actor_id)
  select id,'scheduled',actor from created;
 end loop;
 return jsonb_build_object('batch_id',key);
end
$function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_push_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare result jsonb;
begin
 if coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role' is distinct from 'service_role'
 then raise exception 'Somente o worker.' using errcode='42501';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0));
 if neo_private.campaign_official_push_enabled_014() then
  insert into neo_private.campaign_push_delivery(campaign_id,device_id,expires_at,publication_editor_id)
  select candidate.campaign_id,candidate.device_id,candidate.expires_at,candidate.editor_id from (
   select distinct on (b.editor_id,d.id) c.id campaign_id,d.id device_id,
    least(now()+interval '1 hour',coalesce(c.ends_at,'infinity')) expires_at,b.editor_id,c.priority
   from neo_private.campaign_app_official_batches b
   join neo_private.campaigns c on c.id=b.publication_campaign_id
   cross join neo_private.campaign_push_opt_in o
   join neo_private.push_devices d on d.user_id=o.user_id
   left join neo_private.campaign_push_delivery existing on existing.publication_editor_id=b.editor_id and existing.device_id=d.id
   where c.push_requested and b.cancelled_at is null and neo_private.campaign_matches(c,d.user_id,now())
   and (existing.id is null or (existing.campaign_id<>c.id and existing.attempts=0 and existing.outcome is null))
   and exists(select 1 from public.neo_consents x where x.user_id=d.user_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
   and exists(select 1 from public.neo_profiles x where x.user_id=d.user_id)
   order by b.editor_id,d.id,b.starts_at desc,b.id
  ) candidate order by candidate.priority desc,candidate.campaign_id,candidate.device_id limit 100
  on conflict(publication_editor_id,device_id) where publication_editor_id is not null do update
   set campaign_id=excluded.campaign_id,expires_at=excluded.expires_at
   where campaign_push_delivery.outcome is null and campaign_push_delivery.attempts=0
   and campaign_push_delivery.campaign_id<>excluded.campaign_id;
 end if;
 insert into neo_private.campaign_push_delivery(campaign_id,device_id,expires_at)
 select c.id,d.id,least(now()+interval '1 hour',c.ends_at)
 from neo_private.campaigns c cross join neo_private.campaign_push_opt_in o
 join neo_private.push_devices d on d.user_id=o.user_id
 where not exists (select 1 from neo_private.campaign_app_official_batches b where b.publication_campaign_id=c.id)
 and c.status='active' and c.push_requested and neo_private.campaign_matches(c,d.user_id,now())
 and exists(select 1 from public.neo_consents x where x.user_id=d.user_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
 and exists(select 1 from public.neo_profiles x where x.user_id=d.user_id)
 and not exists(select 1 from neo_private.campaign_push_delivery j where j.campaign_id=c.id and j.device_id=d.id)
 order by c.priority desc,c.updated_at desc,c.id,d.id limit 100
 on conflict(campaign_id,device_id) do nothing;
 with picked as (
  select j.id from neo_private.campaign_push_delivery j join neo_private.push_devices d on d.id=j.device_id
  join neo_private.campaigns c on c.id=j.campaign_id
  join neo_private.campaign_push_opt_in o on o.user_id=d.user_id
  where current_setting('request.jwt.claims',true)::jsonb->>'role'='service_role'
   and c.status='active' and c.push_requested and neo_private.campaign_matches(c,d.user_id,now())
   and (j.publication_editor_id is null or (neo_private.campaign_official_push_enabled_014()
       and exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=j.publication_editor_id and b.publication_campaign_id=c.id and b.cancelled_at is null)))
   and j.outcome is null and j.attempts<3 and j.expires_at>now() and coalesce(j.lease_until,'-infinity')<now()
   and exists(select 1 from public.neo_consents x where x.user_id=d.user_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
  order by j.expires_at,j.id limit 20 for update of j skip locked
 ), claimed as (
  update neo_private.campaign_push_delivery j set lease_until=now()+interval '5 minutes',attempts=j.attempts+1
  from picked where j.id=picked.id returning j.id,j.device_id,j.publication_editor_id,j.campaign_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'endpoint',d.endpoint,'keys',d.keys,'kind','campaign',
  'official_campaign_id',case when j.publication_editor_id is not null then j.campaign_id end)),'[]')
 into result from claimed j join neo_private.push_devices d on d.id=j.device_id;
 return result;
end $function$
;
create function public.neo_campaign_official_push_check_014(p_id uuid) returns boolean
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 return neo_private.campaign_official_push_enabled_014() and exists(
  select 1 from neo_private.campaign_push_delivery j join neo_private.push_devices d on d.id=j.device_id
  join neo_private.campaigns c on c.id=j.campaign_id
  join neo_private.campaign_push_opt_in o on o.user_id=d.user_id
  join neo_private.campaign_app_official_batches b on b.editor_id=j.publication_editor_id and b.publication_campaign_id=c.id
  where j.id=p_id and j.outcome is null and j.expires_at>now() and j.lease_until>now()
    and b.cancelled_at is null and c.push_requested and neo_private.campaign_matches(c,d.user_id,now())
    and exists(select 1 from public.neo_profiles p where p.user_id=d.user_id)
    and exists(select 1 from public.neo_consents k where k.user_id=d.user_id and k.purpose='terms' and k.version='2026-11-v1' and k.granted)
 );
end $$;
revoke all on function public.neo_campaign_official_push_check_014(uuid) from public,anon,authenticated;
grant execute on function public.neo_campaign_official_push_check_014(uuid) to service_role;
create function public.neo_campaign_official_push_open_014(p_campaign uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); item neo_private.campaigns; receipt uuid;
begin
 if actor is null or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then
  raise exception 'campaign_access_required' using errcode='42501';end if;
 if not public.neo_has_consent('terms') or not exists(select 1 from public.neo_profiles p where p.user_id=actor)
  or not exists(select 1 from neo_private.campaign_push_opt_in o where o.user_id=actor) then return null;end if;
 select c.* into item from neo_private.campaigns c
 where c.id=p_campaign and c.push_requested and neo_private.campaign_matches(c,actor,now())
 and exists(select 1 from neo_private.campaign_push_delivery j join neo_private.push_devices d on d.id=j.device_id
    join neo_private.campaign_app_official_batches b on b.editor_id=j.publication_editor_id and b.publication_campaign_id=c.id
    where j.campaign_id=c.id and d.user_id=actor and j.attempts>0 and j.outcome is not distinct from 'sent' and b.cancelled_at is null);
 if not found then return null;end if;
 insert into neo_private.campaign_impressions(campaign_id,user_id) values(item.id,actor) returning id into receipt;
 return jsonb_build_object('impression',receipt,'body',item.body,'blocks',item.rich_blocks);
end $$;
revoke all on function public.neo_campaign_official_push_open_014(uuid) from public,anon,authenticated;
grant execute on function public.neo_campaign_official_push_open_014(uuid) to authenticated;
commit;
