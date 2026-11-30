-- Isolate the inactive gallery only; never lock the legacy dispatch queue.
lock table neo_private.campaign_product_wa_control, neo_private.campaign_product_wa_approvals in share row exclusive mode;
do $guard$ begin
if exists(select 1 from neo_private.campaign_product_wa_control where enabled)
or exists(select 1 from neo_private.campaign_product_wa_approvals)
or md5(pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure))<>'6f1d6241d58f9b51a02038176998dc3e'
or md5(pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure))<>'ee585170627e685c29a0d2293affffad'
or has_function_privilege('authenticated','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
or has_function_privilege('anon','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
or md5(pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure))<>'db19a9520e7360133c34de050c9d0052'
or md5(pg_get_functiondef('public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)'::regprocedure))<>'78ef0c9c4774262c32119dff782f0e21'
or md5(pg_get_functiondef('neo_private.campaign_original_valid(uuid,jsonb)'::regprocedure))<>'dbb40fec13e1ec3ea5f1fd79a711fec7'
then raise exception 'gallery_mixed_contract_changed';end if;
end $guard$;
create function neo_private.campaign_product_wa_media_identity_v1(p_bucket text,p_path text,p_mime text,p_max bigint)
returns jsonb language sql stable set search_path to 'pg_catalog'
as $identity$
 select jsonb_build_object('object_id',o.id,'version',o.version,'updated_at',o.updated_at,'etag',o.metadata->>'eTag','size',o.metadata->>'size')
 from storage.objects o where o.bucket_id=p_bucket and o.name=p_path and o.metadata->>'mimetype'=p_mime
 and o.archived_at is null and not coalesce(o.is_delete_marker,false) and nullif(o.version,'') is not null
 and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then (o.metadata->>'size')::bigint between 4 and p_max else false end
$identity$;
revoke all on function neo_private.campaign_product_wa_media_identity_v1(text,text,text,bigint) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION neo_private.campaign_product_wa_plan_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_recheck boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions%rowtype;
 cfg neo_private.campaign_wa_official_config%rowtype;
 bl jsonb; photo jsonb; product jsonb; offer jsonb; target text;
 local_time text; due timestamptz;
 price integer; original integer; expiry timestamptz; caption text; media_identity jsonb; source_identity jsonb; media_bucket text; media_path text; media_mime text;
 plan jsonb:='[]'::jsonb; snapshot jsonb; group_count integer; first_photo boolean;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'wa_gallery_admin_required' using errcode='42501';end if;
 if p_editor is null or p_revision is null or p_scheduled is null then raise exception 'wa_gallery_invalid_request' using errcode='22023';end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor and channel='whatsapp' and (not p_recheck or revision=p_revision) order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then raise exception 'wa_gallery_revision_changed' using errcode='40001';end if;
 select * into strict cfg from neo_private.campaign_wa_official_config where singleton;
 group_count:=jsonb_array_length(saved.draft->'groups');
 if group_count not between 1 and 30
 or (select count(distinct value) from jsonb_array_elements_text(saved.draft->'groups'))<>group_count
 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_destinations');end if;
 for target in select value from jsonb_array_elements_text(saved.draft->'groups') loop
  if split_part(target,':',1) is distinct from cfg.connection_id::text
  or not exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=cfg.connection_id and cfg.connection_id::text||':'||g.group_jid=target)
  or neo_private.campaign_wa_official_allowed(actor,cfg.connection_id,split_part(target,':',2)) is distinct from true
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','destination_not_authorized');end if;
 end loop;
 if p_scheduled then
  local_time:=nullif(saved.draft->>'planned_local','');
  due:=neo_private.campaign_wall_time(local_time,'America/Sao_Paulo');
  if due is null or (not p_recheck and due<=statement_timestamp()) or due>statement_timestamp()+interval '90 days'
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_schedule');end if;
 end if;
 if not exists(select 1 from jsonb_array_elements(saved.draft->'blocks') b where b->>'type'='product_draft') then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','empty_gallery');end if;
 for bl in select value from jsonb_array_elements(saved.draft->'blocks') loop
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
     or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id where c.id=cfg.connection_id and c.owner_id=actor and d.owner_id=actor and d.state='approved' and d.version in ('0.2.28','0.2.29','0.2.30'))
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
  caption:=caption||E'\n\nhttps://app.neopep.com.br/?produto='||(product->>'id')||'#loja';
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
   if photo ? 'offer_snapshot' and photo->'offer_snapshot' is distinct from jsonb_build_object('price_cents',price,'original_price_cents',original,'valid_until',expiry)
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_art_changed');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind','image','product_id',product->>'id','price_cents',price,'original_price_cents',original,
    'offer_valid_until',expiry,'media_bucket',media_bucket,'media_path',media_path,'media_identity',media_identity,'source_identity',source_identity,'body',case when first_photo then caption else '' end));
   first_photo:=false;
  end loop;
  if first_photo then plan:=plan||jsonb_build_array(jsonb_build_object('kind','text','product_id',product->>'id','price_cents',price,
    'original_price_cents',original,'offer_valid_until',expiry,'body',caption));end if;
 end loop;
 if jsonb_array_length(plan)>12 or jsonb_array_length(plan)*group_count>180 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','transport_limit','message_count_per_group',jsonb_array_length(plan));end if;
 snapshot:=jsonb_build_object('owner',actor,'editor_id',p_editor,'revision',p_revision,'groups',saved.draft->'groups',
  'local_time',local_time,'messages',plan);
 return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','explicit_publication_authorization_pending',
  'preview_valid',true,'destination_count',group_count,'message_count_per_group',jsonb_array_length(plan),
  'preview',snapshot-'owner','confirmation_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
