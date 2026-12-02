-- Use instead of the original windows-control candidate, after critical-oauth. No remote execution.
-- CANDIDATE: Production only. Gate off; reuse existing Windows queue.
begin;
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure)) is distinct from '99ebbd9613cdfc6a6e154a26ffd135b3'
 or md5(pg_get_functiondef('neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure)) is distinct from 'c822c9dbce08890ada59b65ef7527765'
 or to_regprocedure('public.neo_connect_ai_windows_v1(uuid,text,jsonb)') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name='windows_control_enabled')
 then raise exception 'windows_control_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column windows_control_enabled boolean not null default false;
create function public.neo_connect_ai_windows_v1(p_connection_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid();
 target uuid; expected_link uuid; actual_link uuid; request_key uuid; command_kind text;
 granted text[]; command_result jsonb; commands jsonb; bindings integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 if p_action is null or p_action not in ('diagnostics','groups','command_status','reconnect','sync_groups')
 or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'connect_ai_windows_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and windows_control_enabled
  and (p_action in ('diagnostics','groups','command_status') or critical_control_enabled) for share;
 if not found then raise exception 'connect_ai_windows_disabled' using errcode='42501';end if;
 select c.scopes into granted from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_scope_required' using errcode='42501';end if;
 if p_action in ('diagnostics','groups','command_status') and p_data<>'{}'::jsonb
 then raise exception 'connect_ai_windows_invalid' using errcode='22023';end if;
 if p_action='diagnostics' then
  return jsonb_build_object('server_now',statement_timestamp(),'devices',coalesce((
   select jsonb_agg(jsonb_build_object('device_id',d.id,'label',left(d.label,120),'version',d.version,
    'last_seen',d.last_seen,'connections',coalesce((select jsonb_agg(jsonb_build_object(
      'connection_id',c.id,'label',left(c.label,120),'state',c.status,'last_seen_at',c.last_seen_at,
      'last_synced_at',c.last_synced_at)) from neo_private.connect_wa_connections c
      where c.owner_id=actor and c.device_id=d.id and c.status<>'revoked'),'[]'::jsonb),
    'can_sync_groups',d.version in ('0.2.30','0.2.31','0.2.32','0.2.33','0.2.34','0.2.35','0.2.36')) order by d.last_seen desc nulls last)
   from (select * from neo_private.connect_devices where owner_id=actor and state='approved'
         order by last_seen desc nulls last,id limit 100)d),'[]'::jsonb));
 elsif p_action='groups' then
  return coalesce((select jsonb_agg(jsonb_build_object('name',left(g.name,120),'state',g.state) order by g.name)
    from (select c.name,c.state from neo_private.campaign_wa_sync_catalog(actor)c
    where c.state in ('eligible','stale','disconnected','unavailable') and exists(
      select 1 from neo_private.campaign_wa_official_config f where f.singleton and f.enabled and f.owner_id=actor
      and split_part(c.id,':',1)=f.connection_id::text and (f.group_jid is null or split_part(c.id,':',2)=f.group_jid))
    order by c.name,c.id limit 100)g),'[]'::jsonb);
 elsif p_action='command_status' then
  commands:=public.neo_connect_admin('wa_reconnect_status','{}'::jsonb);
  if jsonb_typeof(commands) is distinct from 'array' then raise exception 'connect_ai_windows_contract' using errcode='55000';end if;
  return coalesce((select jsonb_agg(jsonb_build_object('request_id',c->'id','device_id',c->'device_id',
   'connection_id',c->'connection_id','command',c->'command','state',c->'state','created_at',c->'created_at',
   'expires_at',c->'expires_at','result',case when c->>'result' in ('no_saved_session','busy','connection_changed','local_error') then c->'result' end))
   from jsonb_array_elements(commands)c where c->>'state' in ('queued','claimed','connected','failed','expired')),'[]'::jsonb);
 end if;
 -- Draft consent alone must never authorize remote control.
 if not granted @> array['connect:control']::text[] then raise exception 'connect_ai_control_scope_required' using errcode='42501';end if;
 if (p_data-array['device_id','connection_id','request_id'])<>'{}'::jsonb then raise exception 'connect_ai_windows_invalid' using errcode='22023';end if;
 target:=(p_data->>'device_id')::uuid; expected_link:=(p_data->>'connection_id')::uuid; request_key:=(p_data->>'request_id')::uuid;
 if target is null or expected_link is null or request_key is null then raise exception 'connect_ai_windows_invalid' using errcode='22023';end if;
 command_kind:=case when p_action='reconnect' then 'reconnect' else 'sync_groups' end;
 perform 1 from neo_private.connect_devices where id=target and owner_id=actor and state='approved'
  and (command_kind='reconnect' or version in ('0.2.30','0.2.31','0.2.32','0.2.33','0.2.34','0.2.35','0.2.36')) for update;
 if not found then raise exception 'connect_ai_device_unavailable' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wa-reconnect:'||target,0));
 perform 1 from neo_private.connect_wa_connections where device_id=target and owner_id=actor and status<>'revoked' for share;
 select count(*),(array_agg(id))[1] into bindings,actual_link from neo_private.connect_wa_connections
  where owner_id=actor and device_id=target and status<>'revoked';
 if bindings<>1 or actual_link is distinct from expected_link then raise exception 'connect_ai_binding_changed' using errcode='55000';end if;
 command_result:=public.neo_connect_admin('wa_reconnect_request',jsonb_build_object('id',target,'request_id',request_key,'command',command_kind));
 if command_result->>'id' is null or coalesce(command_result->>'state','') not in ('queued','claimed','connected','failed','expired') then
  raise exception 'connect_ai_windows_contract' using errcode='55000';end if;
 return jsonb_build_object('request_id',command_result->'id','state',command_result->'state');
end $fn$;
revoke all on function public.neo_connect_ai_windows_v1(uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_connect_ai_windows_v1(uuid,text,jsonb) to authenticated;
grant select(windows_control_enabled) on neo_private.connect_ai_environment to neo_connect_ai_broker;
do $verify$ begin
 if (select windows_control_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','public.neo_connect_ai_windows_v1(uuid,text,jsonb)','execute')
 or not has_function_privilege('authenticated','public.neo_connect_ai_windows_v1(uuid,text,jsonb)','execute')
 then raise exception 'windows_control_privilege_check_failed';end if;
 begin
  perform public.neo_connect_ai_windows_v1(gen_random_uuid(),'reconnect','{}'::jsonb);
  raise exception 'unauthorized_remote_control_allowed';
 exception when insufficient_privilege then null;
 end;
 if md5(pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure)) is distinct from '99ebbd9613cdfc6a6e154a26ffd135b3'
 or md5(pg_get_functiondef('neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure)) is distinct from 'c822c9dbce08890ada59b65ef7527765'
 then raise exception 'native_windows_changed';end if;
end $verify$;
commit;
