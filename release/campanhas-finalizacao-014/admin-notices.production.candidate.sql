begin;
alter table neo_private.campaign_admin_notice_control add column publication_notices_started_at timestamptz not null default now();
create table neo_private.campaign_admin_notice_preferences (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 app boolean not null default true, whatsapp boolean not null default true,
 completed boolean not null default true, failed boolean not null default true, connection boolean not null default true
);
alter table neo_private.campaign_admin_notice_preferences enable row level security;
revoke all on neo_private.campaign_admin_notice_preferences from public,anon,authenticated;
create function neo_private.campaign_notice_push_allowed_014(p_owner uuid,p_key text,p_kind text)
returns boolean language sql stable set search_path=pg_catalog as $$
 select p_key not like 'group:%' and coalesce((
  select (case when p_key like 'app:%' or p_key like 'app-push:%' then app when p_key like 'wa:%' then whatsapp else connection end)
   and (case when p_kind='group_completed' then completed when p_kind in ('group_failed','reconnect_failed') then failed else true end)
  from neo_private.campaign_admin_notice_preferences where owner_id=p_owner),true)
$$;
revoke all on function neo_private.campaign_notice_push_allowed_014(uuid,text,text) from public,anon,authenticated;
do $guard$ begin
 if md5(pg_get_functiondef('neo_private.campaign_admin_notice_sweep(uuid)'::regprocedure))<>'4663ad8324ab44b63bbb4a36a69cb7b5' then raise exception 'Definição inesperada: campaign_admin_notice_sweep';end if;
 if md5(pg_get_functiondef('neo_private.campaign_admin_notice_action(text,jsonb)'::regprocedure))<>'e9bd9831a363a229e363c803147ca192' then raise exception 'Definição inesperada: campaign_admin_notice_action';end if;
 if md5(pg_get_functiondef('public.neo_campaign_admin_push_claim_v1()'::regprocedure))<>'d7382fe0782ae04fd8444f50aab5b42c' then raise exception 'Definição inesperada: neo_campaign_admin_push_claim_v1';end if;
 if md5(pg_get_functiondef('public.neo_campaign_admin_push_check_v1(uuid)'::regprocedure))<>'ee9d75f1957c5e888ee4def124860d05' then raise exception 'Definição inesperada: neo_campaign_admin_push_check_v1';end if;
