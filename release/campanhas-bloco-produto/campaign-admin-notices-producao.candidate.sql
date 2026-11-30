-- Operational alerts, private and deduplicated; no historical replay.
do $guard$ begin if md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'cdc0c471379077bdd932f874df7f9366' then raise exception 'admin_notice_contract_changed';end if;end $guard$;
create table neo_private.campaign_admin_notice_control(singleton boolean primary key default true check(singleton),started_at timestamptz not null default now(),push_enabled boolean not null default false);
insert into neo_private.campaign_admin_notice_control(singleton) values(true);
create table neo_private.campaign_admin_notice_state(owner_id uuid not null,connection_id uuid not null,is_ready boolean not null,transition integer not null default 0,primary key(owner_id,connection_id));
create table neo_private.campaign_admin_notices(id uuid primary key default gen_random_uuid(),owner_id uuid not null,event_key text not null,kind text not null check(kind in ('connect_offline','connect_recovered','reconnect_failed','group_failed','group_completed')),title text not null,body text not null,created_at timestamptz not null default now(),read_at timestamptz,unique(owner_id,event_key));
create index campaign_admin_notices_owner_created on neo_private.campaign_admin_notices(owner_id,created_at desc);
create table neo_private.campaign_admin_notice_delivery(id uuid primary key default gen_random_uuid(),notice_id uuid not null references neo_private.campaign_admin_notices(id) on delete cascade,device_id uuid not null references neo_private.push_devices(id) on delete cascade,attempts integer not null default 0 check(attempts between 0 and 3),lease_until timestamptz,outcome text check(outcome in ('sent','gone','suppressed')),unique(notice_id,device_id));
alter table neo_private.campaign_admin_notice_control enable row level security;
alter table neo_private.campaign_admin_notice_state enable row level security;
alter table neo_private.campaign_admin_notices enable row level security;
alter table neo_private.campaign_admin_notice_delivery enable row level security;
revoke all on neo_private.campaign_admin_notice_control,neo_private.campaign_admin_notice_state,neo_private.campaign_admin_notices,neo_private.campaign_admin_notice_delivery from public,anon,authenticated;
create function neo_private.campaign_admin_notice_sweep(p_owner uuid)
returns void language plpgsql set search_path to 'pg_catalog'
as $sweep$
declare since timestamptz; row record; prev neo_private.campaign_admin_notice_state; ready boolean;
begin
 if p_owner is null or not exists(select 1 from neo_private.admin_members where user_id=p_owner) or (auth.uid() is distinct from p_owner and coalesce(auth.jwt()->>'role','')<>'service_role') then raise exception 'admin_notice_owner_required' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('neo-campaign-admin-notice:'||p_owner::text,0)) then return;end if;
 select started_at into strict since from neo_private.campaign_admin_notice_control where singleton;
 if not coalesce((select paused from neo_private.connect_config),true) then
  for row in select cfg.connection_id,coalesce(c.status='connected' and c.last_seen_at>now()-interval '90 seconds' and d.state='approved' and d.last_seen>now()-interval '90 seconds' and pr.session_ready and pr.seen_at>now()-interval '90 seconds',false) as is_ready
   from neo_private.campaign_wa_official_config cfg left join neo_private.connect_wa_connections c on c.id=cfg.connection_id and c.owner_id=p_owner
   left join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=p_owner
   left join neo_private.campaign_dispatch_presence pr on pr.device_id=d.id and pr.connection_id=c.id
   where cfg.singleton and cfg.enabled and cfg.owner_id=p_owner and cfg.connection_id is not null
  loop
   select * into prev from neo_private.campaign_admin_notice_state where owner_id=p_owner and connection_id=row.connection_id for update;
   if not found then insert into neo_private.campaign_admin_notice_state(owner_id,connection_id,is_ready) values(p_owner,row.connection_id,row.is_ready);
   elsif prev.is_ready is distinct from row.is_ready then
    update neo_private.campaign_admin_notice_state set is_ready=row.is_ready,transition=transition+1 where owner_id=p_owner and connection_id=row.connection_id returning * into prev;
    insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body) values(p_owner,'connect:'||row.connection_id||':'||prev.transition,case when row.is_ready then 'connect_recovered' else 'connect_offline' end,case when row.is_ready then 'NeoPep Connect reconectado' else 'NeoPep Connect indisponível' end,case when row.is_ready then 'A sessão WhatsApp voltou a ficar pronta.' else 'O computador ou a sessão WhatsApp está sem confirmação recente. Confira o Connect.' end) on conflict do nothing;
   end if;
  end loop;
 end if;
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'command:'||r.id,'reconnect_failed','Falha na reconexão','O NeoPep Connect não conseguiu concluir a reconexão. Confira a sessão e o computador.'
 from neo_private.connect_wa_reconnect_requests r where r.owner_id=p_owner and r.command='reconnect' and r.created_at>=since
 and (r.state='failed' or (r.state in ('queued','claimed') and r.expires_at<=now())) on conflict do nothing;
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'group:'||b.id||':'||m.connection_id||':'||m.group_jid||':failure','group_failed','Falha em destino da campanha','Uma publicação teve falha ou confirmação incerta. Consulte o resultado por grupo; não reenvie automaticamente.'
 from neo_private.campaign_wa_rich_batches b join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id and m.owner_id=p_owner
 where b.owner_id=p_owner and greatest(b.created_at,m.due_at,m.sent_at,m.send_error_at)>=since and (m.state in ('refused','uncertain') or (m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null))
 group by b.id,m.connection_id,m.group_jid on conflict do nothing;
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'group:'||b.id||':'||m.connection_id||':'||m.group_jid||':completed','group_completed','Resultado da campanha disponível','O WhatsApp confirmou a entrega de todas as mensagens deste grupo a pelo menos um destinatário. Consulte o histórico.'
 from neo_private.campaign_wa_rich_batches b join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id and m.owner_id=p_owner
 where b.owner_id=p_owner and b.cancelled_at is null
 group by b.id,m.connection_id,m.group_jid having max(greatest(b.created_at,m.due_at,m.delivery_ack_at))>=since and bool_and(m.state='accepted' and m.delivery_ack_at is not null and m.send_error_at is null) on conflict do nothing;
