-- Roll back sync extension only; retain existing reconnect requests and audit history.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if md5(pg_get_functiondef('neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure))<>'e3f41d5f7e46b423cea6f52e823d8d2e'
 or md5(pg_get_functiondef('neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)'::regprocedure))<>'15b0de471ffc7759b2b8aace1d004355'
 then raise exception 'connect_command_contract_changed';end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests where command<>'reconnect' or state in ('queued','claimed'))
 then raise exception 'connect_sync_history_requires_review';end if;
end
$guard$;
create or replace function neo_private.connect_wa_reconnect_admin(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path=pg_catalog as $fn$
declare actor uuid:=auth.uid(); target uuid; request_key uuid; link uuid; job neo_private.connect_wa_reconnect_requests;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_admin_required' using errcode='42501';end if;
 if p_action='wa_reconnect_status' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'device_id',r.device_id,'connection_id',r.connection_id,
    'state',case when r.state in ('queued','claimed') and r.expires_at<=clock_timestamp() then 'expired' else r.state end,
    'created_at',r.created_at,'expires_at',r.expires_at,'result',r.result))
   from (select distinct on (device_id) * from neo_private.connect_wa_reconnect_requests
    where owner_id=actor order by device_id,created_at desc,id desc) r),'[]'::jsonb);
 end if;
 if p_action is distinct from 'wa_reconnect_request' or jsonb_typeof(p_data) is distinct from 'object'
  or (p_data-array['id','request_id'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 target:=(p_data->>'id')::uuid; request_key:=(p_data->>'request_id')::uuid;
 if target is null or request_key is null then raise exception 'connect_command_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_devices where id=target and owner_id=actor and state='approved' for share;
 if not found then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target,0));
 select * into job from neo_private.connect_wa_reconnect_requests where id=request_key;
 if found then
  if job.owner_id<>actor or job.device_id<>target then raise exception 'connect_command_conflict' using errcode='23505';end if;
  return jsonb_build_object('id',job.id,'state',case when job.state in ('queued','claimed') and job.expires_at<=clock_timestamp() then 'expired' else job.state end);
 end if;
 -- Never guess which account to reconnect.
 select case when count(*)=1 then (array_agg(id))[1] end into link
  from neo_private.connect_wa_connections where owner_id=actor and device_id=target and status<>'revoked';
 if link is null then raise exception 'connect_single_binding_required' using errcode='55000';end if;
 select * into job from neo_private.connect_wa_reconnect_requests where owner_id=actor and device_id=target
  and connection_id=link and state in ('queued','claimed') and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then return jsonb_build_object('id',job.id,'state',job.state);end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests where device_id=target and created_at>clock_timestamp()-interval '15 seconds') then
  raise exception 'connect_command_rate_limit' using errcode='55000';
 end if;
 insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id)
 values(request_key,actor,target,link) returning * into job;
 return jsonb_build_object('id',job.id,'state',job.state);
end
$fn$;
revoke all on function neo_private.connect_wa_reconnect_admin(text,jsonb) from public,anon,authenticated,service_role;

create or replace function neo_private.connect_wa_reconnect_device(p_action text,p_device uuid,p_secret text,p_data jsonb)
returns jsonb language plpgsql set search_path=pg_catalog as $fn$
declare actor uuid:=neo_private.connect_wa_assert_device(p_device,p_secret); job neo_private.connect_wa_reconnect_requests; link uuid; outcome text;
begin
 if neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'connect_command_invalid' using errcode='22023';end if;
 link:=(p_data->>'connection_id')::uuid;
 if p_action='wa_reconnect_claim' then
  if (p_data-array['connection_id'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
  if link is null then return null;end if;
  perform 1 from neo_private.connect_wa_connections c where c.id=link and c.owner_id=actor and c.device_id=p_device and c.status<>'revoked' for share;
  if not found then return null;end if;
  select * into job from neo_private.connect_wa_reconnect_requests r where r.owner_id=actor and r.device_id=p_device
   and r.connection_id=link and r.state='queued' and r.expires_at>clock_timestamp() order by r.created_at limit 1 for update skip locked;
  if not found then return null;end if;
  update neo_private.connect_wa_reconnect_requests set state='claimed',claimed_at=clock_timestamp(),fence=gen_random_uuid() where id=job.id returning * into job;
  return jsonb_build_object('id',job.id,'connection_id',job.connection_id,'fence',job.fence,'expires_at',job.expires_at);
 end if;
 if p_action is distinct from 'wa_reconnect_finish' or (p_data-array['id','fence','connection_id','result'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 outcome:=p_data->>'result';
 if outcome is null or outcome not in ('connected','no_saved_session','busy','connection_changed','local_error') then raise exception 'connect_command_invalid' using errcode='22023';end if;
 select * into job from neo_private.connect_wa_reconnect_requests r where r.id=(p_data->>'id')::uuid and r.owner_id=actor
  and r.device_id=p_device and r.connection_id=link and r.fence=(p_data->>'fence')::uuid for update;
 if not found then raise exception 'connect_command_unavailable' using errcode='42501';end if;
 if job.state in ('connected','failed') and job.result=outcome then return jsonb_build_object('ok',true);end if;
 if job.state<>'claimed' or job.expires_at<=clock_timestamp() then return jsonb_build_object('ok',false);end if;
 if outcome='connected' and not exists(select 1 from neo_private.connect_wa_connections c where c.id=link and c.device_id=p_device
   and c.owner_id=actor and c.status='connected' and c.last_seen_at>=job.claimed_at and c.last_seen_at>clock_timestamp()-interval '30 seconds')
 then return jsonb_build_object('ok',false);end if;
 update neo_private.connect_wa_reconnect_requests set state=case when outcome='connected' then 'connected' else 'failed' end,
  result=outcome,finished_at=clock_timestamp() where id=job.id;
 return jsonb_build_object('ok',true);
end
$fn$;
revoke all on function neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb) from public,anon,authenticated,service_role;


alter table neo_private.connect_wa_reconnect_requests
 drop column command,drop column sync_revision,drop column completed_revision,
 drop constraint connect_wa_reconnect_requests_result_check,
 add constraint connect_wa_reconnect_requests_result_check check(result in ('connected','no_saved_session','busy','connection_changed','local_error'));
notify pgrst,'reload schema';
commit;
