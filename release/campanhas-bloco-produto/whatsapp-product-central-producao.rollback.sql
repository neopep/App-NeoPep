-- Restore only if there is no gallery history or Central-linked private revision.
do $guard$
begin
 if exists(select 1 from neo_private.campaign_product_wa_control where enabled)
 or exists(select 1 from neo_private.campaign_product_wa_approvals)
 or exists(select 1 from neo_private.campaign_central_publications p join neo_private.campaign_product_revisions r on r.editor_id=p.editor_id and r.channel='whatsapp')
 then raise exception 'gallery_central_rollback_requires_review';end if;
 if md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'9528bc1db0ad9b65802e368514a79797'
 or md5(pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure))<>'db19a9520e7360133c34de050c9d0052'
 then raise exception 'gallery_central_rollback_contract_changed';end if;
end $guard$;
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
     'revision',v.revision,'title',v.draft->>'title','planned_local',v.draft->>'planned_local',
     'draft_group_count',jsonb_array_length(v.draft->'groups'),
     'draft_group_names',(select coalesce(jsonb_agg(distinct s.display_name) filter(where nullif(s.display_name,'') is not null),'[]'::jsonb)
       from neo_private.connect_wa_selected_groups s join neo_private.connect_wa_connections c on c.id=s.connection_id and c.owner_id=actor
       where (c.id::text||':'||s.group_jid) in (select jsonb_array_elements_text(v.draft->'groups'))),
     'edit_pending',exists(select 1 from neo_private.campaign_central_events e where e.publication_id=pub.id and e.campaign_id=campaign_key and e.actor_id=actor and e.event='edit_scheduled'
       and e.recorded_at>=coalesce((select max(b.created_at) from neo_private.campaign_wa_rich_batches b where b.editor_id=pub.editor_id and b.owner_id=actor),'-infinity'::timestamptz)),
 
     'legacy_dispatch',exists(select 1 from neo_private.campaign_dispatch_batch l where l.editor_id=pub.editor_id and l.owner_id=actor),
     'kinds', (select jsonb_agg(item->>'type') from jsonb_array_elements(v.draft->'blocks') item),
     'batches',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'revision',b.revision,'due_at',b.due_at,
       'configured_at',b.created_at,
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
          min(m.sequence) as first_sequence,jsonb_agg(m.state order by m.sequence) as states,count(*) as message_count,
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
       select ev.revision,ev.draft from neo_private.campaign_editor_versions ev where ev.editor_id=pub.editor_id
       and ev.owner_id=actor order by ev.revision desc limit 1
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
  return case when latest.editor_id is not null then to_jsonb(latest)-'owner_id'-'request_id' end;
 end if;
 if parent.archived_at is not null then raise exception 'campaign_central_archived' using errcode='55000'; end if;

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
CREATE OR REPLACE FUNCTION neo_private.campaign_product_wa_plan_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_recheck boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions%rowtype;
 cfg neo_private.campaign_wa_official_config%rowtype;
 bl jsonb; photo jsonb; product jsonb; offer jsonb; target text;
 local_time text; due timestamptz;
 price integer; original integer; expiry timestamptz; caption text; media_identity jsonb;
 plan jsonb:='[]'::jsonb; snapshot jsonb; group_count integer; first_photo boolean;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'wa_gallery_admin_required' using errcode='42501';end if;
 if p_editor is null or p_revision is null or p_scheduled is null then raise exception 'wa_gallery_invalid_request' using errcode='22023';end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor and channel='whatsapp' order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then raise exception 'wa_gallery_revision_changed' using errcode='40001';end if;
 select * into strict cfg from neo_private.campaign_wa_official_config where singleton;
 group_count:=jsonb_array_length(saved.draft->'groups');
 if group_count not between 1 and 30
 or (select count(distinct value) from jsonb_array_elements_text(saved.draft->'groups'))<>group_count
 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_destinations');end if;
 for target in select value from jsonb_array_elements_text(saved.draft->'groups') loop
  if split_part(target,':',1) is distinct from cfg.connection_id::text
  or not exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=cfg.connection_id and cfg.connection_id::text||':'||g.group_jid=target)
  or neo_private.campaign_wa_official_allowed(actor,cfg.connection_id,split_part(target,':',2)) is distinct from true
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','destination_not_authorized');end if;
 end loop;
 if p_scheduled then
  local_time:=nullif(saved.draft->>'planned_local','');
  due:=neo_private.campaign_wall_time(local_time,'America/Sao_Paulo');
  if due is null or (not p_recheck and due<=statement_timestamp()) or due>statement_timestamp()+interval '90 days'
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_schedule');end if;
 end if;
 if jsonb_array_length(saved.draft->'blocks')=0 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','empty_gallery');end if;
 for bl in select value from jsonb_array_elements(saved.draft->'blocks') loop
  if bl->>'type' is distinct from 'product_draft' or bl->'product_version' is distinct from '1'::jsonb
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','mixed_blocks_not_supported_yet');end if;
  product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',bl->>'ref'));
  if product is null or product->>'visibility' is distinct from 'public' or product->'hidden' is distinct from 'false'::jsonb
  or product->'active' is distinct from 'true'::jsonb or coalesce((product->>'stock')::int,0)<=0
  or coalesce((product->>'price_cents')::int,0)<=0
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','product_unavailable');end if;
  price:=(product->>'price_cents')::int; original:=null; expiry:=null; offer:=product->'offer';
  if jsonb_typeof(offer)='object' then
   price:=(offer->>'price_cents')::int; original:=(offer->>'original_price_cents')::int;
   expiry:=(offer->>'valid_until')::timestamptz;
   if price is null or price<=0 or original is null or original<=price or (expiry is not null and expiry<=greatest(coalesce(due,statement_timestamp()),statement_timestamp()))
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_revalidation_required');end if;
  end if;
  caption:=left(product->>'label',150)||E'\n*R$ '||(price/100)::text||','||lpad((price%100)::text,2,'0')||'*';
  if original is not null then caption:=caption||E'\nDe R$ '||(original/100)::text||','||lpad((original%100)::text,2,'0');end if;
  if length(btrim(coalesce(bl->>'text','')))>0 then caption:=caption||E'\n\n'||btrim(bl->>'text');end if;
  caption:=caption||E'\n\nhttps://app.neopep.com.br/?produto='||(product->>'id')||'#loja';
  if length(caption)>1000 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','caption_too_long');end if;
  first_photo:=true;
  for photo in select value from jsonb_array_elements(bl->'product_media') loop
   if photo->>'source' is distinct from 'gallery' or not coalesce((product->'gallery') ? (photo->>'path'),false)
   or not exists(select 1 from storage.objects o where o.bucket_id='neo-shop-products' and o.name=photo->>'path'
     and o.metadata->>'mimetype'='image/jpeg' and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$'
       then (o.metadata->>'size')::bigint between 4 and 1048576 else false end)
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   select jsonb_build_object('object_id',o.id,'version',o.version,'updated_at',o.updated_at,'etag',o.metadata->>'eTag','size',o.metadata->>'size')
   into media_identity from storage.objects o where o.bucket_id='neo-shop-products' and o.name=photo->>'path'
   and o.archived_at is null and not coalesce(o.is_delete_marker,false) and nullif(o.version,'') is not null;
   if media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_version_missing');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind','image','product_id',product->>'id','price_cents',price,'original_price_cents',original,
    'offer_valid_until',expiry,'media_path',photo->>'path','media_identity',media_identity,'body',case when first_photo then caption else '' end));
   first_photo:=false;
  end loop;
  if first_photo then plan:=plan||jsonb_build_array(jsonb_build_object('kind','text','product_id',product->>'id','price_cents',price,
    'original_price_cents',original,'offer_valid_until',expiry,'body',caption));end if;
 end loop;
 if jsonb_array_length(plan)>12 or jsonb_array_length(plan)*group_count>180 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','transport_limit','message_count_per_group',jsonb_array_length(plan));end if;
 snapshot:=jsonb_build_object('owner',actor,'editor_id',p_editor,'revision',p_revision,'groups',saved.draft->'groups',
  'local_time',local_time,'messages',plan);
 return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','explicit_publication_authorization_pending',
  'preview_valid',true,'destination_count',group_count,'message_count_per_group',jsonb_array_length(plan),
  'preview',snapshot-'owner','confirmation_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
end
$function$
;
grant execute on function public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean) to authenticated;
