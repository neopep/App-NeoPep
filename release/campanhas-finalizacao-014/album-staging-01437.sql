-- Same reviewed 0.2.33 candidate in Teste.
update neo_private.campaign_album_gate_v1 set approved_version='0.2.33',enabled=true where singleton and approved_version='0.2.32';
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure) is distinct from 'e6d3f0b79e02eca3dc7bdc9610b1223a' then raise exception 'baseline changed: campaign_product_wa_plan_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_product_wa_plan_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_recheck boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions%rowtype;
 cfg neo_private.campaign_wa_test_config%rowtype;
 bl jsonb; photo jsonb; product jsonb; offer jsonb; target text;
 local_time text; due timestamptz;
 price integer; original integer; expiry timestamptz; caption text; media_identity jsonb; source_identity jsonb; media_bucket text; media_path text; media_mime text;
 plan jsonb:='[]'::jsonb; snapshot jsonb; group_count integer; first_photo boolean;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then raise exception 'wa_gallery_admin_required' using errcode='42501';end if;
 if p_editor is null or p_revision is null or p_scheduled is null then raise exception 'wa_gallery_invalid_request' using errcode='22023';end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor and channel='whatsapp' and (not p_recheck or revision=p_revision) order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then raise exception 'wa_gallery_revision_changed' using errcode='40001';end if;
 select * into strict cfg from neo_private.campaign_wa_test_config where singleton;
 group_count:=jsonb_array_length(saved.draft->'groups');
 if saved.draft->'groups' is distinct from jsonb_build_array(cfg.connection_id::text||':'||cfg.group_jid)
 or (select count(distinct value) from jsonb_array_elements_text(saved.draft->'groups'))<>group_count
 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_destinations');end if;
 for target in select value from jsonb_array_elements_text(saved.draft->'groups') loop
  if split_part(target,':',1) is distinct from cfg.connection_id::text
  or not exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=cfg.connection_id and cfg.connection_id::text||':'||g.group_jid=target)
  or neo_private.campaign_wa_test_allowed(actor,cfg.connection_id,split_part(target,':',2)) is distinct from true
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','destination_not_authorized');end if;
 end loop;
 if p_scheduled then
  local_time:=nullif(saved.draft->>'planned_local','');
  due:=neo_private.campaign_wall_time(local_time,'America/Sao_Paulo');
  if due is null or (not p_recheck and due<=statement_timestamp()) or due>statement_timestamp()+interval '90 days'
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_schedule');end if;
 end if;
 if not exists(select 1 from jsonb_array_elements(saved.draft->'blocks') b where b->>'type'='product_draft') then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','empty_gallery');end if;
 for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(saved.draft->'blocks')) loop
  if bl ? 'album_id' then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','native_album_unavailable');end if;
  if bl->>'type' in ('text','link','image','file') then
   caption:=coalesce(bl->>'text','');media_identity:=null;media_bucket:=null;media_path:=null;media_mime:=null;
   if bl->>'type'='text' then
    if length(btrim(caption)) not between 1 and 2000 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','text_invalid');end if;
   elsif bl->>'type'='link' then
    if length(coalesce(bl->>'url','')) not between 9 and 1800
       or bl->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
       or bl->>'url' ~* '/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
       or length(caption)>160 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','link_invalid');end if;
    caption:=concat_ws(E'\n',nullif(caption,''),bl->>'url');
   elsif bl->>'type'='image' then
    media_bucket:='neo-campaign-images';media_path:=bl->>'media_path';
    if length(caption)>1000 or coalesce(media_path,'') !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$' or split_part(media_path,'/',1)<>actor::text
     then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,'image/jpeg',1048576);
   else
    if length(caption)>1000 or not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)
     or not neo_private.campaign_original_valid(actor,bl)
     or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id where c.id=cfg.connection_id and c.owner_id=actor and d.owner_id=actor and d.state='approved' and d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33'))
     then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','original_unavailable');end if;
    media_bucket:='neo-campaign-originals';media_path:=bl->>'media_path';
    media_mime:=case when media_path like '%.pdf' then 'application/pdf' when media_path like '%.mov' then 'video/quicktime' else 'video/mp4' end;
    media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,media_mime,52428800);
   end if;
   if media_bucket is not null and media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind',bl->>'type','body',caption,'media_bucket',media_bucket,'media_path',media_path,'media_identity',media_identity,'original_mime',media_mime,'original_name',case when bl->>'type'='file' then bl->>'name' end));
   continue;
  end if;
  if bl->>'type' is distinct from 'product_draft' or bl->'product_version' is distinct from '1'::jsonb
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','mixed_blocks_not_supported_yet');end if;
  product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',bl->>'ref'));
  if product is null or product->>'visibility' is distinct from 'public' or product->'hidden' is distinct from 'false'::jsonb
  or product->'active' is distinct from 'true'::jsonb or coalesce((product->>'stock')::int,0)<=0
  or coalesce((product->>'price_cents')::int,0)<=0
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','product_unavailable');end if;
  price:=(product->>'price_cents')::int; original:=null; expiry:=null; offer:=product->'offer';
  if jsonb_typeof(offer)='object' then
   price:=(offer->>'price_cents')::int; original:=(offer->>'original_price_cents')::int;
   expiry:=(offer->>'valid_until')::timestamptz;
   if price is null or price<=0 or original is null or original<=price or (expiry is not null and expiry<=greatest(coalesce(due,statement_timestamp()),statement_timestamp()))
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_revalidation_required');end if;
  end if;
  caption:=left(product->>'label',150)||E'\n*R$ '||(price/100)::text||','||lpad((price%100)::text,2,'0')||'*';
  if original is not null then caption:=caption||E'\nDe R$ '||(original/100)::text||','||lpad((original%100)::text,2,'0');end if;
  if length(btrim(coalesce(bl->>'text','')))>0 then caption:=caption||E'\n\n'||btrim(bl->>'text');end if;
  caption:=caption||E'\n\nhttps://teste.app.neopep.com.br/?produto='||(product->>'id')||'#loja';
  if length(caption)>1000 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','caption_too_long');end if;
  first_photo:=true;
  for photo in select value from jsonb_array_elements(bl->'product_media') loop
   media_path:=photo->>'path';source_identity:=null;
   if photo->>'source'='gallery' then
    if not coalesce((product->'gallery') ? media_path,false) then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    media_bucket:='neo-shop-products';
   elsif photo->>'source'='custom' then
    if coalesce(photo->>'id','') !~ '^[a-f0-9-]{36}$' or media_path is distinct from actor::text||'/'||(photo->>'id')||'.jpg'
    then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    source_identity:=neo_private.campaign_product_wa_media_identity_v1('neo-campaign-draft-art',media_path,'image/jpeg',1048576);
    if source_identity is null or nullif(source_identity->>'etag','') is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','custom_art_copy_required');end if;
    media_bucket:='neo-campaign-images';
   else return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,'image/jpeg',1048576);
   if media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   if source_identity is not null and (source_identity->>'etag' is distinct from media_identity->>'etag' or source_identity->>'size' is distinct from media_identity->>'size') then
    return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','custom_art_copy_required');end if;
   if photo ? 'offer_snapshot' and (photo->'offer_snapshot'->'price_cents' is distinct from to_jsonb(price)
    or photo->'offer_snapshot'->'original_price_cents' is distinct from to_jsonb(original)
    or not (photo->'offer_snapshot' ? 'valid_until')
    or (photo->'offer_snapshot'->>'valid_until')::timestamptz is distinct from expiry)
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_art_changed');end if;
   if first_photo and neo_private.campaign_product_photo_caption_014(photo)<>'' and length(caption)+2+length(neo_private.campaign_product_photo_caption_014(photo))>1000
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','caption_too_long');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind','image','product_id',product->>'id','price_cents',price,'original_price_cents',original,
    'offer_valid_until',expiry,'media_bucket',media_bucket,'media_path',media_path,'media_identity',media_identity,'source_identity',source_identity,'body',case when first_photo then caption||case when neo_private.campaign_product_photo_caption_014(photo)<>'' then E'\n\n'||neo_private.campaign_product_photo_caption_014(photo) else '' end else neo_private.campaign_product_photo_caption_014(photo) end));
   first_photo:=false;
  end loop;
  if first_photo then plan:=plan||jsonb_build_array(jsonb_build_object('kind','text','product_id',product->>'id','price_cents',price,
    'original_price_cents',original,'offer_valid_until',expiry,'body',caption));end if;
 end loop;
 if jsonb_array_length(plan)>6 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','transport_limit','message_count_per_group',jsonb_array_length(plan));end if;
 snapshot:=jsonb_build_object('owner',actor,'editor_id',p_editor,'revision',p_revision,'groups',saved.draft->'groups',
  'local_time',local_time,'messages',plan);
 return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','explicit_publication_authorization_pending',
  'preview_valid',true,'destination_count',group_count,'message_count_per_group',jsonb_array_length(plan),
  'preview',snapshot-'owner','confirmation_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'::regprocedure) is distinct from 'c214f55d5e37d500499ee15896e1818d' then raise exception 'baseline changed: campaign_wa_auto_rebind';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_wa_auto_rebind(p_actor uuid, p_device uuid, p_connection uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare cfg neo_private.campaign_wa_test_config%rowtype;
begin
 if p_actor is null or auth.uid() is distinct from p_actor
 or not coalesce(neo_private.campaign_admin_allowed(),false)
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then return false;end if;
 -- Fast path for ordinary heartbeat: no write or lock when the binding has not changed.
 if not exists(select 1 from neo_private.campaign_wa_test_config f where singleton and enabled and owner_id=p_actor and connection_id<>p_connection) then return false;end if;
 select * into cfg from neo_private.campaign_wa_test_config where singleton and enabled and owner_id=p_actor and connection_id<>p_connection for update skip locked;
 if not found or coalesce((select paused from neo_private.connect_config where singleton),true) then return false;end if;
 -- Explicit revocation only. A transient outage is not authority to change the sender.
 if not exists(select 1 from neo_private.connect_wa_connections old
  join neo_private.connect_wa_connections fresh on fresh.id=p_connection and fresh.created_at>old.created_at
  where old.id=cfg.connection_id and old.owner_id=p_actor and old.device_id=p_device and old.status='revoked'
   and fresh.owner_id=p_actor and fresh.device_id=p_device and fresh.status='connected') then return false;end if;
 if (select count(*) from neo_private.connect_wa_connections where owner_id=p_actor and status='connected')<>1 then return false;end if;
 if not exists(select 1 from neo_private.connect_wa_connections c
  join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
  join neo_private.campaign_dispatch_presence h on h.device_id=d.id and h.connection_id=c.id
  where c.id=p_connection and c.owner_id=p_actor and c.device_id=p_device and c.status='connected'
   and c.last_seen_at>now()-interval '90 seconds' and c.last_synced_at>now()-interval '24 hours'
   and c.revision>0 and d.state='approved' and d.version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33')
   and d.last_seen>now()-interval '90 seconds' and h.session_ready and h.bridge_version='wa-text-v1'
   and h.seen_at>now()-interval '90 seconds'
   and exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=c.id
    and g.group_jid=cfg.group_jid)) then return false;end if;
 -- No reassignment of destinations, reservations or batches. Fail closed while work is unresolved.
 if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started','uncertain'))
 or exists(select 1 from neo_private.campaign_wa_publications where dispatch_state in ('waiting','leased','started','uncertain'))
 or exists(select 1 from neo_private.campaign_manual_claims where state='reserved') then return false;end if;
 update neo_private.campaign_wa_test_config set connection_id=p_connection
 where singleton and enabled and owner_id=p_actor and connection_id=cfg.connection_id;
 if found then raise log 'NeoPep WhatsApp binding automatically updated (test)';return true;end if;
 return false;
