-- Candidate only. Apply after connect-reconnect.candidate.sql. Keep all existing dispatch gates.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if to_regclass('neo_private.connect_wa_reconnect_requests') is null
 or strpos(pg_get_functiondef('public.neo_connect_device(text,uuid,text,jsonb)'::regprocedure),'connect_wa_reconnect_device')=0
 or strpos(pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure),'connect_wa_reconnect_admin')=0
 then raise exception 'connect_reconnect_required';end if;
 if md5(pg_get_functiondef('neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure))<>'664911504682321ce27a21611a5f6843'
 or md5(pg_get_functiondef('neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)'::regprocedure))<>'a5c354a4b6fc3f2e20e4150772c1e0dd' then raise exception 'connect_command_contract_changed';end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests where state in ('queued','claimed') and expires_at>clock_timestamp()) then raise exception 'connect_active_commands_require_review';end if;
end
$guard$;
alter table neo_private.connect_wa_reconnect_requests
 add column command text not null default 'reconnect' check(command in ('reconnect','sync_groups')),
 add column sync_revision bigint,
 add column completed_revision bigint,
 drop constraint connect_wa_reconnect_requests_result_check,
 add constraint connect_wa_reconnect_requests_result_check check(result in
 ('connected','groups_synced','no_saved_session','busy','connection_changed','local_error'));

create or replace function neo_private.connect_wa_reconnect_admin(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path=pg_catalog as $fn$
declare actor uuid:=auth.uid(); target uuid; request_key uuid; link uuid; command_kind text; job neo_private.connect_wa_reconnect_requests;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_admin_required' using errcode='42501';end if;
 if p_action='wa_reconnect_status' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'device_id',r.device_id,'connection_id',r.connection_id,'command',r.command,
    'state',case when r.state in ('queued','claimed') and r.expires_at<=clock_timestamp() then 'expired' else r.state end,
    'created_at',r.created_at,'expires_at',r.expires_at,'result',r.result))
   from (select distinct on (device_id) * from neo_private.connect_wa_reconnect_requests
    where owner_id=actor order by device_id,created_at desc,id desc) r),'[]'::jsonb);
 end if;
 if p_action is distinct from 'wa_reconnect_request' or jsonb_typeof(p_data) is distinct from 'object'
  or (p_data-array['id','request_id','command'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 command_kind:=coalesce(p_data->>'command','reconnect');
 if command_kind not in ('reconnect','sync_groups') then raise exception 'connect_command_invalid' using errcode='22023';end if;
 target:=(p_data->>'id')::uuid; request_key:=(p_data->>'request_id')::uuid;
 if target is null or request_key is null then raise exception 'connect_command_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_devices where id=target and owner_id=actor and state='approved' and (command_kind='reconnect' or version='0.2.30') for share;
 if not found then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target,0));
 select * into job from neo_private.connect_wa_reconnect_requests where id=request_key;
 if found then
  if job.owner_id<>actor or job.device_id<>target or job.command<>command_kind then raise exception 'connect_command_conflict' using errcode='23505';end if;
  return jsonb_build_object('id',job.id,'state',case when job.state in ('queued','claimed') and job.expires_at<=clock_timestamp() then 'expired' else job.state end);
 end if;
 -- Never guess which account to reconnect.
 select case when count(*)=1 then (array_agg(id))[1] end into link
  from neo_private.connect_wa_connections where owner_id=actor and device_id=target and status<>'revoked';
 if link is null then raise exception 'connect_single_binding_required' using errcode='55000';end if;
 select * into job from neo_private.connect_wa_reconnect_requests where owner_id=actor and device_id=target
  and connection_id=link and state in ('queued','claimed') and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then
  if job.command<>command_kind then raise exception 'connect_command_busy' using errcode='55000';end if;
  return jsonb_build_object('id',job.id,'state',job.state);
 end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests where device_id=target and created_at>clock_timestamp()-interval '15 seconds') then
  raise exception 'connect_command_rate_limit' using errcode='55000';
 end if;
 insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,command)
 values(request_key,actor,target,link,command_kind) returning * into job;
 return jsonb_build_object('id',job.id,'state',job.state);
end
$fn$;
revoke all on function neo_private.connect_wa_reconnect_admin(text,jsonb) from public,anon,authenticated,service_role;