end $sweep$;
create function neo_private.campaign_admin_notice_action(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path to 'pg_catalog'
as $notice$
declare actor uuid:=auth.uid();
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then raise exception 'admin_notice_required' using errcode='42501';end if;
 if p_action='admin_notices' then
  perform neo_private.campaign_admin_notice_sweep(actor);
  return jsonb_build_object('unread',(select count(*) from neo_private.campaign_admin_notices where owner_id=actor and read_at is null),'items',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select id,kind,title,body,created_at,read_at from neo_private.campaign_admin_notices where owner_id=actor order by created_at desc limit 50)n),'[]'::jsonb));
 elsif p_action='admin_notice_read' then
  update neo_private.campaign_admin_notices set read_at=coalesce(read_at,now()) where owner_id=actor and id=(p_data->>'notice_id')::uuid;
  return jsonb_build_object('ok',found);
 end if;
 raise exception 'admin_notice_action_invalid' using errcode='22023';
end $notice$;
revoke all on function neo_private.campaign_admin_notice_sweep(uuid),neo_private.campaign_admin_notice_action(text,jsonb) from public,anon,authenticated;
create function public.neo_campaign_admin_push_claim_v1()
returns jsonb language plpgsql security definer set search_path to 'pg_catalog'
as $claim$
declare a uuid; result jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('neo-admin-notice-push-claim',0)) then return '[]'::jsonb;end if;
 for a in select distinct owner_id from neo_private.campaign_wa_official_config where enabled and owner_id is not null loop
  if exists(select 1 from neo_private.admin_members where user_id=a) then perform neo_private.campaign_admin_notice_sweep(a);end if;
 end loop;
 if not coalesce((select push_enabled from neo_private.campaign_admin_notice_control where singleton),false) then return '[]'::jsonb;end if;
 insert into neo_private.campaign_admin_notice_delivery(notice_id,device_id)
 select n.id,d.id from neo_private.campaign_admin_notices n join neo_private.admin_members a on a.user_id=n.owner_id join neo_private.push_devices d on d.user_id=n.owner_id
 where n.created_at>=now()-interval '5 minutes' and n.read_at is null
 and exists(select 1 from public.neo_consents x where x.user_id=n.owner_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
 on conflict do nothing;
 with chosen as (select j.id from neo_private.campaign_admin_notice_delivery j join neo_private.campaign_admin_notices n on n.id=j.notice_id join neo_private.push_devices d on d.id=j.device_id and d.user_id=n.owner_id join neo_private.admin_members a on a.user_id=n.owner_id
 where j.outcome is null and j.attempts<3 and coalesce(j.lease_until,'-infinity')<now() and n.created_at>=now()-interval '5 minutes' and n.read_at is null order by n.created_at,j.id limit 20 for update of j skip locked),
 claimed as (update neo_private.campaign_admin_notice_delivery j set attempts=attempts+1,lease_until=now()+interval '5 minutes' from chosen c where j.id=c.id returning j.id,j.device_id)
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'endpoint',d.endpoint,'keys',d.keys,'kind','campaign_admin')),'[]'::jsonb) into result from claimed c join neo_private.push_devices d on d.id=c.device_id;
 return result;
end $claim$;
create function public.neo_campaign_admin_push_check_v1(p_id uuid)
returns boolean language plpgsql stable security definer set search_path to 'pg_catalog'
as $check$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 return coalesce((select push_enabled from neo_private.campaign_admin_notice_control where singleton),false) and exists(select 1 from neo_private.campaign_admin_notice_delivery j join neo_private.campaign_admin_notices n on n.id=j.notice_id join neo_private.push_devices d on d.id=j.device_id and d.user_id=n.owner_id join neo_private.admin_members a on a.user_id=n.owner_id where j.id=p_id and j.outcome is null and j.lease_until>now() and n.read_at is null and n.created_at>=now()-interval '5 minutes'
 and exists(select 1 from public.neo_consents x where x.user_id=n.owner_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted));
end $check$;
create function public.neo_campaign_admin_push_finish_v1(p_id uuid,p_outcome text)
returns void language plpgsql security definer set search_path to 'pg_catalog'
as $finish$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 if p_outcome not in ('sent','gone','suppressed','retry') then raise exception 'notice_outcome_invalid' using errcode='22023';end if;
 update neo_private.campaign_admin_notice_delivery set outcome=case when p_outcome='retry' then null else p_outcome end,lease_until=case when p_outcome='retry' then now()+interval '30 seconds' end where id=p_id and outcome is null;
end $finish$;
revoke all on function public.neo_campaign_admin_push_claim_v1(),public.neo_campaign_admin_push_check_v1(uuid),public.neo_campaign_admin_push_finish_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.neo_campaign_admin_push_claim_v1(),public.neo_campaign_admin_push_check_v1(uuid),public.neo_campaign_admin_push_finish_v1(uuid,text) to service_role;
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
 if p_action in ('admin_notices','admin_notice_read') then return neo_private.campaign_admin_notice_action(p_action,p_data);end if;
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
