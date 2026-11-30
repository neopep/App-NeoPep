begin;

do $$begin
 if md5(pg_get_functiondef(to_regprocedure('neo_private.campaign_wa_official_allowed(uuid,uuid,text)'))) is distinct from 'e32f12aea8c9642c66dfb9766d45e3f9'
 or position('campaign_wa_deadline_reached_01429(job.batch_id,job.due_at)' in
  pg_get_functiondef(to_regprocedure('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)')))=0
 then raise exception 'campaign_wa_01429_contract_changed'; end if;
end$$;
-- Run only after verifying this is the official Production project and pg_cron is installed.
create function neo_private.campaign_wa_prepare_01429()
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare
 target record;
 ts timestamptz:=statement_timestamp();
 inserted integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('campaign-wa-prepare-01429',0)) then return 0; end if;
 for target in
  select distinct c.owner_id,c.device_id,c.id as connection_id
  from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id and b.owner_id=m.owner_id
  join neo_private.campaign_wa_official_config cfg on cfg.singleton and cfg.enabled
    and cfg.owner_id=m.owner_id and cfg.connection_id=m.connection_id and (cfg.group_jid is null or cfg.group_jid=m.group_jid)
  join neo_private.connect_wa_selected_groups g on g.connection_id=m.connection_id and g.group_jid=m.group_jid
  join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=m.owner_id
  join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
  where b.cancelled_at is null and m.state='waiting' and m.attempts=0
    and m.due_at<=ts+interval '2 minutes'
    and (b.wait_minutes is not null or m.due_at>=ts-interval '15 minutes')
    and not neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at)
    and (cfg.schedule_enabled or b.due_at<=b.created_at)
    and c.status in ('connected','disconnected') and d.state='approved' and d.version='0.2.30'
    and d.last_seen between ts-interval '60 seconds' and ts
    and (select enabled from neo_private.campaign_wa_rich_control where singleton)
    and not coalesce((select paused from neo_private.connect_config),true)
    and neo_private.campaign_product_wa_recheck_v1(b.id)
    and not exists(select 1 from neo_private.campaign_wa_rich_messages x
      where x.connection_id=c.id and x.state in ('leased','started'))
  order by c.device_id
 loop
  perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target.device_id,0));
  if (select count(*) from neo_private.connect_wa_connections c where c.device_id=target.device_id
      and c.owner_id=target.owner_id and c.status<>'revoked')<>1 then continue; end if;
  if exists(select 1 from neo_private.campaign_dispatch_presence p where p.device_id=target.device_id
    and p.connection_id=target.connection_id and p.session_ready and p.bridge_version='wa-text-v1' and p.seen_at between ts-interval '90 seconds' and ts)
   or exists(select 1 from neo_private.connect_wa_reconnect_requests r where r.device_id=target.device_id
    and (
     (r.state in ('queued','claimed') and r.expires_at>ts)
     or r.created_at>ts-interval '5 minutes'
     or (r.connection_id=target.connection_id and r.result='no_saved_session'
      and r.finished_at>ts-interval '15 minutes'
      and not exists(select 1 from neo_private.campaign_dispatch_presence p
       where p.connection_id=target.connection_id and p.device_id=target.device_id
        and p.session_ready and p.seen_at>=r.finished_at and p.seen_at<=ts))
    ))
   then continue; end if;
  insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,command)
   values(gen_random_uuid(),target.owner_id,target.device_id,target.connection_id,'reconnect');
  inserted:=inserted+1;
 end loop;
 return inserted;
end;
$$;
revoke all on function neo_private.campaign_wa_prepare_01429() from public,anon,authenticated,service_role;
-- Activation is separate: schedule SELECT neo_private.campaign_wa_prepare_01429() once per minute as migration owner.
commit;
