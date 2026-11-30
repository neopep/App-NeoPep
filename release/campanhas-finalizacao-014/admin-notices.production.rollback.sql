begin;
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
  return jsonb_build_object('unread',(select count(*) from neo_private.campaign_admin_notices where owner_id=actor and read_at is null),'items',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from (select id,kind,title,body,created_at,read_at from neo_private.campaign_admin_notices where owner_id=actor order by created_at desc limit 50)n),'[]'::jsonb));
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
 return coalesce((select push_enabled from neo_private.campaign_admin_notice_control where singleton),false) and exists(select 1 from neo_private.campaign_admin_notice_delivery j join neo_private.campaign_admin_notices n on n.id=j.notice_id join neo_private.push_devices d on d.id=j.device_id and d.user_id=n.owner_id join neo_private.admin_members a on a.user_id=n.owner_id where j.id=p_id and j.outcome is null and j.lease_until>now() and n.read_at is null and n.created_at>=now()-interval '5 minutes'
 and exists(select 1 from public.neo_consents x where x.user_id=n.owner_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted));
end $function$
;
drop function public.neo_campaign_admin_notice_preferences_014(jsonb);
drop function neo_private.campaign_notice_push_allowed_014(uuid,text,text);
drop table neo_private.campaign_admin_notice_preferences;
alter table neo_private.campaign_admin_notice_control drop column publication_notices_started_at;
commit;
