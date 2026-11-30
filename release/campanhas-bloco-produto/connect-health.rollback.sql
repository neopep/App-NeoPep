-- Restore the inspected original definition only, refusing subsequent unrelated changes.
begin;
do $rollback$
declare
 current_def text := pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure);
 added text := $health$ if p_action='health' then
  if auth.uid() is null or neo_private.campaign_admin_allowed() is distinct from true then
   raise exception 'Administrador obrigatório.' using errcode='42501';
  end if;
  return jsonb_build_object(
   'server_now',statement_timestamp(),
   'devices',coalesce((select jsonb_agg(jsonb_build_object(
     'id',d.id,'label',d.label,'state',d.state,'version',d.version,'last_seen',d.last_seen))
     from (select id,label,state,version,last_seen from neo_private.connect_devices
           order by last_seen desc nulls last,id limit 100) d),'[]'::jsonb),
   'connections',coalesce((select jsonb_agg(jsonb_build_object(
     'device_id',c.device_id,'status',c.status,'last_seen_at',c.last_seen_at))
     from neo_private.connect_wa_connections c
     join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
     where d.state='approved' and c.status<>'revoked'
       and c.device_id in (select id from neo_private.connect_devices
           order by last_seen desc nulls last,id limit 100)),'[]'::jsonb));
 elsif p_action='snapshot' then$health$;
 restored text;
begin
 if md5(current_def) <> '36f624e0e21966c8dae379c04efe26dd' or strpos(current_def,added)=0 then
  raise exception 'connect_admin_definition_changed';
 end if;
 restored := replace(current_def,added,' if p_action=''snapshot'' then');
 if md5(restored) <> 'dd9afbd69efc3d9d5bb29c1ad6a085cb' then
  raise exception 'connect_admin_rollback_mismatch';
 end if;
 execute restored;
end
$rollback$;
notify pgrst,'reload schema';
commit;
