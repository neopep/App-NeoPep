-- New attempts are explicit, isolated, immutable and limited to one per original group.
do $guard$ begin
 if md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'9528bc1db0ad9b65802e368514a79797'
 or md5(pg_get_functiondef('public.neo_campaign_wa_retry_preview_v1(uuid,text)'::regprocedure))<>'f744841a37c98f61e43f29974a6d1ecc'
 or md5(pg_get_functiondef('neo_private.campaign_central_guard()'::regprocedure))<>'106dc70c3395a182f40b9293674f84c3'
 or md5(pg_get_functiondef('neo_private.campaign_product_wa_recheck_v1(uuid)'::regprocedure))<>'24d67dae6cff5efa91a90fb91fef2b7a'
 then raise exception 'retry_contract_changed';end if;
end $guard$;
create table neo_private.campaign_wa_group_retries(
 batch_id uuid primary key references neo_private.campaign_wa_rich_batches(id) deferrable initially deferred,
 source_batch uuid not null references neo_private.campaign_wa_rich_batches(id),owner_id uuid not null,
 destination text not null check(destination~'^[a-f0-9-]{36}:[0-9-]{1,64}@g[.]us$'),fingerprint text not null check(fingerprint~'^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),unique(source_batch,destination),check(batch_id<>source_batch)
);
alter table neo_private.campaign_wa_group_retries enable row level security;
revoke all on neo_private.campaign_wa_group_retries from public,anon,authenticated;
create function neo_private.campaign_wa_group_retry_action(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path to 'pg_catalog'
as $retry$
declare actor uuid:=auth.uid(); src neo_private.campaign_wa_rich_batches; rr neo_private.campaign_wa_group_retries; pub neo_private.campaign_central_publications; par neo_private.campaign_central_groups; pr jsonb; msg jsonb; seq integer:=0; source_id uuid; req uuid; dest text; fp text; conn uuid; jid text;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then raise exception 'retry_admin_required' using errcode='42501';end if;
 if p_action not in ('retry_preview','retry_commit') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'retry_invalid_action' using errcode='22023';end if;
 source_id:=(p_data->>'batch_id')::uuid;dest:=p_data->>'destination';req:=(p_data->>'request_id')::uuid;fp:=p_data->>'fingerprint';
 if source_id is null or coalesce(dest,'') !~ '^[a-f0-9-]{36}:[0-9-]{1,64}@g[.]us$' then raise exception 'retry_invalid_destination' using errcode='22023';end if;
 conn:=split_part(dest,':',1)::uuid;jid:=split_part(dest,':',2);
 select * into src from neo_private.campaign_wa_rich_batches where id=source_id and owner_id=actor;
 if not found then raise exception 'retry_batch_unavailable' using errcode='42501';end if;
 select * into par from neo_private.campaign_central_groups where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor and archived_at is null and deleted_at is null for update;
 if not found then raise exception 'retry_parent_unavailable' using errcode='42501';end if;
 select * into pub from neo_private.campaign_central_publications where campaign_id=par.campaign_id and editor_id=src.editor_id and id=(p_data->>'publication_id')::uuid and deleted_at is null for update;
 if not found then raise exception 'retry_publication_unavailable' using errcode='42501';end if;
 if exists(select 1 from neo_private.campaign_wa_group_retries where batch_id=source_id) then return jsonb_build_object('eligible',false,'reason','retry_already_attempted');end if;
 if p_action='retry_commit' then
  if p_data->'confirmed' is distinct from 'true'::jsonb or req is null or coalesce(fp,'') !~ '^[a-f0-9]{64}$' then raise exception 'retry_confirmation_required' using errcode='42501';end if;
  if not pg_try_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0)) then raise exception 'campaign_pause_busy' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  select * into src from neo_private.campaign_wa_rich_batches where id=source_id and owner_id=actor for update;
  perform 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=source_id and m.connection_id=conn and m.group_jid=jid order by m.sequence for update;
 end if;
 select * into rr from neo_private.campaign_wa_group_retries where source_batch=source_id and destination=dest;
 if found then
  if p_action='retry_commit' and rr.owner_id=actor and rr.fingerprint=fp then return jsonb_build_object('batch_id',rr.batch_id,'reused',true);end if;
  return jsonb_build_object('eligible',false,'reason','retry_already_attempted');
 end if;
 pr:=public.neo_campaign_wa_retry_preview_v1(source_id,dest);
 if p_action='retry_preview' then return pr||jsonb_build_object('dispatch_allowed',coalesce(pr->'eligible'='true'::jsonb,false),'reason',case when pr->'eligible'='true'::jsonb then 'confirmation_required' else pr->>'reason' end);end if;
 if pr->'eligible' is distinct from 'true'::jsonb or pr->>'fingerprint' is distinct from fp then raise exception 'retry_preview_changed' using errcode='40001';end if;
 if not coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false) or not neo_private.campaign_wa_official_ready(actor,conn,jid) then raise exception 'retry_connect_not_ready' using errcode='42501';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where id=req) then raise exception 'retry_request_conflict' using errcode='23505';end if;
 insert into neo_private.campaign_wa_group_retries(batch_id,source_batch,owner_id,destination,fingerprint) values(req,source_id,actor,dest,fp);
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint) values(req,actor,src.editor_id,src.revision,now(),fp);
 for msg in select value from jsonb_array_elements(pr->'messages') loop
  seq:=seq+1;
  insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name)
  values(req,actor,seq,conn,jid,now(),msg->>'kind',msg->>'body',msg->>'media_bucket',msg->>'media_path',msg->>'original_mime',msg->>'original_name');
 end loop;
 insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(par.campaign_id,pub.id,actor,'retry_group',src.revision);
 return jsonb_build_object('batch_id',req,'message_count',seq);
