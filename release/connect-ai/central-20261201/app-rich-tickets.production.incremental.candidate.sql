-- Candidate incremental migration for already-installed Production ticket contract.
-- Reviewed Codex patch at c44b73b6511ec9ca07eee64f858970476e3c4dfd, source baseline 9fd8a60edb585fac7f7e5a975bae0fb5.
-- Must run AFTER media-consent, app-consent-copy and app-rich-draft (gate column exists).
-- No remote execution authorized. Does not recreate table or grant access.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $migration$
DECLARE
 current_def text:=pg_get_functiondef('neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)'::regprocedure);
 baseline_scope text:=$neo_ticket_anchor$array['campaigns:read','campaigns:drafts']::text[]$neo_ticket_anchor$;
 required_scope text:=$neo_ticket_anchor$array['campaigns:read','campaigns:drafts','campaigns:media']::text[]$neo_ticket_anchor$;
 old_fragment text; new_fragment text;
 original_acl aclitem[];
BEGIN
 IF NOT EXISTS(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and not media_enabled and not media_originals_enabled and not app_drafts_enabled and not app_rich_drafts_enabled)
 OR md5(replace(current_def,required_scope,baseline_scope)) IS DISTINCT FROM '9fd8a60edb585fac7f7e5a975bae0fb5'
 OR (length(current_def)-length(replace(current_def,required_scope,'')))/length(required_scope)<>1
 OR NOT EXISTS(select 1 from pg_constraint where conrelid='neo_private.connect_ai_media_tickets'::regclass and conname='connect_ai_media_tickets_channel_check' and pg_get_constraintdef(oid)=$c$CHECK ((channel = 'whatsapp'::text))$c$)
 THEN RAISE EXCEPTION 'app_ticket_delta_preflight_mismatch'; END IF;
 SELECT proacl INTO original_acl FROM pg_proc WHERE oid='neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)'::regprocedure;
 IF has_function_privilege('anon','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','EXECUTE') OR NOT has_function_privilege('neo_connect_ai_broker','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'app_ticket_acl_mismatch'; END IF;
 old_fragment:=$neo_ticket_anchor$declare t neo_private.connect_ai_media_tickets; ch text; cid uuid; pid uuid; bid uuid; rev integer; mt text; sz integer; fn text; bucket text; path text; digest text; object_version text;
 parent neo_private.campaign_central_groups; pub neo_private.campaign_central_publications; latest integer; originals_allowed boolean;
begin
 -- Independent media gate; no dependency on unpublished job RPCs.
 select media_originals_enabled into originals_allowed from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and media_enabled for share;$neo_ticket_anchor$;
 new_fragment:=$neo_ticket_anchor$declare t neo_private.connect_ai_media_tickets; ch text; cid uuid; pid uuid; bid uuid; rev integer; mt text; sz integer; fn text; bucket text; path text; digest text; object_version text;
 parent neo_private.campaign_central_groups; pub neo_private.campaign_central_publications; latest integer; originals_allowed boolean;
 app_parent neo_private.campaign_app_groups; app_pub neo_private.campaign_app_publications;
begin
 -- Independent media gate; no dependency on unpublished job RPCs.
 select media_originals_enabled into originals_allowed from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and media_enabled for share;$neo_ticket_anchor$;
 IF (length(current_def)-length(replace(current_def,old_fragment,'')))/length(old_fragment)<>1 THEN RAISE EXCEPTION 'app_ticket_delta_anchor_mismatch'; END IF;
 current_def:=replace(current_def,old_fragment,new_fragment);
 old_fragment:=$neo_ticket_anchor$ perform pg_advisory_xact_lock(hashtextextended('connect-ai-media:'||p_ticket::text,0));
 if p_action='issue' then
  ch:=p_data->>'channel';cid:=(p_data->>'campaignId')::uuid;pid:=(p_data->>'publicationId')::uuid;bid:=(p_data->>'blockId')::uuid;rev:=(p_data->>'revision')::integer;mt:=p_data->>'mime';sz:=(p_data->>'size')::integer;fn:=p_data->>'name';
  if ch is distinct from 'whatsapp' or cid is null or pid is null or bid is null or rev is null or rev<0 or (mt is distinct from 'image/jpeg' and (not originals_allowed or mt is null or mt not in ('application/pdf','video/mp4')
   or sz not between 8 and 5242880 or length(btrim(fn))>120 or fn ~ '[:*?"<>|]'
   or lower(fn) not like case when mt='application/pdf' then '%.pdf' else '%.mp4' end))
   or sz is null or (mt='image/jpeg' and sz not between 1 and 1048576) or fn is null or length(btrim(fn)) not between 1 and 160 or fn ~ '[/\\]' or fn ~ '[[:cntrl:]]' then raise exception 'invalid_ticket' using errcode='22023';end if;$neo_ticket_anchor$;
 new_fragment:=$neo_ticket_anchor$ perform pg_advisory_xact_lock(hashtextextended('connect-ai-media:'||p_ticket::text,0));
 if p_action='issue' then
  ch:=p_data->>'channel';cid:=(p_data->>'campaignId')::uuid;pid:=(p_data->>'publicationId')::uuid;bid:=(p_data->>'blockId')::uuid;rev:=(p_data->>'revision')::integer;mt:=p_data->>'mime';sz:=(p_data->>'size')::integer;fn:=p_data->>'name';
  if coalesce(ch,'') not in ('app','whatsapp') or cid is null or pid is null or bid is null or rev is null or rev<0 or (mt is distinct from 'image/jpeg' and (not originals_allowed or mt is null or mt not in ('application/pdf','video/mp4')
   or sz not between 8 and 5242880 or length(btrim(fn))>120 or fn ~ '[:*?"<>|]'
   or lower(fn) not like case when mt='application/pdf' then '%.pdf' else '%.mp4' end))
   or sz is null or (mt='image/jpeg' and sz not between 1 and 1048576) or fn is null or length(btrim(fn)) not between 1 and 160 or fn ~ '[/\\]' or fn ~ '[[:cntrl:]]' then raise exception 'invalid_ticket' using errcode='22023';end if;$neo_ticket_anchor$;
 IF (length(current_def)-length(replace(current_def,old_fragment,'')))/length(old_fragment)<>1 THEN RAISE EXCEPTION 'app_ticket_delta_anchor_mismatch'; END IF;
 current_def:=replace(current_def,old_fragment,new_fragment);
 old_fragment:=$neo_ticket_anchor$  if not found then raise exception 'forbidden' using errcode='42501';end if;
 end if;
 -- Revalidate the native target and revision for every ticket action, including finish and reuse.
 select * into parent from neo_private.campaign_central_groups where campaign_id=t.campaign_id and owner_id=p_owner for share;
 if not found or parent.deleted_at is not null or parent.archived_at is not null or parent.paused_at is not null then raise exception 'draft_locked' using errcode='55000';end if;
 select * into pub from neo_private.campaign_central_publications where id=t.publication_id for share;
 if found then
  if pub.campaign_id is distinct from parent.campaign_id or pub.deleted_at is not null or t.revision<1
   or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series where source_publication=pub.id)
   or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.editor_id)
  then raise exception 'draft_locked' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.editor_id,0));
  select max(v.revision) into latest from neo_private.campaign_editor_versions v where v.editor_id=pub.editor_id and v.owner_id=p_owner and v.channel='whatsapp';
  if latest is distinct from t.revision then raise exception 'revision_conflict' using errcode='40001';end if;
 elsif t.revision<>0 then raise exception 'revision_conflict' using errcode='40001';
 end if;
 if t.state='uploading' and t.lease_until<=clock_timestamp() then
  update neo_private.connect_ai_media_tickets set state='uncertain',lease_id=null,lease_until=null where id=p_ticket returning * into t;$neo_ticket_anchor$;
 new_fragment:=$neo_ticket_anchor$  if not found then raise exception 'forbidden' using errcode='42501';end if;
 end if;
 -- Revalidate the native target and revision for every ticket action, including finish and reuse.
 if t.channel='app' then
  if not exists(select 1 from neo_private.connect_ai_environment where app_drafts_enabled and app_rich_drafts_enabled)
   or not exists(select 1 from neo_private.connect_ai_connections where id=p_connection
    and scopes @> array['campaigns:media','campaigns:app-drafts']::text[])
  then raise exception 'app_media_disabled' using errcode='42501';end if;
  select * into app_parent from neo_private.campaign_app_groups where campaign_id=t.campaign_id and owner_id=p_owner for share;
  if not found or app_parent.deleted_at is not null or app_parent.archived_at is not null or app_parent.paused_at is not null
  then raise exception 'draft_locked' using errcode='55000';end if;
  select * into app_pub from neo_private.campaign_app_publications where id=t.publication_id for share;
  if found then
   if app_pub.campaign_id is distinct from app_parent.campaign_id or app_pub.deleted_at is not null or t.revision<1
    or exists(select 1 from neo_private.campaign_app_official_batches where editor_id=app_pub.id)
    or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=app_pub.id)
    or exists(select 1 from neo_private.campaign_product_revisions where editor_id=app_pub.id)
   then raise exception 'draft_locked' using errcode='55000';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||app_pub.id,0));
   select max(v.revision) into latest from neo_private.campaign_editor_versions v
    where v.editor_id=app_pub.id and v.owner_id=p_owner and v.channel='app' and v.source_id=app_parent.campaign_id;
   if latest is distinct from t.revision then raise exception 'revision_conflict' using errcode='40001';end if;
  elsif t.revision<>0 then raise exception 'revision_conflict' using errcode='40001';
  end if;
 else
  select * into parent from neo_private.campaign_central_groups where campaign_id=t.campaign_id and owner_id=p_owner for share;
  if not found or parent.deleted_at is not null or parent.archived_at is not null or parent.paused_at is not null then raise exception 'draft_locked' using errcode='55000';end if;
  select * into pub from neo_private.campaign_central_publications where id=t.publication_id for share;
  if found then
   if pub.campaign_id is distinct from parent.campaign_id or pub.deleted_at is not null or t.revision<1
    or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
    or exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
    or exists(select 1 from neo_private.campaign_weekly_series where source_publication=pub.id)
    or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.editor_id)
   then raise exception 'draft_locked' using errcode='55000';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.editor_id,0));
   select max(v.revision) into latest from neo_private.campaign_editor_versions v where v.editor_id=pub.editor_id and v.owner_id=p_owner and v.channel='whatsapp';
   if latest is distinct from t.revision then raise exception 'revision_conflict' using errcode='40001';end if;
  elsif t.revision<>0 then raise exception 'revision_conflict' using errcode='40001';
  end if;
 end if;
 if t.state='uploading' and t.lease_until<=clock_timestamp() then
  update neo_private.connect_ai_media_tickets set state='uncertain',lease_id=null,lease_until=null where id=p_ticket returning * into t;$neo_ticket_anchor$;
 IF (length(current_def)-length(replace(current_def,old_fragment,'')))/length(old_fragment)<>1 THEN RAISE EXCEPTION 'app_ticket_delta_anchor_mismatch'; END IF;
 current_def:=replace(current_def,old_fragment,new_fragment);
 ALTER TABLE neo_private.connect_ai_media_tickets DROP CONSTRAINT connect_ai_media_tickets_channel_check;
 ALTER TABLE neo_private.connect_ai_media_tickets ADD CONSTRAINT connect_ai_media_tickets_channel_check CHECK (channel IN ('app','whatsapp'));
 EXECUTE current_def;
 IF (SELECT proacl FROM pg_proc WHERE oid='neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)'::regprocedure) IS DISTINCT FROM original_acl
 OR has_function_privilege('anon','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'app_ticket_acl_changed'; END IF;
END $migration$;
COMMIT;
