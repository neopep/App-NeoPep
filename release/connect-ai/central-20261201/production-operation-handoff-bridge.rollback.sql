-- Candidate rollback: disable Worker operation discovery before applying.
-- This removes only the MCP bridge. Native preview history, approvals and batches remain intact.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $guard$
BEGIN
 IF EXISTS(select 1 from neo_private.connect_production_operation_gate where enabled or media_execution_verified)
 OR EXISTS(select 1 from neo_private.connect_production_app_operation_gate where enabled or media_verified or push_verified)
 THEN RAISE EXCEPTION 'handoff_bridge_close_native_gates_first'; END IF;
END $guard$;
DROP FUNCTION IF EXISTS public.neo_connect_ai_operation_handoff_v1(uuid,text,text,jsonb);
COMMIT;