end $retry$;
revoke all on function neo_private.campaign_wa_group_retry_action(text,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION neo_private.campaign_central_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare linked neo_private.campaign_central_publications;
begin
 select * into linked from neo_private.campaign_central_publications where editor_id=new.editor_id for update;
 if not found then return new; end if;
 if tg_table_name='campaign_wa_rich_batches' and not neo_private.campaign_parent_enabled(linked.editor_id,'whatsapp') then
  raise exception 'campaign_group_paused' using errcode='55000';end if;
 if linked.deleted_at is not null then
  raise exception 'campaign_publication_deleted' using errcode='55000';
 end if;

 if tg_table_name='campaign_dispatch_batch' then
  raise exception 'campaign_central_requires_rich_dispatch' using errcode='55000';
 end if;
 if tg_table_name='campaign_wa_rich_batches' then
 if exists(select 1 from neo_private.campaign_wa_group_retries r join neo_private.campaign_wa_rich_batches src on src.id=r.source_batch
  where r.batch_id=new.id and r.owner_id=new.owner_id and src.owner_id=new.owner_id and src.editor_id=new.editor_id and src.revision=new.revision
   and src.cancelled_at is null and r.fingerprint=new.fingerprint) then return new;end if;
 end if;
 if exists(select 1 from neo_private.campaign_central_groups where campaign_id=linked.campaign_id and archived_at is not null)
   or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=linked.editor_id)
   or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=linked.editor_id
      and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m
        where m.batch_id=b.id and m.state<>'cancelled'))) then
  raise exception 'campaign_central_publication_locked' using errcode='55000';
 end if;
 if tg_table_name='campaign_wa_rich_batches' and exists(select 1 from neo_private.campaign_editor_versions v
    where v.editor_id=linked.editor_id and v.revision>new.revision) then
  raise exception 'campaign_central_revision_changed' using errcode='40001';
 end if;
 return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION neo_private.campaign_product_wa_recheck_v1(p_batch uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare a neo_private.campaign_product_wa_approvals; rr neo_private.campaign_wa_group_retries; pr jsonb;
begin
 select * into rr from neo_private.campaign_wa_group_retries where batch_id=p_batch;
 if found then
  if rr.owner_id is distinct from auth.uid() then return false;end if;
  pr:=public.neo_campaign_wa_retry_preview_v1(rr.source_batch,rr.destination);
  return coalesce(pr->'eligible'='true'::jsonb and pr->>'fingerprint'=rr.fingerprint,false);
 end if;
 select * into a from neo_private.campaign_product_wa_approvals where batch_id=p_batch;
 if not found then return true;end if;
 if a.owner_id is distinct from auth.uid() or not coalesce((select enabled from neo_private.campaign_product_wa_control where singleton),false)
 then return false;end if;
 pr:=neo_private.campaign_product_wa_plan_v1(a.editor_id,a.revision,a.scheduled,true);
 return coalesce(pr->'preview_valid'='true'::jsonb and pr->>'confirmation_fingerprint'=a.fingerprint,false);
exception when others then return false;
end $function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_central_v1(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
<<rename>>
declare
 actor uuid:=auth.uid();
 parent neo_private.campaign_central_groups;
 publication neo_private.campaign_central_publications;
 latest neo_private.campaign_editor_versions;
 private_latest neo_private.campaign_product_revisions;
 scheduled_product boolean;
 previous_approval neo_private.campaign_product_wa_approvals;
 campaign_key uuid;
 publication_key uuid;
 request_key uuid;
 title text;
 args jsonb;
 result jsonb;
 event_name text;
 due text;
 previous_batch uuid;
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false)
    or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then
  raise exception 'campaign_central_admin_required' using errcode='42501';
 end if;
 if jsonb_typeof(p_data) is distinct from 'object' then
  raise exception 'campaign_central_invalid_payload' using errcode='22023';
 end if;


 if p_action='copy_capabilities' then
  if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'campaign_copy_admin_required' using errcode='42501';end if;
  return jsonb_build_object('enabled',true);
 end if;
 if p_action='copy_channel' then
  return neo_private.campaign_copy_channel(p_data);
 end if;
 if left(p_action,4)='app_' then
  return neo_private.campaign_app_central(substr(p_action,5),p_data);
 end if;
 if p_action in ('retry_preview','retry_commit') then return neo_private.campaign_wa_group_retry_action(p_action,p_data);end if;
 if p_action='pause_capabilities' then return jsonb_build_object('enabled',true,'structured_only',true);end if;
 if p_action='set_enabled' then return neo_private.campaign_group_set_enabled('whatsapp',p_data);end if;
 if p_action='shared_queue' then
  return neo_private.campaign_shared_queue(p_data);
 end if;
 if p_action in ('review_capabilities','review_list','review_schedule','review_publish','review_approve','review_reject') then
  return neo_private.campaign_wa_review_action(p_action,p_data);
 end if;
 if p_action='legacy_set_enabled' then return neo_private.campaign_manual_set_enabled(p_data);end if;
 if p_action='legacy_states' then
  if jsonb_typeof(p_data->'ids') is distinct from 'array' then
   raise exception 'campaign_manual_invalid_ids' using errcode='22023';
  end if;
  if jsonb_array_length(p_data->'ids')>50 then
   raise exception 'campaign_manual_invalid_ids' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',o.campaign_id,
    'deleted',o.deleted_at is not null,'status',c.status,'can_toggle',o.owner_id=actor and o.deleted_at is null
      and c.whatsapp_enabled and c.status<>'archived' and c.structured_review_only is not true and not c.push_requested and not c.popup_enabled
      and not exists(select 1 from neo_private.campaign_central_groups g where g.campaign_id=c.id)
      and not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=c.id)
      and not exists(select 1 from neo_private.campaign_editor_versions v where v.campaign_id=c.id),
      'can_delete',o.owner_id=actor and o.deleted_at is null
      and c.structured_review_only is not true and not c.push_requested and not c.popup_enabled
      and not exists(select 1 from neo_private.campaign_central_groups g where g.campaign_id=c.id)
      and not exists(select 1 from neo_private.campaign_editor_versions v where v.campaign_id=c.id)))
   from neo_private.campaign_manual_ownership o join neo_private.campaigns c on c.id=o.campaign_id
   where o.campaign_id in (select value::uuid from jsonb_array_elements_text(p_data->'ids'))
   and (o.owner_id=actor or o.deleted_at is not null)),'[]'::jsonb);
 end if;
 if p_action='delete_legacy' then
  if p_data->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'campaign_manual_confirmation_required' using errcode='22023';
  end if;
  campaign_key:=(p_data->>'campaign_id')::uuid;
  perform 1 from neo_private.campaigns where id=campaign_key and whatsapp_enabled
   and structured_review_only is not true and not push_requested and not popup_enabled for update;
  if not found then raise exception 'campaign_manual_not_eligible' using errcode='42501';end if;
  perform 1 from neo_private.campaign_manual_ownership where campaign_id=campaign_key and owner_id=actor for update;
  if not found then raise exception 'campaign_manual_owner_required' using errcode='42501';end if;
  if exists(select 1 from neo_private.campaign_manual_ownership where campaign_id=campaign_key and deleted_at is not null) then
   return jsonb_build_object('deleted',true);
  end if;
  if exists(select 1 from neo_private.campaign_central_groups where campaign_id=campaign_key)
   or exists(select 1 from neo_private.campaign_editor_versions where campaign_id=campaign_key) then
   raise exception 'campaign_manual_use_central' using errcode='55000';
  end if;
  perform 1 from neo_private.campaign_wa_publications where campaign_id=campaign_key order by id for update;
  if exists(select 1 from neo_private.campaign_wa_publications where campaign_id=campaign_key
    and dispatch_state in ('waiting','leased','started','uncertain')) then
   raise exception 'campaign_manual_dispatch_unresolved' using errcode='55000';
  end if;
  update neo_private.campaign_wa_publications set status='cancelled',remind=false
   where campaign_id=campaign_key and dispatch_batch is null and status='pending';
  update neo_private.campaigns set status='archived',updated_at=now() where id=campaign_key;
  update neo_private.campaign_manual_ownership set deleted_at=now(),deleted_by=actor
   where campaign_id=campaign_key;
  return jsonb_build_object('deleted',true);
 end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc,c.campaign_id)
   from (select g.campaign_id,g.created_at,g.archived_at,g.paused_at,c.title,
    (select x.source_channel from neo_private.campaign_channel_copies x where x.target_id=g.campaign_id and x.owner_id=actor) origin_channel,
    (select count(*) from neo_private.campaign_central_publications pub where pub.campaign_id=g.campaign_id and pub.deleted_at is null) as publications,
    (select min(b.due_at) from neo_private.campaign_central_publications pub
      join neo_private.campaign_wa_rich_batches b on b.editor_id=pub.editor_id and b.owner_id=actor
      where pub.campaign_id=g.campaign_id and pub.deleted_at is null and b.cancelled_at is null and b.due_at>now()) as next_at,
    (select count(distinct pub.id) from neo_private.campaign_central_publications pub
     join neo_private.campaign_wa_rich_batches b on b.editor_id=pub.editor_id and b.owner_id=actor
     join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id
     where pub.campaign_id=g.campaign_id and pub.deleted_at is null and m.state in ('waiting','leased','started')) as pending,
    (select count(distinct pub.id) from neo_private.campaign_central_publications pub
     join neo_private.campaign_wa_rich_batches b on b.editor_id=pub.editor_id and b.owner_id=actor
     join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id
     where pub.campaign_id=g.campaign_id and pub.deleted_at is null and m.state in ('uncertain','refused')) as problems,
    (select count(*) from neo_private.campaign_central_publications pub
      where pub.campaign_id=g.campaign_id and pub.deleted_at is null and not exists
        (select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=pub.editor_id and b.owner_id=actor)) as drafts
    from neo_private.campaign_central_groups g join neo_private.campaigns c on c.id=g.campaign_id
    where g.owner_id=actor and g.deleted_at is null order by g.created_at desc,g.campaign_id
    limit 50 offset greatest(coalesce((p_data->>'offset')::integer,0),0)) c),'[]'::jsonb);
 end if;

 campaign_key:=(p_data->>'campaign_id')::uuid;
 request_key:=(p_data->>'request_id')::uuid;
 if p_action='adopt' then
  select * into latest from neo_private.campaign_editor_versions v where v.campaign_id=campaign_key
   and v.owner_id=actor and v.channel='whatsapp' order by v.revision desc limit 1;
  if not found or not exists(select 1 from neo_private.campaigns where id=campaign_key and structured_review_only) then
   raise exception 'campaign_central_adoption_unavailable' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-central-adopt:'||latest.editor_id::text,0));
  select pub.campaign_id into campaign_key from neo_private.campaign_central_publications pub
   where pub.editor_id=latest.editor_id;
  if found then return jsonb_build_object('campaign_id',campaign_key); end if;
  campaign_key:=latest.campaign_id;
  insert into neo_private.campaign_central_groups(campaign_id,owner_id,request_id) values(campaign_key,actor,campaign_key);
  insert into neo_private.campaign_central_publications(id,campaign_id,editor_id,source_id)
   values(latest.editor_id,campaign_key,latest.editor_id,latest.source_id);
  return jsonb_build_object('campaign_id',campaign_key);
 end if;
 if p_action='create' then
  title:=btrim(p_data->>'title');
  if request_key is null or title is null or length(title) not between 1 and 120 then
   raise exception 'campaign_central_invalid_title' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-central:'||actor::text||':'||request_key::text,0));
  select * into parent from neo_private.campaign_central_groups where owner_id=actor and request_id=request_key;
  if found then return jsonb_build_object('campaign_id',parent.campaign_id); end if;
  due:=nullif(p_data->>'destination','');
  if due is not null and not exists(select 1 from neo_private.campaign_wa_official_config t
   join neo_private.connect_wa_selected_groups g on g.connection_id=t.connection_id
    where t.owner_id=actor and t.enabled and due=t.connection_id::text||':'||g.group_jid
      and (t.group_jid is null or t.group_jid=g.group_jid)) then
   raise exception 'campaign_central_destination_unavailable' using errcode='42501';
  end if;
  result:=public.neo_campaign_admin('save',null,jsonb_build_object('title',title,'body','',
    'structured_review_only',true,'whatsapp_enabled',false,'popup_enabled',false,'push_requested',false));
  campaign_key:=(result->>'id')::uuid;
  insert into neo_private.campaign_central_groups(campaign_id,owner_id,request_id,default_destination) values(campaign_key,actor,request_key,due);
  insert into neo_private.campaign_central_events(campaign_id,actor_id,event) values(campaign_key,actor,'created');
  return jsonb_build_object('campaign_id',campaign_key);
 end if;

 select * into parent from neo_private.campaign_central_groups
 where campaign_id=campaign_key and owner_id=actor for update;
 if not found then raise exception 'campaign_central_owner_required' using errcode='42501'; end if;

 if p_action='get' then
  return jsonb_build_object('campaign_id',campaign_key,'title',(select c.title from neo_private.campaigns c where id=campaign_key),
   'archived_at',parent.archived_at,'paused_at',parent.paused_at,'default_destination',parent.default_destination,
   'origin_channel',(select x.source_channel from neo_private.campaign_channel_copies x where x.target_id=campaign_key and x.owner_id=actor),
   'copied_rules',coalesce((select x.rule_snapshot from neo_private.campaign_channel_copies x where x.target_id=campaign_key and x.owner_id=actor),'[]'::jsonb),
   'publications',coalesce((select jsonb_agg(jsonb_build_object('id',pub.id,'editor_id',pub.editor_id,'deleted_at',pub.deleted_at,
     'revision',v.revision,'private_format',v.private_format,'title',v.draft->>'title','planned_local',v.draft->>'planned_local',
     'draft_group_count',jsonb_array_length(v.draft->'groups'),
     'draft_group_names',(select coalesce(jsonb_agg(distinct s.display_name) filter(where nullif(s.display_name,'') is not null),'[]'::jsonb)
       from neo_private.connect_wa_selected_groups s join neo_private.connect_wa_connections c on c.id=s.connection_id and c.owner_id=actor
       where (c.id::text||':'||s.group_jid) in (select jsonb_array_elements_text(v.draft->'groups'))),
     'edit_pending',exists(select 1 from neo_private.campaign_central_events e where e.publication_id=pub.id and e.campaign_id=campaign_key and e.actor_id=actor and e.event='edit_scheduled'
       and e.recorded_at>=coalesce((select max(b.created_at) from neo_private.campaign_wa_rich_batches b where b.editor_id=pub.editor_id and b.owner_id=actor),'-infinity'::timestamptz)),
 
     'legacy_dispatch',exists(select 1 from neo_private.campaign_dispatch_batch l where l.editor_id=pub.editor_id and l.owner_id=actor),
     'kinds', (select jsonb_agg(item->>'type') from jsonb_array_elements(v.draft->'blocks') item),
     'batches',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'revision',b.revision,'due_at',b.due_at,
       'configured_at',b.created_at,'retry_of',(select rr.source_batch from neo_private.campaign_wa_group_retries rr where rr.batch_id=b.id),
       'origin',case when exists(select 1 from neo_private.campaign_weekly_occurrences o join neo_private.campaign_weekly_series s on s.id=o.series_id
         where o.batch_id=b.id and o.publication_id=pub.id and s.owner_id=actor and s.campaign_id=campaign_key) then 'recurring'
        else (select case when count(distinct e.event)=1 then min(e.event) else null end from neo_private.campaign_central_events e
         where e.campaign_id=campaign_key and e.publication_id=pub.id and e.actor_id=actor and e.revision=b.revision
          and e.recorded_at=b.created_at and e.event in ('publish','schedule')) end,
       'sent_at',(select max(m.sent_at) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted'),
       'server_ack_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted' and m.server_ack_at is not null),
       'delivery_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted' and m.delivery_ack_at is not null),
       'blocked_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='refused' and m.blocked_reason='previous_421'),
       'video_conversion_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='refused' and m.blocked_reason='video_conversion'),
       'send_error_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null),
       'send_error_codes',(select coalesce(jsonb_agg(distinct m.send_error_code) filter(where m.send_error_code is not null),'[]'::jsonb) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null),
 
       'group_results',coalesce((select jsonb_agg(to_jsonb(gr) order by gr.first_sequence) from (
         select coalesce(max(nullif(s.display_name,'')),max(nullif(g.name,'')),'Grupo sem nome registrado') as name,
          m.connection_id::text||':'||m.group_jid as destination,min(m.sequence) as first_sequence,jsonb_agg(m.state order by m.sequence) as states,count(*) as message_count,
          sum(m.attempts) as attempt_count,
          count(*) filter(where m.state='accepted' and m.server_ack_at is not null) as server_ack_count,
          count(*) filter(where m.state='accepted' and m.delivery_ack_at is not null) as delivery_count,
          count(*) filter(where m.state='refused' and m.blocked_reason='previous_421') as blocked_count,
          count(*) filter(where m.state='refused' and m.blocked_reason='video_conversion') as video_conversion_count,
          count(*) filter(where m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null) as send_error_count,
          coalesce(jsonb_agg(distinct m.send_error_code) filter(where m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null and m.send_error_code is not null),'[]'::jsonb) as send_error_codes,
          max(m.delivery_ack_at) filter(where m.state='accepted') as delivered_at,
          max(m.send_error_at) filter(where m.state='accepted' and m.delivery_ack_at is null) as failed_at
         from neo_private.campaign_wa_rich_messages m
         left join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=actor
         left join neo_private.connect_wa_selected_groups s on s.connection_id=c.id and s.group_jid=m.group_jid
         left join lateral (select gg.name from neo_private.campaign_wa_sync_targets t join neo_private.campaign_wa_groups gg on gg.id=t.group_id
          where t.owner_id=actor and t.connection_id=m.connection_id and t.group_jid=m.group_jid limit 1) g on true
         where m.batch_id=b.id and m.owner_id=actor group by m.connection_id,m.group_jid
        ) gr),'[]'::jsonb),
       'message_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor),
       'receipt_count',(select count(*) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.state='accepted' and m.sent_at is not null and nullif(m.receipt_id,'') is not null),
       'group_count',(select count(distinct (m.connection_id,m.group_jid)) from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor),
       'group_names',(select coalesce(jsonb_agg(distinct coalesce(nullif(s.display_name,''),nullif(g.name,''))) filter (where coalesce(nullif(s.display_name,''),nullif(g.name,'')) is not null),'[]'::jsonb)
          from neo_private.campaign_wa_rich_messages m
          left join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=actor
          left join neo_private.connect_wa_selected_groups s on s.connection_id=c.id and s.group_jid=m.group_jid
          left join neo_private.campaign_wa_sync_targets t on t.owner_id=actor and t.connection_id=m.connection_id and t.group_jid=m.group_jid
          left join neo_private.campaign_wa_groups g on g.id=t.group_id
          where m.batch_id=b.id and m.owner_id=actor),
       'cancelled_at',b.cancelled_at,'states',(select jsonb_agg(m.state order by m.sequence)
       from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id)) order by b.created_at desc)
       from neo_private.campaign_wa_rich_batches b where b.editor_id=pub.editor_id and b.owner_id=actor),'[]'::jsonb))
     order by pub.created_at,pub.id)
     from neo_private.campaign_central_publications pub join lateral (
       select q.revision,q.draft,q.private_format from (
        select ev.revision,ev.draft,false as private_format from neo_private.campaign_editor_versions ev where ev.editor_id=pub.editor_id and ev.owner_id=actor
        union all
        select pr.revision,pr.draft,true as private_format from neo_private.campaign_product_revisions pr where pr.editor_id=pub.editor_id and pr.owner_id=actor and pr.channel='whatsapp'
       ) q order by q.private_format desc,q.revision desc limit 1
     ) v on true where pub.campaign_id=campaign_key),'[]'::jsonb),
   'events',coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc) from
     (select id,publication_id,event,revision,recorded_at from neo_private.campaign_central_events
      where campaign_id=campaign_key order by id desc limit 100) a),'[]'::jsonb));
 end if;


 if p_action='delete' then
  if p_data->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'campaign_delete_confirmation_required' using errcode='22023';
  end if;
  if parent.deleted_at is not null then return '{}'::jsonb; end if;
  -- The parent is already locked by the Central. Lock every publication before
  -- cancelling pending batches so the dispatch insert trigger serializes.
  perform 1 from neo_private.campaign_central_publications
   where campaign_id=campaign_key order by id for update;
  perform 1 from neo_private.campaign_wa_rich_messages m
   join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   where pub.campaign_id=campaign_key and m.state in ('waiting','leased','started')
   order by m.id for update of m;
  if exists(select 1 from neo_private.campaign_wa_rich_messages m
   join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   where pub.campaign_id=campaign_key and m.state='started') then
   raise exception 'campaign_delete_dispatch_in_progress' using errcode='55000';
  end if;
  -- Manual legacy dispatch has independent semantics. Fail closed if present.
  if exists(select 1 from neo_private.campaign_dispatch_batch b
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   join neo_private.campaign_wa_publications p on p.dispatch_batch=b.id
   where pub.campaign_id=campaign_key and p.dispatch_state in ('waiting','leased','started')) then
   raise exception 'campaign_delete_legacy_dispatch_pending' using errcode='55000';
  end if;
  with cancelled as (
   update neo_private.campaign_wa_rich_messages m
   set state='cancelled',lease_until=null
   from neo_private.campaign_wa_rich_batches b,neo_private.campaign_central_publications pub
   where m.batch_id=b.id and b.editor_id=pub.editor_id and pub.campaign_id=campaign_key
   and m.state in ('waiting','leased') returning m.id
  )
  insert into neo_private.campaign_wa_rich_audit(message_id,event)
   select id,'cancelled' from cancelled;
  update neo_private.campaign_central_groups set deleted_at=now(),archived_at=coalesce(archived_at,now())
   where campaign_id=campaign_key;
  insert into neo_private.campaign_central_events(campaign_id,actor_id,event)
   values(campaign_key,actor,'deleted');
  return '{}'::jsonb;
 end if;
 if parent.deleted_at is not null and p_action<>'load' then
  raise exception 'campaign_deleted' using errcode='55000';
 end if;
 if p_action='rename' then
  title:=btrim(p_data->>'title');
  if parent.archived_at is not null or title is null or length(title) not between 1 and 120 then
   raise exception 'campaign_central_invalid_title' using errcode='22023';
  end if;
  update neo_private.campaigns set title=rename.title,updated_at=now()
   where id=campaign_key and neo_private.campaigns.title is distinct from rename.title;
  if found then insert into neo_private.campaign_central_events(campaign_id,actor_id,event) values(campaign_key,actor,'renamed'); end if;
  return '{}'::jsonb;
 end if;
 if p_action='archive' then
  perform 1 from neo_private.campaign_central_publications where campaign_id=campaign_key for update;
  if exists(select 1 from neo_private.campaign_central_publications pub
   join neo_private.campaign_wa_rich_batches b on b.editor_id=pub.editor_id
   join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id
   where pub.campaign_id=campaign_key and m.state in ('waiting','leased','started')) then
   raise exception 'campaign_central_dispatch_pending' using errcode='55000';
  end if;
  if parent.archived_at is null then
   update neo_private.campaign_central_groups set archived_at=now() where campaign_id=campaign_key;
   insert into neo_private.campaign_central_events(campaign_id,actor_id,event) values(campaign_key,actor,'archived');
  end if;
  return '{}'::jsonb;
 end if;

 publication_key:=(p_data->>'publication_id')::uuid;
 select * into publication from neo_private.campaign_central_publications
 where id=publication_key and campaign_id=campaign_key for update;
 if found then
  select * into latest from neo_private.campaign_editor_versions where editor_id=publication.editor_id and owner_id=actor
   order by revision desc limit 1;
  select * into private_latest from neo_private.campaign_product_revisions where editor_id=publication.editor_id and owner_id=actor and channel='whatsapp' order by revision desc limit 1;
 end if;
 if p_action='delete_publication' then
  if p_data->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'campaign_delete_confirmation_required' using errcode='22023';
  end if;
  if publication.deleted_at is not null then return '{}'::jsonb; end if;
  if publication.id is null then
   raise exception 'campaign_publication_not_found' using errcode='22023';
  end if;
  if exists(select 1 from neo_private.campaign_weekly_series
    where source_publication=publication.id and state<>'cancelled') then
   raise exception 'campaign_publication_cancel_series_first' using errcode='55000';
  end if;
  perform 1 from neo_private.campaign_wa_rich_messages m
   join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   where pub.id=publication.id and m.state in ('waiting','leased','started')
   order by m.id for update of m;
  if exists(select 1 from neo_private.campaign_wa_rich_messages m
   join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   where pub.id=publication.id and m.state='started') then
   raise exception 'campaign_delete_dispatch_in_progress' using errcode='55000';
  end if;
  -- Manual legacy dispatch has independent semantics. Fail closed if present.
  if exists(select 1 from neo_private.campaign_dispatch_batch b
   join neo_private.campaign_central_publications pub on pub.editor_id=b.editor_id
   join neo_private.campaign_wa_publications p on p.dispatch_batch=b.id
   where pub.id=publication.id and p.dispatch_state in ('waiting','leased','started')) then
   raise exception 'campaign_delete_legacy_dispatch_pending' using errcode='55000';
  end if;
  with cancelled as (
   update neo_private.campaign_wa_rich_messages m
   set state='cancelled',lease_until=null
   from neo_private.campaign_wa_rich_batches b,neo_private.campaign_central_publications pub
   where m.batch_id=b.id and b.editor_id=pub.editor_id and pub.id=publication.id
   and m.state in ('waiting','leased') returning m.id
  )
  insert into neo_private.campaign_wa_rich_audit(message_id,event)
   select id,'cancelled' from cancelled;
  update neo_private.campaign_wa_rich_batches b set cancelled_at=coalesce(b.cancelled_at,now())
   where b.editor_id=publication.editor_id
   and not exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled');
  update neo_private.campaign_central_publications set deleted_at=now() where id=publication.id;
  insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event)
   values(campaign_key,publication.id,actor,'publication_deleted');
  return '{}'::jsonb;
 end if;
 if publication.deleted_at is not null and p_action<>'load' then
  raise exception 'campaign_publication_deleted' using errcode='55000';
 end if;
 if p_action='load' then
  if private_latest.editor_id is not null then return (to_jsonb(private_latest)-'owner_id'-'request_id')||jsonb_build_object('productRemote',true);end if;
  return case when latest.editor_id is not null then to_jsonb(latest)-'owner_id'-'request_id' end;
 end if;
 if parent.archived_at is not null then raise exception 'campaign_central_archived' using errcode='55000'; end if;


 if p_action='product_save' then
  if request_key is null or publication_key is null or p_data->'draft' is null then raise exception 'gallery_central_invalid_save' using errcode='22023';end if;
  if publication.id is null then
   if exists(select 1 from neo_private.campaign_central_publications where id=publication_key or editor_id=publication_key)
   then raise exception 'gallery_central_publication_conflict' using errcode='42501';end if;
   insert into neo_private.campaign_central_publications(id,campaign_id,editor_id,source_id)
    values(publication_key,campaign_key,publication_key,campaign_key) returning * into publication;
  end if;
  if exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=publication.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series s where s.source_publication=publication.id and s.state<>'cancelled')
   or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.cancelled_at is null
      and (b.due_at<=now() or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and (m.state<>'waiting' or m.attempts<>0))
       or not exists(select 1 from neo_private.campaign_product_wa_approvals a where a.batch_id=b.id)))
   then raise exception 'gallery_central_revision_locked' using errcode='55000';end if;
  result:=public.neo_campaign_product_revision_v1('save',jsonb_build_object('channel','whatsapp','editor_id',publication.editor_id,'request_id',request_key,'revision',p_data->'revision','draft',p_data->'draft'));
  if not exists(select 1 from neo_private.campaign_central_events e where e.publication_id=publication.id and e.revision=(result->>'revision')::int and e.event='save') then
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'save',(result->>'revision')::int);
  end if;
  return result||jsonb_build_object('productRemote',true);
 end if;
 if p_action in ('product_preview','product_publish','product_replace','product_cancel') then
  if publication.id is null or private_latest.editor_id is null then raise exception 'gallery_central_publication_unavailable' using errcode='42501';end if;
  if p_action='product_cancel' then
   if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'gallery_central_confirmation_required' using errcode='42501';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
   select b.id into previous_batch from neo_private.campaign_wa_rich_batches b
   where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor
    and (exists(select 1 from neo_private.campaign_product_wa_approvals a where a.batch_id=b.id) or exists(select 1 from neo_private.campaign_wa_group_retries rr where rr.batch_id=b.id)) for update of b;
   if not found then raise exception 'gallery_central_batch_unavailable' using errcode='42501';end if;
   if exists(select 1 from neo_private.campaign_wa_rich_batches where id=previous_batch and cancelled_at is not null) then return jsonb_build_object('ok',true);end if;
   perform 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch order by sequence for update;
   if exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch and state in ('leased','started')) then raise exception 'gallery_central_dispatch_in_progress' using errcode='55000';end if;
   result:=public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'cancel',private_latest.revision);
   return result;
  end if;
  if jsonb_typeof(p_data->'scheduled') is distinct from 'boolean' or private_latest.revision is distinct from (p_data->>'revision')::int
  then raise exception 'gallery_central_revision_changed' using errcode='40001';end if;
  scheduled_product:=(p_data->>'scheduled')::boolean;
  if p_action='product_preview' then
   result:=public.neo_campaign_product_wa_preview_v1(publication.editor_id,private_latest.revision,scheduled_product);
   return result||jsonb_build_object('publish_enabled',coalesce((select enabled from neo_private.campaign_product_wa_control where singleton),false) and parent.paused_at is null);
  end if;
  if parent.paused_at is not null or request_key is null or p_data->'confirmed' is distinct from 'true'::jsonb
  then raise exception 'gallery_central_confirmation_required' using errcode='42501';end if;
  select * into previous_approval from neo_private.campaign_product_wa_approvals where batch_id=request_key;
  if found then
   return public.neo_campaign_product_wa_publish_v1(publication.editor_id,private_latest.revision,scheduled_product,request_key,p_data->>'fingerprint',true);
  end if;
  if exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=publication.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series s where s.source_publication=publication.id and s.state<>'cancelled')
  then raise exception 'gallery_central_legacy_occurrence' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  if p_action='product_replace' then
   if not scheduled_product then raise exception 'gallery_central_replacement_requires_schedule' using errcode='22023';end if;
   select b.id into previous_batch from neo_private.campaign_wa_rich_batches b join neo_private.campaign_product_wa_approvals a on a.batch_id=b.id
    where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor and a.scheduled
    and b.cancelled_at is null and b.due_at>now() and b.revision<private_latest.revision for update of b;
   if not found then raise exception 'gallery_central_edit_already_started' using errcode='55000';end if;
   perform 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch order by sequence for update;
   if not found or exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch and (state<>'waiting' or attempts<>0))
   then raise exception 'gallery_central_edit_already_started' using errcode='55000';end if;
   if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.id<>previous_batch
       and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled')))
   then raise exception 'gallery_central_existing_occurrence' using errcode='55000';end if;
   perform public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
  elsif exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor
       and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled')))
  then raise exception 'gallery_central_existing_occurrence' using errcode='55000';end if;
  result:=public.neo_campaign_product_wa_publish_v1(publication.editor_id,private_latest.revision,scheduled_product,request_key,p_data->>'fingerprint',true);
  if p_action='product_replace' then
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'edit_scheduled',private_latest.revision);
  end if;
  insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision)
   values(campaign_key,publication.id,actor,case when scheduled_product then 'schedule' else 'publish' end,private_latest.revision);
  return result;
 end if;
 if private_latest.editor_id is not null and p_action in ('save','duplicate','schedule','publish','edit_scheduled','cancel')
 then raise exception 'gallery_central_private_action_required' using errcode='55000';end if;
 if p_action='save' or p_action='duplicate' then
  if request_key is null or publication_key is null then raise exception 'campaign_central_invalid_request' using errcode='22023'; end if;
  if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id
   and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.state<>'cancelled'))) and p_action='save' then
   raise exception 'campaign_central_revision_locked' using errcode='55000';
  end if;
  if p_action='duplicate' then
   if latest.editor_id is null then raise exception 'campaign_central_publication_unavailable' using errcode='42501'; end if;
   args:=jsonb_build_object('revision',0,'draft',latest.draft||jsonb_build_object(
     'title',left(latest.draft->>'title',111)||' (Cópia)','planned_local',coalesce(p_data->>'planned_local','')));
   publication_key:=request_key;
   select * into publication from neo_private.campaign_central_publications where id=publication_key and campaign_id=campaign_key;
  else
   args:=p_data;
  end if;
  if publication.id is null then
   insert into neo_private.campaign_central_publications(id,campaign_id,editor_id,source_id)
    values(publication_key,campaign_key,publication_key,campaign_key) returning * into publication;
  end if;
  due:=nullif(args->'draft'->>'planned_local','');
  if due is not null then perform neo_private.campaign_wall_time(due,'America/Sao_Paulo'); end if;
  select to_jsonb(v)-'owner_id'-'request_id' into result from neo_private.campaign_editor_versions v
   where v.editor_id=publication.editor_id and v.owner_id=actor and v.request_id=request_key;
  if found and p_action='duplicate' then return result; end if;
  if latest.campaign_id=campaign_key then select c.title into title from neo_private.campaigns c where c.id=campaign_key for update; end if;
  result:=public.neo_campaign_editor_v1('save',jsonb_build_object('channel','whatsapp',
   'editor_id',publication.editor_id,'request_id',request_key,'revision',args->'revision',
   'source_id',publication.source_id,'draft',args->'draft'));
  if title is not null then update neo_private.campaigns set title=rename.title where id=campaign_key; end if;
  if not exists(select 1 from neo_private.campaign_central_events e where e.publication_id=publication.id
     and e.revision=(result->>'revision')::integer and e.event in ('save','duplicate')) then
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision)
    values(campaign_key,publication.id,actor,p_action,(result->>'revision')::integer);
  end if;
  return result;
 end if;

 if latest.editor_id is null then raise exception 'campaign_central_publication_unavailable' using errcode='42501'; end if;
 if p_action in ('schedule','publish') then
  if parent.paused_at is not null then raise exception 'campaign_group_paused' using errcode='55000';end if;
  if p_data->'confirmed' is distinct from 'true'::jsonb or request_key is null
     or latest.revision is distinct from (p_data->>'revision')::integer then
   raise exception 'campaign_central_confirmation_required' using errcode='22023';
  end if;
  if exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=publication.editor_id) then
   raise exception 'campaign_central_legacy_occurrence' using errcode='55000';
  end if;
  due:=nullif(p_data->>'local_time','');
  if p_action='schedule' and (due is null or due is distinct from nullif(latest.draft->>'planned_local','')) then
   raise exception 'campaign_central_time_changed' using errcode='22023';
  end if;
  select b.id into previous_batch from neo_private.campaign_wa_rich_batches b
   where b.editor_id=publication.editor_id and b.owner_id=actor
    and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled'))
   order by b.created_at desc limit 1;
  if previous_batch is not null then
   if previous_batch=request_key then return jsonb_build_object('batch_id',previous_batch,'reused',true); end if;
   raise exception 'campaign_central_already_dispatched' using errcode='55000';
  end if;
  result:=public.neo_campaign_rich_admin_v1('publish',jsonb_build_object('editor_id',publication.editor_id,
   'request_id',request_key,'revision',latest.revision,'confirmed',true,'local_time',case when p_action='schedule' then due end));
  event_name:=p_action;
 elsif p_action='edit_scheduled' then
  if p_data->'confirmed' is distinct from 'true'::jsonb or latest.revision is distinct from (p_data->>'revision')::int then
   raise exception 'campaign_edit_confirmation_or_revision' using errcode='40001';end if;
  -- Lock order: parent/publication already locked. Serialize with the owner's worker claim.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('campaign-rich-owner:'||actor::text,0));
  select b.id into previous_batch from neo_private.campaign_wa_rich_batches b
   where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor and b.cancelled_at is null
     and b.revision=latest.revision and b.due_at>now() for update;
  if not found then raise exception 'campaign_edit_already_started' using errcode='55000';end if;
  if exists(select 1 from neo_private.campaign_weekly_occurrences o where o.batch_id=previous_batch)
     or not exists(select 1 from neo_private.campaign_central_events e where e.campaign_id=campaign_key and e.publication_id=publication.id and e.actor_id=actor and e.revision=latest.revision and e.event='schedule')
     or exists(select 1 from neo_private.campaign_dispatch_batch l where l.editor_id=publication.editor_id and l.owner_id=actor)
     or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.id<>previous_batch and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled'))) then
   raise exception 'campaign_edit_not_single_pending_schedule' using errcode='55000';end if;
  perform 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=previous_batch and m.owner_id=actor order by m.sequence for update;
  if not found or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=previous_batch and (m.state<>'waiting' or m.attempts<>0)) then
   raise exception 'campaign_edit_already_started' using errcode='55000';end if;
  result:=public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
  event_name:='edit_scheduled';
  elsif p_action='cancel' then
  select b.id into previous_batch from neo_private.campaign_wa_rich_batches b
   where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor for update;
  if not found then raise exception 'campaign_central_batch_unavailable' using errcode='42501'; end if;
  if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=previous_batch and b.cancelled_at is not null)
   then return '{}'::jsonb; end if;
  perform 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch and state='waiting' for update;
  result:=public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
  event_name:='cancel';
 else
  raise exception 'campaign_central_unknown_action' using errcode='22023';
 end if;

 insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision)
 values(campaign_key,publication.id,actor,event_name,latest.revision);
 return result;
end;
$function$
;