end;$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure) is distinct from 'b957cb23b82c2f6e5e1bbc038d87c74b' then raise exception 'baseline changed: neo_campaign_rich_device_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_rich_device_v1(p_action text, p_device uuid, p_secret text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 d neo_private.connect_devices%rowtype;
 t neo_private.campaign_wa_test_config%rowtype;
 m neo_private.campaign_wa_rich_messages%rowtype;
 v_fence uuid;
 outcome text;
 receipt text;
begin
 if actor is null or p_device is null or p_secret is null or p_secret !~ '^[0-9a-f]{64}$'
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then raise exception 'rich_device_unauthorized' using errcode='42501';end if;
 select * into d from neo_private.connect_devices where id=p_device and owner_id=actor
 and state='approved' and version>='0.2.12' and last_seen>now()-interval '90 seconds'
 and secret_hash=sha256(convert_to(p_secret,'UTF8'));
 if not found then raise exception 'rich_device_unauthorized' using errcode='42501';end if;
 select * into strict t from neo_private.campaign_wa_test_config where singleton;
 if not (select enabled from neo_private.campaign_wa_rich_control where singleton)
 or not neo_private.campaign_wa_test_ready(actor,t.connection_id,t.group_jid)
 or not exists(select 1 from neo_private.connect_wa_connections c where c.id=t.connection_id and c.device_id=p_device)
 then return null;end if;
 if p_action='delivery_receipt' then
  -- No recipient IDs, content or phone numbers persisted. Match only the authenticated device's own dispatch.
  if (d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and not neo_private.campaign_album_device_ok_v1(d.version)) or coalesce(p_data->>'status','') not in ('server_ack','delivery_ack','send_error')
    or coalesce(length(p_data->>'message_id'),0) not between 1 and 160
    or coalesce(p_data->>'group_jid','') !~ '^[0-9-]{1,64}@g[.]us$' then
    raise exception 'campaign_delivery_receipt_invalid' using errcode='22023';end if;
  if neo_private.campaign_record_album_child_01433(actor,p_device,t.connection_id,p_data) then return jsonb_build_object('ok',true);end if;
  update neo_private.campaign_wa_rich_messages as receipt_row set
    server_ack_at=case when p_data->>'status' in ('server_ack','delivery_ack') then coalesce(receipt_row.server_ack_at,now()) else receipt_row.server_ack_at end,
    delivery_ack_at=case when p_data->>'status'='delivery_ack' then coalesce(receipt_row.delivery_ack_at,now()) else receipt_row.delivery_ack_at end,
    send_error_at=case when p_data->>'status'='send_error' then coalesce(receipt_row.send_error_at,now()) else receipt_row.send_error_at end,
    send_error_code=case when p_data->>'status'='send_error' then case when coalesce(p_data->>'error_code','') ~ '^[0-9]{1,5}$' then p_data->>'error_code' else 'unknown' end else receipt_row.send_error_code end
   where receipt_row.owner_id=actor and receipt_row.device_id=p_device and receipt_row.connection_id=t.connection_id
    and receipt_row.state='accepted' and receipt_row.album_items is null and receipt_row.receipt_id=p_data->>'message_id' and receipt_row.group_jid=p_data->>'group_jid'
    and receipt_row.sent_at>now()-interval '7 days';
  return jsonb_build_object('ok',found);
 end if;
  if p_action='claim' then
  perform pg_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0));
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  -- Não reexecutar entregas com desfecho incerto. Timeout vira estado terminal.
  update neo_private.campaign_wa_rich_messages set state='uncertain'
   where owner_id=actor and state in ('leased','started') and lease_until<now();
  select job.* into m from neo_private.campaign_wa_rich_messages job
   join neo_private.campaign_wa_rich_batches b on b.id=job.batch_id
   where job.owner_id=actor and job.connection_id=t.connection_id and job.group_jid=t.group_jid
    and b.cancelled_at is null and job.state='waiting' and job.due_at<=now() and not neo_private.campaign_wa_deadline_reached_01429(job.batch_id,job.due_at)
    and neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') and neo_private.campaign_wa_review_allows(job.batch_id)
    and (job.kind<>'file' or (d.version in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_v1'='true'::jsonb and coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)))
    
    and (job.kind<>'file' or job.original_mime not in ('video/mp4','video/quicktime') or (d.version in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'native_video_v1'='true'::jsonb))
    and (job.kind<>'file' or exists(select 1 from storage.objects o
      where o.bucket_id='neo-campaign-originals' and o.name=job.media_path
      and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then
         ((o.metadata->>'size')::int between 8 and 5242880 and job.original_mime in ('application/pdf','video/mp4'))
         or (d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_25mb'='true'::jsonb and (job.original_mime='video/mp4' or (job.original_mime='video/quicktime' and d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_mov'='true'::jsonb))
             and (o.metadata->>'size')::int between 8 and 26214400) or (d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_50mb'='true'::jsonb and job.original_mime in ('application/pdf','video/mp4','video/quicktime') and (o.metadata->>'size')::int between 8 and 52428800)
         else false end))
    and (job.kind<>'album' or (neo_private.campaign_album_device_ok_v1(d.version) and p_data->'album_v1'='true'::jsonb and neo_private.campaign_album_items_valid_v1(actor,job.album_items)))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages preceding
        where preceding.batch_id=job.batch_id and preceding.connection_id=job.connection_id
          and preceding.group_jid=job.group_jid and preceding.sequence<job.sequence
          and (preceding.state<>'accepted' or (preceding.send_error_at is not null and preceding.delivery_ack_at is null)))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages recent
        where recent.batch_id=job.batch_id and recent.state='accepted' and recent.sent_at>now()-interval '3 seconds')
    and not exists(select 1 from neo_private.campaign_wa_rich_messages active
        where active.owner_id=actor and active.state in ('leased','started'))
   order by job.due_at,b.created_at,job.sequence limit 1 for update of job skip locked;
  if not found then return null;end if;
  update neo_private.campaign_wa_rich_messages set state='leased',attempts=1,
   fence=gen_random_uuid(),lease_until=now()+case when m.kind='album' then interval '240 seconds' when m.kind='file' then interval '180 seconds' else interval '60 seconds' end,device_id=p_device where id=m.id returning * into m;
  insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'leased',p_device);
  return jsonb_build_object('id',m.id,'fence',m.fence,'connection_id',m.connection_id);
 end if;
 if p_action not in ('start','finish') then raise exception 'rich_action_invalid' using errcode='22023';end if;
 v_fence:=(p_data->>'fence')::uuid;
 select * into m from neo_private.campaign_wa_rich_messages
  where id=(p_data->>'id')::uuid and device_id=p_device and owner_id=actor
   and connection_id=t.connection_id and group_jid=t.group_jid and fence=v_fence and lease_until>now()
  for update;
 if not found then raise exception 'rich_lease_invalid' using errcode='42501';end if;
 if p_action='start' then
  perform pg_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0));
  if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=m.batch_id and not neo_private.campaign_parent_enabled(b.editor_id,'whatsapp')) then return null;end if;
  if not neo_private.campaign_wa_review_allows(m.batch_id) then raise exception 'review_required' using errcode='42501';end if;
  
 if m.kind='file' and m.original_mime in ('video/mp4','video/quicktime') and (d.version not in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or p_data->'native_video_v1' is distinct from 'true'::jsonb) then raise exception 'native_video_required' using errcode='42501';end if;
 if m.kind='file' and not exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=m.media_path
    and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then
      ((o.metadata->>'size')::int between 8 and 5242880 and m.original_mime in ('application/pdf','video/mp4'))
      or (d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_25mb'='true'::jsonb and (m.original_mime='video/mp4' or (m.original_mime='video/quicktime' and d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_mov'='true'::jsonb))
          and (o.metadata->>'size')::int between 8 and 26214400) or (d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_50mb'='true'::jsonb and m.original_mime in ('application/pdf','video/mp4','video/quicktime') and (o.metadata->>'size')::int between 8 and 52428800)
      else false end) then raise exception 'rich_original_capacity' using errcode='42501';end if;
 if m.state<>'leased' or (m.kind='file' and (d.version not in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or p_data->'originals_v1' is distinct from 'true'::jsonb or not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false))) then raise exception 'rich_lease_not_available' using errcode='42501';end if;
  if m.kind='album' and (not neo_private.campaign_album_device_ok_v1(d.version) or p_data->'album_v1' is distinct from 'true'::jsonb or not neo_private.campaign_album_items_valid_v1(actor,m.album_items)) then raise exception 'rich_album_capacity' using errcode='42501';end if;

  if not neo_private.campaign_product_wa_recheck_v1(m.batch_id) then
   update neo_private.campaign_wa_rich_messages set state='cancelled',lease_until=null
   where batch_id=m.batch_id and owner_id=actor and connection_id=m.connection_id and group_jid=m.group_jid
    and (id=m.id or state='waiting');
   insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'cancelled',p_device);
   return null;
  end if;
  if neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at) then
   update neo_private.campaign_wa_rich_messages set state='waiting',lease_until=null,fence=null,device_id=null,attempts=greatest(attempts-1,0) where id=m.id;
   return null;
  end if;
  update neo_private.campaign_wa_rich_messages set state='started' where id=m.id;
  insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'started',p_device);
  return jsonb_build_object('id',m.id,'group_jid',m.group_jid,'kind',m.kind,'text',m.body,
   'media_bucket',m.media_bucket,'media_path',m.media_path,'original_mime',m.original_mime,'original_name',m.original_name,'album_items',m.album_items);
 end if;
 outcome:=p_data->>'outcome';receipt:=nullif(p_data->>'receipt_id','');
 if m.state<>'started' or outcome not in ('accepted','refused','uncertain')
 or (outcome='accepted' and (receipt is null or length(receipt)>200))
 then raise exception 'rich_receipt_invalid' using errcode='22023';end if;
 update neo_private.campaign_wa_rich_messages set state=outcome,receipt_id=case when outcome='accepted' then receipt end,
   album_receipt=case when m.album_items is not null and jsonb_typeof(p_data->'album_receipt')='object'
    then jsonb_build_object('message_id',p_data->'album_receipt'->'message_id',
      'media',coalesce(p_data->'album_receipt'->'media','[]'::jsonb)) end,
   sent_at=now(),lease_until=null,
   blocked_reason=case when outcome='refused' and receipt is null and ((d.version in ('0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->>'blocked_reason'='previous_421') or (d.version in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and m.kind='file' and m.original_mime in ('video/mp4','video/quicktime') and p_data->>'blocked_reason'='video_conversion')) then p_data->>'blocked_reason' else null end
   where id=m.id;
 insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id,receipt_present)
   values(m.id,outcome,p_device,receipt is not null and outcome='accepted');
 if outcome<>'accepted' then
  update neo_private.campaign_wa_rich_messages set state='cancelled'
   where batch_id=m.batch_id and owner_id=m.owner_id and connection_id=m.connection_id
    and group_jid=m.group_jid and sequence>m.sequence and state='waiting';
 end if;
 return jsonb_build_object('ok',true);
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure) is distinct from 'a33de1a122946969471c28890da0821e' then raise exception 'baseline changed: neo_campaign_rich_admin_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_rich_admin_v1(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 t neo_private.campaign_wa_test_config%rowtype;
 v neo_private.campaign_editor_versions%rowtype;
 batch neo_private.campaign_wa_rich_batches%rowtype;
 req uuid;
 current_revision integer;
 local_time text;
 due timestamptz;
 fingerprint text;
 bl jsonb;
 kind text;
 body text;
 image_path text;
 image_bucket text;
 product_row record;
 source_title text;
 n integer:=0;
 album jsonb;
 seen_albums text[]:='{}';
 media_size bigint;
 original_mime text;
 original_name text;
begin
 if actor is null or not neo_private.campaign_admin_allowed()
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then raise exception 'rich_admin_not_allowed' using errcode='42501';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'rich_payload_invalid' using errcode='22023';end if;
 select * into strict t from neo_private.campaign_wa_test_config where singleton for share;
 if p_action='diagnostics' then
  return jsonb_build_object('enabled',(select enabled from neo_private.campaign_wa_rich_control where singleton),
   'ready',coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
     and neo_private.campaign_wa_test_ready(actor,t.connection_id,t.group_jid)
     and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
       where c.id=t.connection_id and d.owner_id=actor and (d.version in ('0.2.12','0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or neo_private.campaign_album_device_ok_v1(d.version)) and d.state='approved'),
   'destination',t.connection_id::text||':'||t.group_jid,'max_blocks',6,'max_image_bytes',1048576,
 'album_ready',neo_private.campaign_wa_test_ready(actor,t.connection_id,t.group_jid)
  and coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
  and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices dev on dev.id=c.device_id
   where c.id=t.connection_id and dev.owner_id=actor and dev.state='approved' and dev.last_seen>now()-interval '90 seconds'
    and neo_private.campaign_album_device_ok_v1(dev.version)),
 
   'originals_enabled',coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false));
 end if;
 if p_action='status' then
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc,s.sequence) from (
   select m.id,m.batch_id,m.sequence,m.kind,m.connection_id,m.group_jid,
     (select g.display_name from neo_private.connect_wa_selected_groups g
       where g.connection_id=m.connection_id and g.group_jid=m.group_jid limit 1) as group_name,
     (m.state='waiting' and exists(select 1 from neo_private.campaign_wa_rich_messages prior
       where prior.batch_id=m.batch_id and prior.connection_id=m.connection_id and prior.group_jid=m.group_jid
         and prior.sequence<m.sequence and (prior.state in ('refused','uncertain','cancelled')
          or (prior.state='accepted' and prior.send_error_at is not null and prior.delivery_ack_at is null)))) as blocked_by_previous,
     case when m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null then 'failed' else m.state end as dispatch_state,
     m.state as transport_state,
     case when m.state='refused' and m.blocked_reason='previous_421' then 'paused_previous_421'
     when m.state='refused' and m.blocked_reason='video_conversion' then 'video_conversion_failed'
     when m.state='accepted' then
       case when m.delivery_ack_at is not null then 'delivered'
            when m.send_error_at is not null then 'rejected'
            when m.server_ack_at is not null then 'server_ack'
            else 'awaiting_confirmation' end
       else m.state end as delivery_state,
     m.attempts as dispatch_attempts,
     m.due_at as scheduled_at,m.sent_at,m.receipt_id is not null as has_receipt,
     m.receipt_id is not null as has_local_receipt,
     m.server_ack_at,m.delivery_ack_at,m.send_error_at,m.send_error_code,m.blocked_reason,
     case when m.kind='album' then jsonb_array_length(m.album_items) end as album_image_count,
     m.album_receipt,
     m.created_at,b.created_at as batch_created_at
   from neo_private.campaign_wa_rich_messages m join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   where b.owner_id=actor and (p_data->>'editor_id' is null or b.editor_id=(p_data->>'editor_id')::uuid)
   order by b.created_at desc,m.sequence limit 60
  ) s),'[]'::jsonb);
 end if;
 if p_action='cancel' then
  update neo_private.campaign_wa_rich_batches b set cancelled_at=now()
   where b.id=(p_data->>'batch_id')::uuid and b.owner_id=actor and b.cancelled_at is null;
  if not found then raise exception 'rich_batch_not_found' using errcode='42501'; end if;
  update neo_private.campaign_wa_rich_messages m set state='cancelled'
    where m.batch_id=(p_data->>'batch_id')::uuid and m.state='waiting';
  return jsonb_build_object('ok',true);
 end if;
 if p_action<>'publish' or p_data->>'confirmed' is distinct from 'true' then
   raise exception 'rich_publish_requires_confirmation' using errcode='42501';
 end if;
 if not (select enabled from neo_private.campaign_wa_rich_control where singleton)
   or not neo_private.campaign_wa_test_ready(actor,t.connection_id,t.group_jid)
   or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
      where c.id=t.connection_id and d.owner_id=actor and (d.version in ('0.2.12','0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or neo_private.campaign_album_device_ok_v1(d.version)) and d.state='approved') then
  raise exception 'rich_dispatch_not_ready' using errcode='42501';
 end if;
 req:=(p_data->>'request_id')::uuid;
 current_revision:=(p_data->>'revision')::int;
 if req is null or current_revision is null then raise exception 'rich_request_invalid' using errcode='22023';end if;
 select * into strict v from neo_private.campaign_editor_versions ev
 where ev.editor_id=(p_data->>'editor_id')::uuid and ev.revision=current_revision and ev.owner_id=actor and ev.channel='whatsapp'
   and not exists(select 1 from neo_private.campaign_editor_versions newer
       where newer.editor_id=ev.editor_id and newer.revision>ev.revision)
 for share;
 if v.draft->'groups' is distinct from jsonb_build_array(t.connection_id::text||':'||t.group_jid)
 or jsonb_typeof(v.draft->'blocks')<>'array'
 or jsonb_array_length(v.draft->'blocks') not between 1 and 6
 then raise exception 'rich_blocks_or_destination_invalid' using errcode='42501';end if;
 local_time:=nullif(p_data->>'local_time','');
 due:=coalesce(neo_private.campaign_wall_time(local_time,'America/Sao_Paulo'),now());
 if due<now()-interval '1 minute' or due>now()+interval '90 days' then raise exception 'rich_schedule_invalid' using errcode='22023';end if;
 fingerprint:=md5(v.draft::text||coalesce(local_time,'')||current_revision::text);
 perform pg_advisory_xact_lock(hashtextextended('rich-batch:'||req::text,0));
 select * into batch from neo_private.campaign_wa_rich_batches where id=req;
 if found then
  if batch.owner_id<>actor or batch.editor_id<>v.editor_id or batch.revision<>current_revision or batch.fingerprint<>fingerprint then
   raise exception 'rich_idempotency_conflict' using errcode='23505';
  end if;
  return jsonb_build_object('batch_id',batch.id,'reused',true);
 end if;
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint)
 values(req,actor,v.editor_id,current_revision,due,fingerprint);
 for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) loop
  if bl ? 'album_id' then
   if bl->>'album_id'=any(seen_albums) then continue;end if;
   seen_albums:=array_append(seen_albums,bl->>'album_id');
   if not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices dev on dev.id=c.device_id
    where c.id=t.connection_id and dev.owner_id=actor and dev.state='approved' and dev.last_seen>now()-interval '90 seconds' and neo_private.campaign_album_device_ok_v1(dev.version)) then
    raise exception 'rich_album_unavailable' using errcode='42501';end if;
   select jsonb_agg(jsonb_build_object('id',x->>'id','media_path',x->>'media_path','text',coalesce(x->>'text','')) order by ord) into album
    from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id';
   if not neo_private.campaign_album_items_valid_v1(actor,album) then raise exception 'rich_album_invalid' using errcode='22023';end if;
   n:=n+1;
   insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,album_items)
    values(req,actor,n,t.connection_id,t.group_jid,due,'album','',album);
   continue;
  end if;
  n:=n+1;kind:=bl->>'type';body:=coalesce(bl->>'text','');image_bucket:=null;image_path:=null;original_mime:=null;original_name:=null;
  if kind='text' then
    if length(trim(body)) not between 1 and 2000 then raise exception 'rich_text_invalid' using errcode='22023';end if;
  elsif kind='link' then
    if length(coalesce(bl->>'url','')) not between 9 and 1800
       or bl->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
       or bl->>'url' ~* '/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
       or length(body)>160 then raise exception 'rich_public_link_invalid' using errcode='22023';end if;
    body:=concat_ws(E'\n',nullif(body,''),bl->>'url');
  elsif kind='image' then
    if length(body)>1000 or coalesce(bl->>'media_path','') !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
       or split_part(bl->>'media_path','/',1)<>actor::text
       then raise exception 'rich_image_invalid' using errcode='22023';end if;
    image_bucket:='neo-campaign-images';image_path:=bl->>'media_path';
  elsif kind='file' then
    if not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)
      or length(body)>1000 or not neo_private.campaign_original_valid(actor,bl)
      or (exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=bl->>'media_path'
          and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then (o.metadata->>'size')::bigint>(case when bl->>'media_path' like '%.pdf' then 5242880 else 26214400 end) else true end)
        and not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
          where c.id=t.connection_id and d.owner_id=actor and d.state='approved' and d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.last_seen>now()-interval '90 seconds'))
      or (exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=bl->>'media_path'
           and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then ((o.metadata->>'size')::int>5242880 or bl->>'media_path' like '%.mov') else true end)
       and not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
         where c.id=t.connection_id and d.owner_id=actor and d.state='approved' and d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and (bl->>'media_path' not like '%.mov' or d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33')) and d.last_seen>now()-interval '90 seconds'))

    then raise exception 'rich_original_unavailable' using errcode='22023';end if;
    image_bucket:='neo-campaign-originals';image_path:=bl->>'media_path';original_name:=bl->>'name';
    original_mime:=case when image_path like '%.pdf' then 'application/pdf' when image_path like '%.mov' then 'video/quicktime' else 'video/mp4' end;
  elsif kind='product' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' then raise exception 'rich_product_invalid' using errcode='22023';end if;
    select p.name,p.price_cents,p.photo_path into product_row
      from neo_private.shop_products p left join neo_private.shop_product_visibility vis on vis.product_id=p.id
     where p.id=(bl->>'ref')::uuid and p.active and p.deleted_at is null and p.stock>0
       and coalesce(vis.mode,'public')='public';
    if not found then raise exception 'rich_product_unavailable' using errcode='42501';end if;
    if length(btrim(body))>1000 then raise exception 'rich_product_caption_too_long' using errcode='22023';end if;
    -- Nome, preco e URL sempre sao derivados da Loja; texto adicional e editavel.
    -- O preco permanece em negrito no WhatsApp.
    body:=left(product_row.name,150)||E'\n*R$ '||
      (product_row.price_cents/100)::text||','||lpad((product_row.price_cents%100)::text,2,'0')||'*'||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://teste.app.neopep.com.br/?produto='||(bl->>'ref')||'#loja';
    if product_row.photo_path is not null and exists(select 1 from storage.objects o
      where o.bucket_id='neo-shop-products' and o.name=product_row.photo_path
      and coalesce((o.metadata->>'size')::bigint,0) between 4 and 1048576
      and o.metadata->>'mimetype'='image/jpeg') then
      image_bucket:='neo-shop-products';image_path:=product_row.photo_path;
    end if;
  elsif kind='document' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' or length(btrim(body))>1000
       then raise exception 'rich_library_reference_invalid' using errcode='22023';end if;
    select m.title into source_title from neo_private.community_materials m
      where m.id=(bl->>'ref')::uuid;
    if not found then raise exception 'rich_library_material_unavailable' using errcode='42501';end if;
    -- Link interno: o material continua sujeito ao login e permissões da Biblioteca.
    body:=left(source_title,150)||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://teste.app.neopep.com.br/?material='||(bl->>'ref')||'#comunidade';
  elsif kind='community' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' or length(btrim(body))>1000
       then raise exception 'rich_community_reference_invalid' using errcode='22023';end if;
    perform 1 from neo_private.community_posts cp
      where cp.id=(bl->>'ref')::uuid and cp.status='published';
    if not found then raise exception 'rich_community_post_unavailable' using errcode='42501';end if;
    -- O aplicativo nao oferece rota direta para uma publicacao: envia referencia
    -- a Comunidade, sem URL inventada para o post nem exposicao de midia privada.
    body:='Publicação da Comunidade'||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://teste.app.neopep.com.br/#comunidade';
  else
    raise exception 'rich_block_unsupported' using errcode='22023';
  end if;
  if image_path is not null and kind<>'file' then
   select (o.metadata->>'size')::bigint into media_size from storage.objects o
     where o.bucket_id=image_bucket and o.name=image_path and o.metadata->>'mimetype'='image/jpeg';
   if media_size is null or media_size not between 4 and 1048576 then
     raise exception 'rich_media_unavailable' using errcode='22023';
   end if;
  end if;

  -- The document branch above still resolves authorization and the canonical
  -- material URL. Deliver only the owner's JPEG through the image protocol.
  if kind='document' and bl->>'media_path' is not null then
   if not exists(select 1 from jsonb_array_elements(coalesce(
      public.neo_library('get',jsonb_build_object('id',bl->>'ref'))->'material'->'attachments','[]'::jsonb)) a
      where a->>'mime'='application/pdf' or a->>'mime' like 'video/%')
   then raise exception 'rich_reference_source_forbidden' using errcode='42501'; end if;
   image_path:=bl->>'media_path';
   if image_path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
      or split_part(image_path,'/',1)<>actor::text
      or not exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-images'
       and o.name=image_path and o.metadata->>'mimetype'='image/jpeg'
       and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,9}$'
        then (o.metadata->>'size')::integer between 1 and 1048576 else false end)
   then raise exception 'rich_reference_jpeg_invalid' using errcode='22023'; end if;
   image_bucket:='neo-campaign-images';
   kind:='image';
  end if;
  if length(body)>2000 then raise exception 'rich_caption_exceeds_limit' using errcode='22023';end if;
  insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name)
  values(req,actor,n,t.connection_id,t.group_jid,due,kind,body,image_bucket,image_path,original_mime,original_name);
 end loop;
 return jsonb_build_object('batch_id',req,'message_count',n,'scheduled_for',due);
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_album_device_ok_v1(text)'::regprocedure) is distinct from 'af47a47cb1067319e07941c033c046c1' then raise exception 'baseline changed: campaign_album_device_ok_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_album_device_ok_v1(p_version text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 select coalesce((select g.enabled and g.approved_version=p_version and exists(
   select 1 from neo_private.connect_releases r join neo_private.connect_release_evidence e using(version)
   where r.version=p_version and r.profile='staging' and r.channel='stable'
     and r.distribution_state='approved' and r.approved_at is not null and r.release_signature is not null
     and e.commit_sha='3d2a779e0473801d60222d87082a8936ab5c15e9' and e.run_id='46546388431'
     and e.sha256=r.sha256 and e.bytes=r.bytes and e.artifact=r.artifact)
  from neo_private.campaign_album_gate_v1 g where singleton),false)
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)'::regprocedure) is distinct from '66fe8da1f439e34407c61be3b5c36989' then raise exception 'baseline changed: connect_wa_reconnect_device';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.connect_wa_reconnect_device(p_action text, p_device uuid, p_secret text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
    select 1 from neo_private.connect_devices where id=p_device and version in ('0.2.30','0.2.31','0.2.32','0.2.33')))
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
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure) is distinct from '531b448ebd82b7ff8278d32d23464395' then raise exception 'baseline changed: connect_wa_reconnect_admin';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.connect_wa_reconnect_admin(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
 perform 1 from neo_private.connect_devices where id=target and owner_id=actor and state='approved' and (command_kind='reconnect' or version in ('0.2.30','0.2.31','0.2.32','0.2.33')) for share;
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
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_wa_prepare_01429()'::regprocedure) is distinct from '2963d69e90eb20d215be015b517dcccd' then raise exception 'baseline changed: campaign_wa_prepare_01429';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_wa_prepare_01429()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
 target record;
 ts timestamptz:=statement_timestamp();
 inserted integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('campaign-wa-prepare-01429',0)) then return 0; end if;
 for target in
  select distinct c.owner_id,c.device_id,c.id as connection_id
  from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id and b.owner_id=m.owner_id
  join neo_private.campaign_wa_test_config cfg on cfg.singleton and cfg.enabled
    and cfg.owner_id=m.owner_id and cfg.connection_id=m.connection_id and cfg.group_jid=m.group_jid
  join neo_private.connect_wa_selected_groups g on g.connection_id=m.connection_id and g.group_jid=m.group_jid
  join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=m.owner_id
  join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
  where b.cancelled_at is null and m.state='waiting' and m.attempts=0
    and m.due_at<=ts+interval '5 minutes'
    and (b.wait_minutes is not null or m.due_at>=ts-interval '15 minutes')
    and not neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at)
    and c.status in ('connected','disconnected') and d.state='approved' and d.version in ('0.2.30','0.2.31','0.2.32','0.2.33')
    and d.last_seen between ts-interval '60 seconds' and ts
    and (select enabled from neo_private.campaign_wa_rich_control where singleton)
    and not coalesce((select paused from neo_private.connect_config),true)
    and neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') and neo_private.campaign_wa_review_allows(b.id)
    and (m.kind<>'album' or neo_private.campaign_album_device_ok_v1(d.version))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages x
      where x.connection_id=c.id and x.state in ('leased','started'))
  order by c.device_id
 loop
  perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target.device_id,0));
  if (select count(*) from neo_private.connect_wa_connections c where c.device_id=target.device_id
      and c.owner_id=target.owner_id and c.status<>'revoked')<>1 then continue; end if;
  if exists(select 1 from neo_private.campaign_dispatch_presence p where p.device_id=target.device_id
    and p.connection_id=target.connection_id and p.session_ready and p.bridge_version='wa-text-v1' and p.seen_at between ts-interval '90 seconds' and ts)
   or exists(select 1 from neo_private.connect_wa_reconnect_requests r where r.device_id=target.device_id
    and (
     (r.state in ('queued','claimed') and r.expires_at>ts)
     or r.created_at>ts-interval '5 minutes'
     or (r.connection_id=target.connection_id and r.result='no_saved_session'
      and r.finished_at>ts-interval '15 minutes'
      and not exists(select 1 from neo_private.campaign_dispatch_presence p
       where p.connection_id=target.connection_id and p.device_id=target.device_id
        and p.session_ready and p.seen_at>=r.finished_at and p.seen_at<=ts))
    ))
   then continue; end if;
  insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,command)
   values(gen_random_uuid(),target.owner_id,target.device_id,target.connection_id,'reconnect');
  inserted:=inserted+1;
 end loop;
 return inserted;
end;
$function$
;
