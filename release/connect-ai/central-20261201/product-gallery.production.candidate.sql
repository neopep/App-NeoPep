-- Candidate only; apply with coordinated media consent migration, never standalone.
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $check$ BEGIN
 IF md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'c41b803181c6863f83940268cc4ea3b2'
 OR md5(pg_get_functiondef('public.neo_campaign_product_draft_v1(text,jsonb)'::regprocedure))<>'26f2c379dd301e948401348705eb6ec8'
 OR md5(pg_get_functiondef('public.neo_campaign_product_revision_v1(text,jsonb)'::regprocedure))<>'83197c8c19a56cf4939c7bd253e941b6'
 OR NOT EXISTS(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and not media_enabled and not media_originals_enabled)
 OR to_regprocedure('public.neo_connect_ai_product_gallery_v1(uuid,jsonb)') IS NOT NULL
 THEN RAISE EXCEPTION 'commercial_preflight_mismatch'; END IF;
END $check$;
CREATE FUNCTION public.neo_connect_ai_product_gallery_v1(p_connection_id uuid,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog' AS $fn$
DECLARE
 actor uuid:=auth.uid(); parent neo_private.campaign_central_groups;
 pub neo_private.campaign_central_publications; previous neo_private.campaign_product_revisions;
 cid uuid; pid uuid; rid uuid; bid uuid; product_id uuid; rev integer;
 product jsonb; offer jsonb; draft jsonb; blocks jsonb; block jsonb; photo jsonb;
 gallery jsonb:='[]'; paths text[]:='{}'; path text; idx integer; position_index integer;
 caption text; general jsonb; marker uuid; i integer; result jsonb;
BEGIN
 IF actor IS NULL OR auth.jwt()->>'iss' IS DISTINCT FROM 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 OR neo_private.campaign_admin_allowed() IS DISTINCT FROM true THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM neo_private.connect_ai_environment WHERE project_ref='cpslafpzjtbpmoxxysaa' AND drafts_enabled AND media_enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'media_disabled' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM neo_private.connect_ai_connections c JOIN neo_private.connect_ai_sessions s ON s.connection_id=c.id
 WHERE c.id=p_connection_id AND c.owner_id=actor AND c.revoked_at IS NULL AND c.expires_at>now() AND s.expires_at>now()
 AND c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:media']::text[] FOR SHARE OF c,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>20000
 OR (p_data-array['campaignId','publicationId','requestId','revision','title','blockId','productId','photos','generalCaption'])<>'{}'::jsonb
 OR NOT (p_data ?& array['campaignId','publicationId','requestId','revision','blockId','productId','photos'])
 THEN RAISE EXCEPTION 'invalid_draft' USING ERRCODE='22023'; END IF;
 cid:=(p_data->>'campaignId')::uuid; pid:=(p_data->>'publicationId')::uuid; rid:=(p_data->>'requestId')::uuid;
 bid:=(p_data->>'blockId')::uuid; product_id:=(p_data->>'productId')::uuid; rev:=(p_data->>'revision')::integer;
 IF cid IS NULL OR pid IS NULL OR rid IS NULL OR bid IS NULL OR product_id IS NULL OR rev IS NULL OR rev<0
 OR jsonb_typeof(p_data->'photos') IS DISTINCT FROM 'array'
 OR jsonb_array_length(p_data->'photos') NOT BETWEEN 1 AND 6 THEN RAISE EXCEPTION 'invalid_draft' USING ERRCODE='22023'; END IF;
 SELECT * INTO parent FROM neo_private.campaign_central_groups WHERE campaign_id=cid AND owner_id=actor FOR UPDATE;
 IF NOT FOUND OR parent.deleted_at IS NOT NULL OR parent.archived_at IS NOT NULL OR parent.paused_at IS NOT NULL THEN RAISE EXCEPTION 'draft_locked' USING ERRCODE='55000'; END IF;
 SELECT * INTO pub FROM neo_private.campaign_central_publications WHERE id=pid FOR UPDATE;
 IF FOUND THEN
  IF pub.campaign_id IS DISTINCT FROM cid OR pub.deleted_at IS NOT NULL OR rev<1
  OR EXISTS(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
  OR EXISTS(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
  OR EXISTS(select 1 from neo_private.campaign_weekly_series where source_publication=pid)
  THEN RAISE EXCEPTION 'draft_locked' USING ERRCODE='55000'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('campaign-product:'||pub.editor_id,0));
  SELECT * INTO previous FROM neo_private.campaign_product_revisions WHERE editor_id=pub.editor_id AND owner_id=actor AND channel='whatsapp' ORDER BY revision DESC LIMIT 1;
  IF NOT FOUND OR previous.revision IS DISTINCT FROM rev OR p_data ? 'title' THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE='40001'; END IF;
  draft:=previous.draft;
 ELSE
  IF rev<>0 OR jsonb_typeof(p_data->'title') IS DISTINCT FROM 'string' OR length(btrim(p_data->>'title')) NOT BETWEEN 1 AND 120
  OR EXISTS(select 1 from neo_private.campaign_product_revisions where editor_id=pid)
  OR EXISTS(select 1 from neo_private.campaign_editor_versions where editor_id=pid)
  THEN RAISE EXCEPTION 'invalid_draft' USING ERRCODE='22023'; END IF;
  draft:=jsonb_build_object('title',btrim(p_data->>'title'),'blocks','[]'::jsonb,'groups','[]'::jsonb,'planned_local','','timezone','America/Sao_Paulo','audience','all');
 END IF;
 -- Never accept prices, links, file paths or custom art from the client.
 product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',product_id));
 IF product->>'id' IS DISTINCT FROM product_id::text OR product->>'visibility' IS DISTINCT FROM 'public'
 OR product->'hidden' IS DISTINCT FROM 'false'::jsonb OR product->'active' IS DISTINCT FROM 'true'::jsonb
 OR coalesce((product->>'stock')::integer,0)<=0 OR jsonb_typeof(product->'gallery') IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'reference_unavailable' USING ERRCODE='55000'; END IF;
 offer:=product->'offer';
 IF offer IS NOT NULL AND offer<>'null'::jsonb AND
 (coalesce((offer->>'price_cents')::integer,0)<1 OR (offer->>'original_price_cents') IS DISTINCT FROM (product->>'price_cents')
 OR (offer->>'price_cents')::integer>=(product->>'price_cents')::integer OR (offer->>'valid_until')::timestamptz<=clock_timestamp())
 THEN RAISE EXCEPTION 'reference_unavailable' USING ERRCODE='55000'; END IF;
 FOR photo IN SELECT value FROM jsonb_array_elements(p_data->'photos') LOOP
  IF jsonb_typeof(photo) IS DISTINCT FROM 'object' OR (photo-array['index','caption'])<>'{}'::jsonb
  OR jsonb_typeof(photo->'index') IS DISTINCT FROM 'number' OR jsonb_typeof(photo->'caption') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'invalid_photo' USING ERRCODE='22023'; END IF;
  idx:=(photo->>'index')::integer; caption:=btrim(photo->>'caption'); path:=product->'gallery'->>idx;
  IF idx NOT BETWEEN 0 AND 5 OR nullif(path,'') IS NULL OR path=ANY(paths) OR length(caption)>1000
  OR caption ~* 'https?://|www[.]|/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
  THEN RAISE EXCEPTION 'invalid_photo' USING ERRCODE='22023'; END IF;
  paths:=array_append(paths,path);
  gallery:=gallery||jsonb_build_array(jsonb_build_object('source','gallery','path',path,'caption',caption));
 END LOOP;
 blocks:=draft->'blocks';
 IF jsonb_typeof(blocks) IS DISTINCT FROM 'array' OR EXISTS(select 1 from jsonb_array_elements(blocks) b group by b->>'id' having count(*)>1) THEN RAISE EXCEPTION 'invalid_draft' USING ERRCODE='22023'; END IF;
 SELECT value,(n-1)::integer INTO block,position_index FROM jsonb_array_elements(blocks) WITH ORDINALITY x(value,n) WHERE value->>'id'=bid::text;
 IF FOUND THEN
  IF block->>'type' IS DISTINCT FROM 'product_draft' OR block->>'ref' IS DISTINCT FROM product_id::text THEN RAISE EXCEPTION 'invalid_block' USING ERRCODE='22023'; END IF;
  -- Do not silently discard existing custom art; it has a different approval contract.
  IF EXISTS(select 1 from jsonb_array_elements(block->'product_media') p where p->>'source' IS DISTINCT FROM 'gallery') THEN RAISE EXCEPTION 'custom_art_locked' USING ERRCODE='55000'; END IF;
  block:=block||jsonb_build_object('product_media',gallery,'album_native',true);
  blocks:=jsonb_set(blocks,array[position_index::text],block);
 ELSE
  position_index:=jsonb_array_length(blocks);
  block:=jsonb_build_object('id',bid,'type','product_draft','product_version',1,'ref',product_id,'text','','product_media',gallery,'album_native',true);
  blocks:=blocks||jsonb_build_array(block);
 END IF;
 IF p_data ? 'generalCaption' THEN
  general:=p_data->'generalCaption';
  IF jsonb_typeof(general) IS DISTINCT FROM 'object' OR (general-array['id','text'])<>'{}'::jsonb
  OR jsonb_typeof(general->'text') IS DISTINCT FROM 'string' OR length(btrim(general->>'text')) NOT BETWEEN 1 AND 1000
  OR general->>'text' ~* 'https?://|www[.]|/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
  OR coalesce(general->>'id','') !~ '^01432001-' THEN RAISE EXCEPTION 'invalid_caption' USING ERRCODE='22023'; END IF;
  marker:=(general->>'id')::uuid; caption:=btrim(general->>'text');
  i:=position_index+1;
  IF EXISTS(select 1 from jsonb_array_elements(blocks) WITH ORDINALITY x(b,n) where b->>'id'=marker::text and n<>i+1) THEN RAISE EXCEPTION 'invalid_caption' USING ERRCODE='22023'; END IF;
  IF blocks->i->>'type'='text' AND left(blocks->i->>'id',9) IN ('01432001-','01432002-','01421000-') THEN
   blocks:=jsonb_set(blocks,array[i::text],jsonb_build_object('id',marker,'type','text','text',caption));
  ELSE
   blocks:=jsonb_insert(blocks,array[position_index::text],jsonb_build_object('id',marker,'type','text','text',caption),true);
  END IF;
 END IF;
 IF jsonb_array_length(blocks)>32 THEN RAISE EXCEPTION 'invalid_draft' USING ERRCODE='22023'; END IF;
 -- Validate native combined captions without altering markers.
 PERFORM neo_private.campaign_caption_attach_01432(blocks);
 result:=public.neo_campaign_central_v1('product_save',jsonb_build_object('campaign_id',cid,'publication_id',pid,'request_id',rid,'revision',rev,'draft',jsonb_set(draft,'{blocks}',blocks)));
 IF (result->>'revision')::integer IS DISTINCT FROM rev+1 THEN RAISE EXCEPTION 'revision_conflict' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('publicationId',pid,'revision',rev+1,'status','draft_saved');
END $fn$;
REVOKE ALL ON FUNCTION public.neo_connect_ai_product_gallery_v1(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.neo_connect_ai_product_gallery_v1(uuid,jsonb) TO authenticated;