create or replace function neo_private.connect_wa_reconnect_device(p_action text,p_device uuid,p_secret text,p_data jsonb)
returns jsonb language plpgsql set search_path=pg_catalog as $fn$
declare actor uuid:=neo_private.connect_wa_assert_device(p_device,p_secret); job neo_private.connect_wa_reconnect_requests; link uuid; outcome text; group_rows jsonb; actual_revision bigint;
begin
 if neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'connect_command_invalid' using errcode='22023';end if;
 link:=(p_data->>'connection_id')::uuid;
 if p_action='wa_reconnect_claim' then
  if (p_data-array['connection_id'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
  if link is null then return null;end if;
  select c.revision into actual_revision from neo_private.connect_wa_connections c where c.id=link and c.owner_id=actor and c.device_id=p_device and c.status<>'revoked' for share;
  if not found then return null;end if;
  select * into job from neo_private.connect_wa_reconnect_requests r where r.owner_id=actor and r.device_id=p_device
   and r.connection_id=link and (r.command='reconnect' or exists (
    select 1 from neo_private.connect_devices where id=p_device and version='0.2.30'))
   and r.state='queued' and r.expires_at>clock_timestamp() order by r.created_at limit 1 for update skip locked;
  if not found then return null;end if;
  update neo_private.connect_wa_reconnect_requests set state='claimed',claimed_at=clock_timestamp(),sync_revision=actual_revision,fence=gen_random_uuid() where id=job.id returning * into job;
  return jsonb_build_object('id',job.id,'connection_id',job.connection_id,'command',job.command,'fence',job.fence,'expires_at',job.expires_at);
 end if;
 if p_action is distinct from 'wa_reconnect_finish' or (p_data-array['id','fence','connection_id','result','groups'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 outcome:=p_data->>'result';
 if outcome is null or outcome not in ('connected','groups_synced','no_saved_session','busy','connection_changed','local_error') then raise exception 'connect_command_invalid' using errcode='22023';end if;
 select * into job from neo_private.connect_wa_reconnect_requests r where r.id=(p_data->>'id')::uuid and r.owner_id=actor
  and r.device_id=p_device and r.connection_id=link and r.fence=(p_data->>'fence')::uuid for update;
 if not found then raise exception 'connect_command_unavailable' using errcode='42501';end if;
 if (job.command='reconnect' and outcome='groups_synced') or (job.command='sync_groups' and outcome='connected')
    or ((p_data?'groups')<>(outcome='groups_synced')) then raise exception 'connect_command_invalid' using errcode='22023';end if;
 if job.state in ('connected','failed') and job.result=outcome then
  return jsonb_build_object('ok',true,'revision',job.completed_revision);
 end if;
 if job.state<>'claimed' or job.expires_at<=clock_timestamp() then return jsonb_build_object('ok',false);end if;
 if outcome='connected' and not exists(select 1 from neo_private.connect_wa_connections c where c.id=link and c.device_id=p_device
   and c.owner_id=actor and c.status='connected' and c.last_seen_at>=job.claimed_at and c.last_seen_at>clock_timestamp()-interval '30 seconds')
 then return jsonb_build_object('ok',false);end if;
 if outcome='groups_synced' then
  group_rows:=p_data->'groups';
  if jsonb_typeof(group_rows) is distinct from 'array' or pg_column_size(group_rows)>131072 then
   raise exception 'connect_command_invalid' using errcode='22023';
  end if;
  if jsonb_array_length(group_rows)>500 or exists(
   select 1 from jsonb_array_elements(group_rows) r(item)
   where jsonb_typeof(item)<>'object' or (item-array['group_jid','display_name','participant_count'])<>'{}'::jsonb
     or coalesce(item->>'group_jid','') !~ '^[0-9-]{1,64}@g[.]us$'
     or jsonb_typeof(item->'display_name') is distinct from 'string'
     or char_length(btrim(item->>'display_name')) not between 1 and 120
     or case when item->>'participant_count' is null then false
       when jsonb_typeof(item->'participant_count')<>'number' or item->>'participant_count' !~ '^[0-9]{1,10}$' then true
       else (item->>'participant_count')::numeric>2147483647 end
  ) or exists(select 1 from jsonb_array_elements(group_rows) r(item) group by item->>'group_jid' having count(*)>1)
  then raise exception 'connect_command_invalid' using errcode='22023';end if;
  select c.revision into actual_revision from neo_private.connect_wa_connections c
   where c.id=link and c.device_id=p_device and c.owner_id=actor and c.status='connected' for update;
  if not found or actual_revision is distinct from job.sync_revision then
   update neo_private.connect_wa_reconnect_requests set state='failed',result='connection_changed',finished_at=clock_timestamp() where id=job.id;
   return jsonb_build_object('ok',true);
  end if;
  -- Remote refresh updates only the metadata of already authorized groups.
  -- An incomplete snapshot must leave the previous selection intact.
  if exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=link
    and not exists(select 1 from jsonb_array_elements(group_rows) r(item) where item->>'group_jid'=g.group_jid)) then
   update neo_private.connect_wa_reconnect_requests set state='failed',result='local_error',finished_at=clock_timestamp() where id=job.id;
   return jsonb_build_object('ok',true);
  end if;
  update neo_private.connect_wa_selected_groups g set display_name=btrim(r.item->>'display_name'),
   participant_count=(r.item->>'participant_count')::integer,updated_at=clock_timestamp()
   from jsonb_array_elements(group_rows) r(item) where g.connection_id=link and g.group_jid=r.item->>'group_jid';
  update neo_private.connect_wa_connections set revision=revision+1,last_synced_at=clock_timestamp()
   where id=link returning revision into actual_revision;
 end if;
 update neo_private.connect_wa_reconnect_requests set state=case when outcome in ('connected','groups_synced') then 'connected' else 'failed' end,
  completed_revision=case when outcome='groups_synced' then actual_revision end,
  result=outcome,finished_at=clock_timestamp() where id=job.id;
 return jsonb_build_object('ok',true,'revision',case when outcome='groups_synced' then actual_revision end);
end
$fn$;
revoke all on function neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb) from public,anon,authenticated,service_role;

commit;
