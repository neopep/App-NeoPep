-- Candidate discovery only. Apply after retained copy and incremental tickets.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $guard$
BEGIN
 IF NOT EXISTS(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa'
  and not retained_copy_enabled and not copy_rich_enabled and not app_rich_drafts_enabled)
 OR to_regprocedure('public.neo_connect_ai_retained_copy_v1(uuid,text,jsonb)') IS NULL
 OR to_regprocedure('public.neo_connect_ai_copy_source_v1(uuid,uuid,uuid,text,integer,uuid,uuid)') IS NULL
 THEN RAISE EXCEPTION 'retained_discovery_preflight_mismatch'; END IF;
END $guard$;
-- Expose only gate metadata, not data or write access.
GRANT SELECT(retained_copy_enabled,copy_rich_enabled,app_rich_drafts_enabled) ON neo_private.connect_ai_environment TO neo_connect_ai_broker;
COMMIT;