end
$function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_product_wa_publish_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_request uuid, p_fingerprint text, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); pr jsonb; snap jsonb; due timestamptz; previous neo_private.campaign_product_wa_approvals; target text; msg jsonb; n integer:=0; cfg neo_private.campaign_wa_official_config%rowtype;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or p_confirmed is distinct from true or p_request is null or p_editor is null or p_revision is null or p_scheduled is null
 or coalesce(p_fingerprint,'') !~ '^[0-9a-f]{64}$'
 then raise exception 'wa_gallery_confirmation_required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('campaign-product:'||p_editor,0));
 perform pg_advisory_xact_lock(hashtextextended('rich-batch:'||p_request::text,0));
 select * into previous from neo_private.campaign_product_wa_approvals where batch_id=p_request;
 if found then
  if row(previous.owner_id,previous.editor_id,previous.revision,previous.scheduled,previous.fingerprint) is distinct from row(actor,p_editor,p_revision,p_scheduled,p_fingerprint)
  then raise exception 'wa_gallery_request_conflict' using errcode='23505';end if;
  return jsonb_build_object('batch_id',previous.batch_id,'reused',true);
 end if;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where id=p_request) then raise exception 'wa_gallery_request_conflict' using errcode='23505';end if;
 if not coalesce((select enabled from neo_private.campaign_product_wa_control where singleton),false)
 or not coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
 then raise exception 'wa_gallery_disabled' using errcode='42501';end if;
 select * into strict cfg from neo_private.campaign_wa_official_config where singleton for share;
 if not neo_private.campaign_wa_official_ready(actor,cfg.connection_id,cfg.group_jid)
 or not neo_private.campaign_parent_enabled(p_editor,'whatsapp')
 then raise exception 'wa_gallery_dispatch_not_ready' using errcode='42501';end if;
 pr:=neo_private.campaign_product_wa_plan_v1(p_editor,p_revision,p_scheduled,false);
 if pr->'preview_valid' is distinct from 'true'::jsonb or pr->>'confirmation_fingerprint' is distinct from p_fingerprint
 then raise exception 'wa_gallery_confirmation_changed' using errcode='40001';end if;
 snap:=pr->'preview';
 select * into previous from neo_private.campaign_product_wa_approvals where owner_id=actor and editor_id=p_editor and revision=p_revision and fingerprint=p_fingerprint;
 if found then return jsonb_build_object('batch_id',previous.batch_id,'reused',true);end if;
 if exists(select 1 from neo_private.campaign_product_wa_approvals a join neo_private.campaign_wa_rich_batches b on b.id=a.batch_id
 where a.owner_id=actor and a.editor_id=p_editor and b.cancelled_at is null and exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state in ('waiting','leased','started')))
 then raise exception 'wa_gallery_existing_active_batch' using errcode='55000';end if;
 due:=coalesce(neo_private.campaign_wall_time(snap->>'local_time','America/Sao_Paulo'),now());
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint) values(p_request,actor,p_editor,p_revision,due,p_fingerprint);
 insert into neo_private.campaign_product_wa_approvals(batch_id,owner_id,editor_id,revision,scheduled,fingerprint) values(p_request,actor,p_editor,p_revision,p_scheduled,p_fingerprint);
 for target in select value from jsonb_array_elements_text(snap->'groups') order by value loop
  for msg in select value from jsonb_array_elements(snap->'messages') loop
   n:=n+1;
   insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name)
   values(p_request,actor,n,cfg.connection_id,split_part(target,':',2),due,msg->>'kind',msg->>'body',
    msg->>'media_bucket',msg->>'media_path',msg->>'original_mime',msg->>'original_name');
  end loop;
 end loop;
 return jsonb_build_object('batch_id',p_request,'message_count',n,'scheduled_for',due);
end $function$
;