end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_admin_notice_sweep(p_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
 select publication_notices_started_at into strict since from neo_private.campaign_admin_notice_control where singleton;
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'app:'||g.campaign_id||':'||b.id,'group_completed','Publicação App disponível',
  format('%s · %s · %s · %s%s. Disponibilização; exibições constam nos resultados.',
    left(c.title,120),left(coalesce(v.draft->>'title','Publicação'),120),
    case when d.manifest->>'local_time' is not null then 'Agendada' when d.id is not null then 'Imediata' else 'Tipo não registrado' end,
    to_char(b.starts_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'),'')
 from neo_private.campaign_app_official_batches b join neo_private.campaign_app_publications p on p.id=b.editor_id
 join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id and g.owner_id=p_owner
 join neo_private.campaigns c on c.id=g.campaign_id
 join neo_private.campaigns content on content.id=b.publication_campaign_id and content.status='active' and content.popup_enabled
  and extract(dow from (now() at time zone content.timezone))::integer=any(content.weekdays)
  and (now() at time zone content.timezone)::time>=content.opens_at and (now() at time zone content.timezone)::time<content.closes_at
 left join neo_private.campaign_dispatch_batch d on d.id=b.id and d.owner_id=p_owner
 left join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=p_owner and v.channel='app'
 where b.owner_id=p_owner and b.starts_at>=since and b.starts_at<=now() and coalesce(b.ends_at,'infinity')>now()
 and b.cancelled_at is null and p.deleted_at is null and g.deleted_at is null and g.archived_at is null and g.paused_at is null
 on conflict do nothing;
 with totals as (
  select b.id,b.editor_id,b.owner_id,b.starts_at,count(*) filter(where j.outcome='sent') accepted,
   count(*) filter(where j.outcome='gone') gone,
   count(*) filter(where j.outcome='failed' or j.outcome is null) failed
  from neo_private.campaign_app_official_batches b join neo_private.campaign_push_delivery j on j.campaign_id=b.publication_campaign_id
  where b.owner_id=p_owner and b.starts_at>=since and b.starts_at<=now() and b.cancelled_at is null
  group by b.id,b.editor_id,b.owner_id,b.starts_at
  having bool_and(j.outcome is not null or ((j.attempts>=3 or j.expires_at<=now()) and coalesce(j.lease_until,'-infinity')<=now()))
 )
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'app-push:'||g.campaign_id||':'||summary.id,
  case when summary.failed+summary.gone>0 then 'group_failed' else 'group_completed' end,'Push App processado',
  format('%s · %s · %s · %s aceito(s) pelo provedor, %s falha(s), %s dispositivo(s) indisponível(is).',
   left(c.title,120),left(coalesce(v.draft->>'title','Publicação'),120),
   to_char(summary.starts_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'),
   summary.accepted,summary.failed,summary.gone)
 from totals summary join neo_private.campaign_app_publications p on p.id=summary.editor_id
 join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id and g.owner_id=p_owner
 join neo_private.campaigns c on c.id=g.campaign_id
 join neo_private.campaign_app_official_batches b on b.id=summary.id
 left join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=p_owner and v.channel='app'
 on conflict do nothing;
 with per_group as (
  select b.id,m.connection_id,m.group_jid,
   bool_and(m.state in ('accepted','refused','uncertain','cancelled')) terminal,
   bool_and(m.state='accepted' and m.send_error_at is null) ok,
   bool_or(m.state='uncertain' or (m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null)) uncertain,
   bool_or(m.state<>'cancelled') continued
  from neo_private.campaign_wa_rich_batches b join neo_private.campaign_wa_rich_messages m on m.batch_id=b.id and m.owner_id=p_owner
  where b.owner_id=p_owner and b.due_at>=since and b.due_at<=now() and b.cancelled_at is null
  group by b.id,m.connection_id,m.group_jid
 ), outcomes as (
  select id,count(*) total,count(*) filter(where ok) success,count(*) filter(where uncertain) uncertain,
   count(*) filter(where continued and not ok and not uncertain) failed,count(*) filter(where not continued) cancelled
  from per_group group by id having bool_and(terminal) and bool_or(continued)
 )
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select p_owner,'wa:'||g.campaign_id||':'||b.id,
  case when summary.success=summary.total then 'group_completed' else 'group_failed' end,
  case when exists(select 1 from neo_private.campaign_wa_group_retries r where r.batch_id=b.id and r.owner_id=p_owner) then 'Reenvio WhatsApp processado'
   when summary.uncertain>0 then 'Resultado WhatsApp incerto'
   when summary.success=summary.total then 'Publicação WhatsApp processada'
   when summary.success=0 then 'Publicação WhatsApp com falha'
   else 'Publicação WhatsApp com falha parcial' end,
  format('%s · %s · %s · %s · %s grupo(s), %s aceito(s), %s com falha, %s incerto(s), %s cancelado(s). Consulte o histórico para detalhes.',
   left(c.title,120),left(coalesce(v.draft->>'title',pv.draft->>'title','Publicação'),120),
   coalesce((select case when count(distinct e.event)=1 then case min(e.event) when 'schedule' then 'Agendada' else 'Imediata' end end
    from neo_private.campaign_central_events e where e.publication_id=p.id and e.revision=b.revision and e.recorded_at=b.created_at
    and e.actor_id=p_owner and e.event in ('publish','schedule')),'Tipo não registrado'),
   to_char(b.due_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'),
   summary.total,summary.success,summary.failed,summary.uncertain,summary.cancelled)
 from outcomes summary join neo_private.campaign_wa_rich_batches b on b.id=summary.id
 join neo_private.campaign_central_publications p on p.editor_id=b.editor_id
 join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id and g.owner_id=p_owner
 join neo_private.campaigns c on c.id=g.campaign_id
 left join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=p_owner and v.channel='whatsapp'
 left join neo_private.campaign_product_revisions pv on pv.editor_id=b.editor_id and pv.revision=b.revision and pv.owner_id=p_owner
 on conflict do nothing;
end $function$
;
CREATE OR REPLACE FUNCTION neo_private.campaign_admin_notice_action(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then raise exception 'admin_notice_required' using errcode='42501';end if;
 if p_action='admin_notices' then
  perform neo_private.campaign_admin_notice_sweep(actor);
  return jsonb_build_object('unread',(select count(*) from neo_private.campaign_admin_notices where owner_id=actor and read_at is null),'items',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select id,kind,title,body,created_at,read_at,
  case when split_part(event_key,':',1) in ('app','app-push','wa') then case when event_key like 'app-push:%' then 'app' else split_part(event_key,':',1) end end as channel,
  case when split_part(event_key,':',1) in ('app','app-push','wa') then split_part(event_key,':',2) end as campaign_id from neo_private.campaign_admin_notices where owner_id=actor order by created_at desc limit 50)n),'[]'::jsonb));
 elsif p_action='admin_notice_preferences' then
  if p_data ? 'preferences' then
   if jsonb_typeof(p_data->'preferences') is distinct from 'object' or exists (
    select 1 from jsonb_each(p_data->'preferences') e where e.key not in ('app','whatsapp','completed','failed','connection') or jsonb_typeof(e.value)<>'boolean')
   then raise exception 'admin_notice_invalid_preferences' using errcode='22023';end if;
   insert into neo_private.campaign_admin_notice_preferences(owner_id) values(actor) on conflict do nothing;
   update neo_private.campaign_admin_notice_preferences s set
    app=coalesce((p_data->'preferences'->>'app')::boolean,s.app),
    whatsapp=coalesce((p_data->'preferences'->>'whatsapp')::boolean,s.whatsapp),
    completed=coalesce((p_data->'preferences'->>'completed')::boolean,s.completed),
    failed=coalesce((p_data->'preferences'->>'failed')::boolean,s.failed),
    connection=coalesce((p_data->'preferences'->>'connection')::boolean,s.connection)
   where owner_id=actor;
  end if;
  return coalesce((select to_jsonb(s)-'owner_id' from neo_private.campaign_admin_notice_preferences s where s.owner_id=actor),
   '{"app":true,"whatsapp":true,"completed":true,"failed":true,"connection":true}');
 elsif p_action='admin_notice_read' then
  update neo_private.campaign_admin_notices set read_at=coalesce(read_at,now()) where owner_id=actor and id=(p_data->>'notice_id')::uuid;
  return jsonb_build_object('ok',found);
 end if;
 raise exception 'admin_notice_action_invalid' using errcode='22023';
end $function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_admin_push_claim_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare a uuid; result jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('neo-admin-notice-push-claim',0)) then return '[]'::jsonb;end if;
 for a in select owner_id from neo_private.campaign_wa_official_config where enabled and owner_id is not null
 union select b.owner_id from neo_private.campaign_app_official_batches b where b.starts_at between (select publication_notices_started_at from neo_private.campaign_admin_notice_control where singleton) and now()
 and b.cancelled_at is null loop
  if exists(select 1 from neo_private.admin_members where user_id=a) then perform neo_private.campaign_admin_notice_sweep(a);end if;
 end loop;
 if not coalesce((select push_enabled from neo_private.campaign_admin_notice_control where singleton),false) then return '[]'::jsonb;end if;
 insert into neo_private.campaign_admin_notice_delivery(notice_id,device_id)
 select n.id,d.id from neo_private.campaign_admin_notices n join neo_private.admin_members a on a.user_id=n.owner_id join neo_private.push_devices d on d.user_id=n.owner_id
 where n.created_at>=now()-interval '5 minutes' and n.read_at is null and neo_private.campaign_notice_push_allowed_014(n.owner_id,n.event_key,n.kind)
 and exists(select 1 from public.neo_consents x where x.user_id=n.owner_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
 on conflict do nothing;
 with chosen as (select j.id from neo_private.campaign_admin_notice_delivery j join neo_private.campaign_admin_notices n on n.id=j.notice_id join neo_private.push_devices d on d.id=j.device_id and d.user_id=n.owner_id join neo_private.admin_members a on a.user_id=n.owner_id
 where j.outcome is null and j.attempts<3 and coalesce(j.lease_until,'-infinity')<now() and n.created_at>=now()-interval '5 minutes' and n.read_at is null and neo_private.campaign_notice_push_allowed_014(n.owner_id,n.event_key,n.kind) order by n.created_at,j.id limit 20 for update of j skip locked),
 claimed as (update neo_private.campaign_admin_notice_delivery j set attempts=attempts+1,lease_until=now()+interval '5 minutes' from chosen c where j.id=c.id returning j.id,j.device_id)
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'endpoint',d.endpoint,'keys',d.keys,'kind','campaign_admin',
  'title',case when split_part(notice.event_key,':',1) in ('app','app-push','wa') then left(notice.title,100) end,
  'body',case when split_part(notice.event_key,':',1) in ('app','app-push','wa') then left(notice.body,280) end,
  'campaign_id',case when split_part(notice.event_key,':',1) in ('app','app-push','wa') then split_part(notice.event_key,':',2) end,
  'campaign_channel',case when split_part(notice.event_key,':',1) in ('app','app-push','wa') then case when notice.event_key like 'app-push:%' then 'app' else split_part(notice.event_key,':',1) end end)),'[]'::jsonb)
 into result from claimed c join neo_private.push_devices d on d.id=c.device_id
 join neo_private.campaign_admin_notice_delivery delivery on delivery.id=c.id
 join neo_private.campaign_admin_notices notice on notice.id=delivery.notice_id;
 return result;
end $function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_admin_push_check_v1(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'worker_required' using errcode='42501';end if;
 return coalesce((select push_enabled from neo_private.campaign_admin_notice_control where singleton),false) and exists(select 1 from neo_private.campaign_admin_notice_delivery j join neo_private.campaign_admin_notices n on n.id=j.notice_id join neo_private.push_devices d on d.id=j.device_id and d.user_id=n.owner_id join neo_private.admin_members a on a.user_id=n.owner_id where j.id=p_id and j.outcome is null and j.lease_until>now() and n.read_at is null and neo_private.campaign_notice_push_allowed_014(n.owner_id,n.event_key,n.kind) and n.created_at>=now()-interval '5 minutes'
 and exists(select 1 from public.neo_consents x where x.user_id=n.owner_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted));
end $function$
;
create function public.neo_campaign_admin_notice_preferences_014(p_data jsonb default '{}')
returns jsonb language sql security definer set search_path=pg_catalog as $$
 select neo_private.campaign_admin_notice_action('admin_notice_preferences',p_data)
$$;
revoke all on function public.neo_campaign_admin_notice_preferences_014(jsonb) from public,anon,authenticated;
grant execute on function public.neo_campaign_admin_notice_preferences_014(jsonb) to authenticated;
commit;
