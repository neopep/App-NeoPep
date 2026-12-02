-- Production candidate only. Do not apply before coordinated OAuth consent rollout.
-- Run as migration owner inside a transaction; preserve existing connections.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
 reg text:=pg_get_functiondef('public.neo_connect_ai_connections(text,uuid,text,text)'::regprocedure);
 ticket text:=pg_get_functiondef('neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)'::regprocedure);
 writer text:=pg_get_functiondef('public.neo_connect_ai_jpeg_draft_v1(uuid,jsonb)'::regprocedure);
 old_scope text:=$s$array['campaigns:read','campaigns:drafts']::text[]$s$;
 new_scope text:=$s$array['campaigns:read','campaigns:drafts','campaigns:media']::text[]$s$;
 anchor text:=$s$ elsif p_action='inspect' then$s$;
 branch text:=$s$ elsif p_action='register_media' then
  if not exists(select 1 from neo_private.connect_ai_environment
   where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and media_enabled) then
   raise exception 'connect_ai_media_disabled' using errcode='42501';
  end if;
  insert into neo_private.connect_ai_connections(owner_id,client_id,label,scopes)
  values(actor,p_client,btrim(p_label),array['campaigns:read','campaigns:drafts','campaigns:media']::text[]) returning * into item;
 elsif p_action='inspect' then$s$;
BEGIN
 IF NOT EXISTS(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and not media_enabled and not media_originals_enabled)
  OR md5(reg)<>'f77eeeaa3b5f9cba228eadab6cbf7891'
  OR md5(ticket)<>'9fd8a60edb585fac7f7e5a975bae0fb5'
  OR md5(writer)<>'e52da9724121e4373e7e41add0be9238'
  OR (select count(*) from neo_private.connect_ai_connections where scopes @> array['campaigns:media']::text[])<>0
 THEN RAISE EXCEPTION 'production preflight mismatch'; END IF;
 IF (length(reg)-length(replace(reg,anchor,'')))/length(anchor)<>1
 OR (length(ticket)-length(replace(ticket,old_scope,'')))/length(old_scope)<>1
 OR (length(writer)-length(replace(writer,old_scope,'')))/length(old_scope)<>1
 THEN RAISE EXCEPTION 'unexpected function anchors'; END IF;
 ALTER TABLE neo_private.connect_ai_connections DROP CONSTRAINT connect_ai_connections_scopes_check;
 ALTER TABLE neo_private.connect_ai_connections ADD CONSTRAINT connect_ai_connections_scopes_check CHECK (
  scopes=ARRAY['campaigns:read']::text[] OR
  scopes=ARRAY['campaigns:read','campaigns:drafts']::text[] OR
  scopes=ARRAY['campaigns:read','campaigns:drafts','campaigns:media']::text[]
 );
 EXECUTE replace(reg,anchor,branch);
 EXECUTE replace(ticket,old_scope,new_scope);
 EXECUTE replace(writer,old_scope,new_scope);
END $guard$;
-- Existing ACLs are retained by CREATE OR REPLACE. No grants, connections,
-- gate flips, publications or uploads. New scope requires explicit registration.
