-- Candidate bridge between delegated MCP and the native browser confirmation RPCs.
-- Install only after critical-oauth, generated Production operations and App operation SQL.
-- No activation, grants to broker, data changes or direct confirmation.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$
BEGIN
 IF NOT EXISTS(select 1 from neo_private.connect_ai_environment
 where project_ref='cpslafpzjtbpmoxxysaa' and not critical_manage_enabled and not critical_publish_enabled and not critical_control_enabled)
 OR EXISTS(select 1 from neo_private.connect_production_operation_gate where enabled or media_execution_verified)
 OR EXISTS(select 1 from neo_private.connect_production_app_operation_gate where enabled or media_verified or push_verified)
 OR to_regprocedure('public.neo_campaign_operation_browser_v1(text,jsonb)') IS NULL
 OR to_regprocedure('public.neo_campaign_app_operation_browser_v1(text,jsonb)') IS NULL
 OR to_regprocedure('public.neo_connect_ai_operation_handoff_v1(uuid,text,text,jsonb)') IS NOT NULL
 THEN RAISE EXCEPTION 'handoff_bridge_preflight_mismatch'; END IF;
END $guard$;
CREATE FUNCTION public.neo_connect_ai_operation_handoff_v1(p_connection uuid,p_channel text,p_phase text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
 actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); session_key uuid;
 c neo_private.connect_ai_connections;
 e neo_private.connect_ai_environment;
 can_manage boolean:=false; can_publish boolean:=false; available boolean:=false;
 action_name text;
BEGIN
 IF actor IS NULL OR claims->>'iss' IS DISTINCT FROM 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 OR claims->>'aal' IS DISTINCT FROM 'aal1'
 OR EXISTS(select 1 from jsonb_array_elements(case when jsonb_typeof(claims->'amr')='array' then claims->'amr' else '[]'::jsonb end) x where x->>'method' in ('totp','mfa/totp'))
 OR neo_private.campaign_admin_allowed() IS DISTINCT FROM true
 OR coalesce(p_channel,'') NOT IN ('app','whatsapp')
 OR coalesce(p_phase,'') NOT IN ('capabilities','preview','status')
 OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
 THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 session_key:=nullif(claims->>'session_id','')::uuid;
 IF session_key IS NULL THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM neo_private.connect_ai_environment WHERE project_ref='cpslafpzjtbpmoxxysaa' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 SELECT x.* INTO c FROM neo_private.connect_ai_connections x JOIN neo_private.connect_ai_sessions s ON s.connection_id=x.id
 WHERE x.id=p_connection AND x.owner_id=actor AND x.revoked_at IS NULL AND x.expires_at>clock_timestamp() AND s.expires_at>clock_timestamp()
 AND x.scopes @> array['campaigns:read']::text[] FOR SHARE OF x,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.sessions s WHERE s.id=session_key AND s.user_id=actor AND (s.not_after IS NULL OR s.not_after>clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 IF p_channel='app' THEN
  PERFORM 1 FROM neo_private.connect_production_app_operation_gate WHERE singleton AND enabled AND owner_id=actor AND e.app_read_enabled FOR SHARE;
  available:=FOUND;
 ELSE
  PERFORM 1 FROM neo_private.connect_production_operation_gate WHERE singleton AND enabled AND owner_id=actor FOR SHARE;
  available:=FOUND;
 END IF;
 can_publish:=available AND e.critical_publish_enabled AND 'campaigns:publish'=any(c.scopes);
 can_manage:=available AND p_channel='whatsapp' AND e.critical_manage_enabled AND 'campaigns:manage'=any(c.scopes);
 IF p_phase='capabilities' THEN
  IF p_data<>'{}'::jsonb THEN RAISE EXCEPTION 'handoff_invalid' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('publish',can_publish,'manage',can_manage);
 END IF;
 IF p_phase='preview' THEN
  action_name:=p_data->>'action';
  IF p_channel='app' THEN
   IF NOT can_publish OR coalesce(action_name,'') NOT IN ('app_publish','app_schedule','app_activate') THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
  ELSIF action_name IN ('pause','cancel') THEN
   IF NOT can_manage THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
  ELSIF coalesce(action_name,'') NOT IN ('publish','schedule','schedule_batch','recurrence','replace_schedule','resume','retry') OR NOT can_publish THEN
   RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501';
  END IF;
 ELSE
  IF NOT (can_publish OR can_manage) OR (p_data-'id')<>'{}'::jsonb OR nullif(p_data->>'id','') IS NULL THEN
   RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501';
  END IF;
  -- Shared preview table: never cross channel or owner when looking up a receipt.
  SELECT p.intent->>'action' INTO action_name FROM neo_private.connect_production_operation_previews p
   WHERE p.id=(p_data->>'id')::uuid AND p.owner_id=actor AND coalesce(p.intent->>'channel','whatsapp')=p_channel FOR UPDATE;
  IF NOT FOUND OR (p_channel='app' AND (NOT can_publish OR coalesce(action_name,'') NOT IN ('app_publish','app_schedule','app_activate')))
   OR (p_channel='whatsapp' AND NOT (
      (action_name IN ('pause','cancel') AND can_manage)
      OR (action_name IN ('publish','schedule','schedule_batch','recurrence','replace_schedule','resume','retry') AND can_publish)
   )) OR action_name IS NULL
  THEN RAISE EXCEPTION 'handoff_forbidden' USING ERRCODE='42501'; END IF;
 END IF;
 IF p_channel='app' THEN RETURN public.neo_campaign_app_operation_browser_v1(p_phase,p_data); END IF;
 RETURN public.neo_campaign_operation_browser_v1(p_phase,p_data);
END $fn$;
REVOKE ALL ON FUNCTION public.neo_connect_ai_operation_handoff_v1(uuid,text,text,jsonb) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.neo_connect_ai_operation_handoff_v1(uuid,text,text,jsonb) TO authenticated;
COMMIT;
