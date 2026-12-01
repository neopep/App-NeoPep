-- 01438 native product gallery albums, immutable approval evidence and safe whole-album recovery.
create function neo_private.campaign_album_pack_01438(p_plan jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $fn$
declare i integer:=0;j integer;n integer;k text; item jsonb; group_items jsonb; output jsonb:='[]'; seen text[]:='{}'; take integer; pos integer;
begin
 if jsonb_typeof(p_plan) is distinct from 'array' then raise exception 'album_plan_invalid' using errcode='22023';end if;
 n:=jsonb_array_length(p_plan);
 while i<n loop
  item:=p_plan->i;k:=item->>'album_key';
  if k is null then output:=output||jsonb_build_array(item);i:=i+1;continue;end if;
  if k !~ '^(album|product):[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or k=any(seen) then raise exception 'album_plan_invalid' using errcode='22023';end if;
  seen:=array_append(seen,k);j:=i;
  while j<n and p_plan->j->>'album_key'=k loop
   if p_plan->j->>'kind' is distinct from 'image' or length(coalesce(p_plan->j->>'body',''))>1000 or p_plan->j->>'media_path' is null then raise exception 'album_plan_invalid' using errcode='22023';end if;
   j:=j+1;
  end loop;
  if j-i<2 or j-i>(case when k like 'album:%' then 4 else 12 end) then raise exception 'album_plan_invalid' using errcode='22023';end if;
  while i<j loop
   take:=least(j-i,4);if j-i-take=1 then take:=take-1;end if;
   group_items:='[]';
   for pos in i..i+take-1 loop
    item:=p_plan->pos;
    group_items:=group_items||jsonb_build_array(jsonb_build_object('id',md5(k||':'||pos::text)::uuid::text,'media_bucket',item->>'media_bucket','media_path',item->>'media_path','text',coalesce(item->>'body',''),'approval',item-'album_key'));
   end loop;
   output:=output||jsonb_build_array(jsonb_build_object('kind','album','body','','album_items',group_items));i:=i+take;
  end loop;
 end loop;
 return output;
end $fn$;
revoke all on function neo_private.campaign_album_pack_01438(jsonb) from public,anon,authenticated,service_role;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_album_items_valid_v1(uuid,jsonb)'::regprocedure) is distinct from 'f5703148ed6dc2c317e20dc5e9181868' then raise exception 'baseline changed: album items';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_album_items_valid_v1(p_owner uuid,p_items jsonb)
returns boolean language plpgsql stable set search_path=pg_catalog as $fn$
declare item jsonb;n bigint;ids text[]:='{}';a jsonb;b text;path text;actual jsonb;product jsonb;source jsonb;
begin
 if p_owner is null or jsonb_typeof(p_items) is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_items) not between 2 and 4 then return false;end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'id') is distinct from 'string'
   or coalesce(item->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or item->>'id'=any(ids)
   or jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text')>1000 then return false;end if;
  ids:=array_append(ids,item->>'id');path:=item->>'media_path';
  if item ? 'approval' then
   if item-array['id','media_bucket','media_path','text','approval']<>'{}'::jsonb then return false;end if;
   a:=item->'approval';b:=item->>'media_bucket';
   if jsonb_typeof(a) is distinct from 'object' or a->>'kind' is distinct from 'image' or a->>'media_bucket' is distinct from b
     or a->>'media_path' is distinct from path or a->>'body' is distinct from item->>'text'
     or coalesce(b,'') not in ('neo-campaign-images','neo-shop-products') then return false;end if;
   actual:=neo_private.campaign_product_wa_media_identity_v1(b,path,'image/jpeg',1048576);
   if actual is null or actual is distinct from a->'media_identity' then return false;end if;
   if b='neo-shop-products' then
    if auth.uid() is distinct from p_owner or coalesce(a->>'product_id','') !~ '^[a-f0-9-]{36}$' then return false;end if;
    product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',a->>'product_id'));
    if not coalesce((product->'gallery') ? path,false) or product->>'visibility' is distinct from 'public' or product->'active' is distinct from 'true'::jsonb then return false;end if;
   else
    if split_part(path,'/',1) is distinct from p_owner::text or coalesce(path,'') !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
     or not exists(select 1 from storage.objects o where o.bucket_id=b and o.name=path and o.owner_id=p_owner::text) then return false;end if;
    if a->'source_identity' is not null and a->'source_identity'<>'null'::jsonb then
     source:=neo_private.campaign_product_wa_media_identity_v1('neo-campaign-draft-art',path,'image/jpeg',1048576);
     if source is distinct from a->'source_identity' or source->>'etag' is distinct from actual->>'etag' or source->>'size' is distinct from actual->>'size' then return false;end if;
    end if;
   end if;
  else
   if item-array['id','media_path','text']<>'{}'::jsonb or path is distinct from p_owner::text||'/'||(item->>'id')||'.jpg' then return false;end if;
   select case when o.metadata->>'size' ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::bigint end into n from storage.objects o
    where o.bucket_id='neo-campaign-images' and o.name=path and o.owner_id=p_owner::text and o.metadata->>'mimetype'='image/jpeg' and o.archived_at is null and not coalesce(o.is_delete_marker,false);
   if n is null or n not between 5 and 1048576 then return false;end if;
  end if;
 end loop;
 return true;
exception when others then return false;
end $fn$;
revoke all on function neo_private.campaign_album_items_valid_v1(uuid,jsonb) from public,anon,authenticated,service_role;
create trigger campaign_validate_album_draft_01438 before insert or update on neo_private.campaign_product_revisions for each row execute function neo_private.campaign_validate_album_draft();
alter table neo_private.campaign_wa_rich_messages add constraint campaign_album_items_kind_01437 check(case when kind='album' then album_items is not null and jsonb_typeof(album_items)='array' and jsonb_array_length(album_items) between 2 and 4 and media_bucket is null and media_path is null else album_items is null and album_receipt is null end);
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure) is distinct from '7f71f61155b1b3b5b65290f6f6f3f9c8' then raise exception 'baseline changed: campaign_product_wa_plan_v1';end if;end $guard$;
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
  if bl ? 'album_id' and bl->>'type' is distinct from 'image' then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','native_album_unavailable');end if;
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
   if bl ? 'album_id' then plan:=jsonb_set(plan,array[(jsonb_array_length(plan)-1)::text,'album_key'],to_jsonb('album:'||(bl->>'album_id')),true);end if;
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
   if bl->'album_native'='true'::jsonb and jsonb_array_length(bl->'product_media')>=2 then plan:=jsonb_set(plan,array[(jsonb_array_length(plan)-1)::text,'album_key'],to_jsonb('product:'||(bl->>'id')),true);end if;
   first_photo:=false;
  end loop;
  if first_photo then plan:=plan||jsonb_build_array(jsonb_build_object('kind','text','product_id',product->>'id','price_cents',price,
    'original_price_cents',original,'offer_valid_until',expiry,'body',caption));end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(plan) x where x ? 'album_key') then
  if not p_recheck and not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id where c.id=cfg.connection_id and c.owner_id=actor and d.owner_id=actor and d.state='approved' and d.last_seen>now()-interval '90 seconds' and neo_private.campaign_album_device_ok_v1(d.version)) then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','native_album_unavailable');end if;
  begin plan:=neo_private.campaign_album_pack_01438(plan);exception when sqlstate '22023' then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','native_album_unavailable');end;
  if exists(select 1 from jsonb_array_elements(plan) x where x->>'kind'='album' and not neo_private.campaign_album_items_valid_v1(actor,x->'album_items')) then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
 end if;
 if jsonb_array_length(plan)>6 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','transport_limit','message_count_per_group',jsonb_array_length(plan));end if;
 snapshot:=jsonb_build_object('owner',actor,'editor_id',p_editor,'revision',p_revision,'groups',saved.draft->'groups',
  'local_time',local_time,'messages',plan);
 return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','explicit_publication_authorization_pending',
  'preview_valid',true,'destination_count',group_count,'message_count_per_group',jsonb_array_length(plan),
  'preview',snapshot-'owner','confirmation_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)'::regprocedure) is distinct from 'd3e6d80f8e8a7592657ad21aa2523bd3' then raise exception 'baseline changed: neo_campaign_product_wa_publish_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_product_wa_publish_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_request uuid, p_fingerprint text, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); pr jsonb; snap jsonb; due timestamptz; previous neo_private.campaign_product_wa_approvals; target text; msg jsonb; n integer:=0; cfg neo_private.campaign_wa_test_config%rowtype;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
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
 select * into strict cfg from neo_private.campaign_wa_test_config where singleton for share;
 if not neo_private.campaign_wa_test_ready(actor,cfg.connection_id,cfg.group_jid)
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
   insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name,album_items)
   values(p_request,actor,n,cfg.connection_id,split_part(target,':',2),due,msg->>'kind',msg->>'body',
    msg->>'media_bucket',msg->>'media_path',msg->>'original_mime',msg->>'original_name',msg->'album_items');
  end loop;
 end loop;
 return jsonb_build_object('batch_id',p_request,'message_count',n,'scheduled_for',due);
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_product_revision_v1(text,jsonb)'::regprocedure) is distinct from 'd5146c7a6ecab2938b8c8d8b11180c50' then raise exception 'baseline changed: neo_campaign_product_revision_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_product_revision_v1(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid := auth.uid();
 editor uuid;
 request_key uuid;
 previous neo_private.campaign_product_revisions;
 saved neo_private.campaign_product_revisions;
 payload jsonb;
 channel_name text;
 block jsonb;
 photo jsonb;
 allowed_gallery jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(row)) from (
   select editor_id,revision,channel,draft->>'title' as title,draft->>'planned_local' as planned_local,
    draft->>'timezone' as timezone,jsonb_array_length(draft->'groups') as destinations
   from (select distinct on(editor_id) * from neo_private.campaign_product_revisions
         where owner_id=actor order by editor_id,revision desc) latest
   order by created_at desc limit 100
  ) row),'[]'::jsonb);
 end if;
 editor := (p_data->>'editor_id')::uuid;
 if editor is null then raise exception 'campaign_editor_invalid_id' using errcode='22023'; end if;
 if p_action='load' then
  select * into saved from neo_private.campaign_product_revisions
  where editor_id=editor and owner_id=actor order by revision desc limit 1;
  if not found then return null; end if;
  return to_jsonb(saved)-'owner_id'-'request_id';
 end if;
 if p_action is distinct from 'save' then raise exception 'campaign_editor_invalid_action' using errcode='22023'; end if;

 request_key := (p_data->>'request_id')::uuid;
 payload := p_data->'draft';
 channel_name := p_data->>'channel';
 if request_key is null or channel_name is null or channel_name not in ('app','whatsapp')
  or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>262144
  or coalesce(length(btrim(payload->>'title')),0) not between 1 and 120
  or jsonb_typeof(payload->'blocks') is distinct from 'array'
  or jsonb_typeof(payload->'groups') is distinct from 'array' then
  raise exception 'campaign_editor_invalid_draft' using errcode='22023';
 end if;
 if jsonb_array_length(payload->'blocks')>32 or jsonb_array_length(payload->'groups')>30
  or (channel_name='app' and jsonb_array_length(payload->'groups')<>0)
  or exists(select 1 from jsonb_array_elements(payload->'groups') g where jsonb_typeof(g)<>'string' or length(g#>>'{}')>200)
 then raise exception 'campaign_editor_invalid_draft' using errcode='22023'; end if;

 perform pg_advisory_xact_lock(hashtextextended('campaign-product:'||editor,0));
 select * into previous from neo_private.campaign_product_revisions where editor_id=editor order by revision desc limit 1;
 if found and (previous.owner_id<>actor or previous.channel<>channel_name) then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 select * into saved from neo_private.campaign_product_revisions where request_id=request_key;
 if found then
  if row(saved.editor_id,saved.owner_id,saved.channel,saved.draft) is distinct from row(editor,actor,channel_name,payload) then
   raise exception 'campaign_editor_request_conflict' using errcode='23505';
  end if;
  return to_jsonb(saved)-'owner_id'-'request_id';
 end if;
 if coalesce(previous.revision,0) is distinct from (p_data->>'revision')::integer then
  raise exception 'campaign_editor_revision_changed' using errcode='40001';
 end if;

 for block in select * from jsonb_array_elements(payload->'blocks') loop
  if jsonb_typeof(block) is distinct from 'object' or coalesce(block->>'type','') not in ('product_draft','text','link','image','file','product','document','community')
   or coalesce(length(block->>'text'),0)>4000
   or block::text ~* '/storage/v1/object/(sign|authenticated)/|[?&](token|signature|apikey|x-amz-[^=]*)=' then
   raise exception 'campaign_editor_invalid_block' using errcode='22023';
  end if;
  if block ? 'album_native' and (channel_name<>'whatsapp' or block->>'type' is distinct from 'product_draft' or block->'album_native' is distinct from 'true'::jsonb or coalesce(block->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') then raise exception 'campaign_album_invalid' using errcode='22023';end if;
  if block->>'type'='product_draft' then
   if block->'product_version' is distinct from '1'::jsonb or jsonb_typeof(block->'product_media') is distinct from 'array' then
    raise exception 'campaign_editor_invalid_product' using errcode='22023';
   end if;
   allowed_gallery := public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',block->>'ref'))->'gallery';
   if allowed_gallery is null or jsonb_array_length(block->'product_media')>12 then
    raise exception 'campaign_editor_invalid_product' using errcode='22023';
   end if;
   for photo in select * from jsonb_array_elements(block->'product_media') loop
    perform neo_private.campaign_product_photo_caption_014(photo);
    if photo->>'source'='gallery' and allowed_gallery ? coalesce(photo->>'path','') then continue; end if;
    if photo->>'source'='custom' and coalesce(photo->>'id','') ~ '^[a-f0-9-]{36}$'
      and photo->>'path'=actor::text||'/'||(photo->>'id')||'.jpg'
      and exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-draft-art' and o.name=photo->>'path') then continue; end if;
    raise exception 'campaign_editor_invalid_media' using errcode='22023';
   end loop;
  end if;
 end loop;
 insert into neo_private.campaign_product_revisions(editor_id,revision,request_id,owner_id,channel,draft)
 values(editor,coalesce(previous.revision,0)+1,request_key,actor,channel_name,payload)
 returning * into saved;
 return to_jsonb(saved)-'owner_id'-'request_id';
end;
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_wa_retry_preview_v1(uuid,text)'::regprocedure) is distinct from 'f177c18a4025df6625114b417191bc49' then raise exception 'baseline changed: neo_campaign_wa_retry_preview_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_wa_retry_preview_v1(p_batch uuid, p_destination text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); b neo_private.campaign_wa_rich_batches; failed neo_private.campaign_wa_rich_messages; conn uuid; jid text; tail_count integer; sent_prefix integer; plan jsonb; media jsonb; expired_tail boolean:=false;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(auth.jwt()->>'iss','')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then raise exception 'retry_admin_required' using errcode='42501';end if;
 if p_batch is null or coalesce(p_destination,'') !~ '^[a-f0-9-]{36}:[0-9-]{1,64}@g[.]us$' then raise exception 'retry_invalid_destination' using errcode='22023';end if;
 conn:=split_part(p_destination,':',1)::uuid;jid:=split_part(p_destination,':',2);
 select * into b from neo_private.campaign_wa_rich_batches where id=p_batch and owner_id=actor;
 if not found or not exists(select 1 from neo_private.campaign_central_publications p join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id where p.editor_id=b.editor_id and g.owner_id=actor)
 then raise exception 'retry_batch_unavailable' using errcode='42501';end if;
 if b.cancelled_at is not null or not neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') then return jsonb_build_object('eligible',false,'reason','campaign_paused_or_cancelled');end if;
 if not neo_private.campaign_wa_test_allowed(actor,conn,jid) or not neo_private.campaign_wa_review_allows(b.id) then return jsonb_build_object('eligible',false,'reason','destination_or_review_unavailable');end if;
 select * into failed from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid and m.state='refused' and m.blocked_reason in ('previous_421','video_conversion') and m.attempts=1
 and m.receipt_id is null and m.server_ack_at is null and m.delivery_ack_at is null and m.send_error_at is null
 and exists(select 1 from neo_private.campaign_wa_rich_audit a where a.message_id=m.id and a.event='refused' and a.receipt_present is false and a.device_id=m.device_id)
 order by m.sequence limit 1;
 if not found then
  select * into failed from neo_private.campaign_wa_rich_messages m
   where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid
     and m.state='waiting' and m.attempts=0
     and neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at)
   order by m.sequence limit 1;
  if not found or not exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid
      and m.sequence<failed.sequence and m.state='accepted' and m.delivery_ack_at is not null)
  then return jsonb_build_object('eligible',false,'reason','no_proven_unsent_failure');end if;
  expired_tail:=true;
  if exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence
      and (m.owner_id is distinct from actor or m.state<>'waiting' or m.attempts<>0
      or m.receipt_id is not null or m.server_ack_at is not null or m.delivery_ack_at is not null
      or m.send_error_at is not null or m.sent_at is not null or m.lease_until is not null
      or m.fence is not null or m.device_id is not null
      or not neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at)
      or exists(select 1 from neo_private.campaign_wa_rich_audit au
        where au.message_id=m.id and (au.event in ('started','accepted','uncertain') or au.receipt_present is true))))
  then return jsonb_build_object('eligible',false,'reason','ambiguous_or_incomplete_group');end if;
 end if;
 if exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid
 and ((m.sequence<failed.sequence and (m.state<>'accepted' or m.send_error_at is not null or m.delivery_ack_at is null))
 or (not expired_tail and m.sequence>failed.sequence and (m.state<>'cancelled' or m.attempts<>0 or m.receipt_id is not null or m.server_ack_at is not null or m.delivery_ack_at is not null or m.send_error_at is not null))))
 then return jsonb_build_object('eligible',false,'reason','ambiguous_or_incomplete_group');end if;
 if exists(select 1 from neo_private.campaign_product_wa_approvals where batch_id=b.id) and not neo_private.campaign_product_wa_recheck_v1(b.id) then return jsonb_build_object('eligible',false,'reason','gallery_approval_changed');end if;
 if not exists(select 1 from neo_private.campaign_product_wa_approvals where batch_id=b.id) and exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence and m.kind not in ('text','link','image','file','album'))
 then return jsonb_build_object('eligible',false,'reason','legacy_reference_requires_new_review');end if;
 select count(*) into sent_prefix from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence<failed.sequence;
 select jsonb_agg(jsonb_build_object('id',m.id,'sequence',m.sequence,'kind',m.kind,'body',m.body,'media_bucket',m.media_bucket,'media_path',m.media_path,'original_mime',m.original_mime,'original_name',m.original_name,'media_identity',case when m.media_bucket is not null then neo_private.campaign_product_wa_media_identity_v1(m.media_bucket,m.media_path,coalesce(m.original_mime,'image/jpeg'),case when m.kind='file' then 52428800 else 1048576 end) end)||case when m.kind='album' then jsonb_build_object('album_items',m.album_items,'album_media_identity',(select jsonb_agg(neo_private.campaign_product_wa_media_identity_v1(coalesce(a->>'media_bucket','neo-campaign-images'),a->>'media_path','image/jpeg',1048576) order by ord) from jsonb_array_elements(m.album_items) with ordinality as x(a,ord))) else '{}'::jsonb end order by m.sequence),count(*)
 into plan,tail_count from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence;
 if exists(select 1 from jsonb_array_elements(plan) x where x->>'kind'='album' and (not neo_private.campaign_album_items_valid_v1(actor,x->'album_items') or exists(select 1 from jsonb_array_elements(x->'album_media_identity') a where a='null'::jsonb))) then return jsonb_build_object('eligible',false,'reason','media_or_limit_invalid');end if;
 if tail_count not between 1 and 6 or exists(select 1 from jsonb_array_elements(plan) m where m->>'media_bucket' is not null and m->'media_identity'='null'::jsonb)
 then return jsonb_build_object('eligible',false,'reason','media_or_limit_invalid');end if;
 return jsonb_build_object('eligible',true,'dispatch_allowed',false,'reason','explicit_retry_contract_pending','batch_id',p_batch,'destination',p_destination,'retry_count',tail_count,'preserved_delivered_count',sent_prefix,'messages',plan,'fingerprint',encode(sha256(convert_to(jsonb_build_object('owner',actor,'batch',p_batch,'destination',p_destination,'messages',plan)::text,'UTF8')),'hex'));
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_wa_group_retry_action(text,jsonb)'::regprocedure) is distinct from '218296ea9c5a66b18c5d83a05ab5d273' then raise exception 'baseline changed: campaign_wa_group_retry_action';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_wa_group_retry_action(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); src neo_private.campaign_wa_rich_batches; rr neo_private.campaign_wa_group_retries; pub neo_private.campaign_central_publications; par neo_private.campaign_central_groups; pr jsonb; msg jsonb; seq integer:=0; source_id uuid; req uuid; dest text; fp text; conn uuid; jid text;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true or coalesce(auth.jwt()->>'iss','')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1' then raise exception 'retry_admin_required' using errcode='42501';end if;
 if p_action not in ('retry_preview','retry_commit') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'retry_invalid_action' using errcode='22023';end if;
 source_id:=(p_data->>'batch_id')::uuid;dest:=p_data->>'destination';req:=(p_data->>'request_id')::uuid;fp:=p_data->>'fingerprint';
 if source_id is null or coalesce(dest,'') !~ '^[a-f0-9-]{36}:[0-9-]{1,64}@g[.]us$' then raise exception 'retry_invalid_destination' using errcode='22023';end if;
 conn:=split_part(dest,':',1)::uuid;jid:=split_part(dest,':',2);
 select * into src from neo_private.campaign_wa_rich_batches where id=source_id and owner_id=actor;
 if not found then raise exception 'retry_batch_unavailable' using errcode='42501';end if;
 select * into par from neo_private.campaign_central_groups where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor and archived_at is null and deleted_at is null for update;
 if not found then raise exception 'retry_parent_unavailable' using errcode='42501';end if;
 select * into pub from neo_private.campaign_central_publications where campaign_id=par.campaign_id and editor_id=src.editor_id and id=(p_data->>'publication_id')::uuid and deleted_at is null for update;
 if not found then raise exception 'retry_publication_unavailable' using errcode='42501';end if;
 if exists(select 1 from neo_private.campaign_wa_group_retries where batch_id=source_id) then return jsonb_build_object('eligible',false,'reason','retry_already_attempted');end if;
 if p_action='retry_commit' then
  if p_data->'confirmed' is distinct from 'true'::jsonb or req is null or coalesce(fp,'') !~ '^[a-f0-9]{64}$' then raise exception 'retry_confirmation_required' using errcode='42501';end if;
  if not pg_try_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0)) then raise exception 'campaign_pause_busy' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  select * into src from neo_private.campaign_wa_rich_batches where id=source_id and owner_id=actor for update;
  perform 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=source_id and m.connection_id=conn and m.group_jid=jid order by m.sequence for update;
 end if;
 select * into rr from neo_private.campaign_wa_group_retries where source_batch=source_id and destination=dest;
 if found then
  if p_action='retry_commit' and rr.owner_id=actor and rr.fingerprint=fp then return jsonb_build_object('batch_id',rr.batch_id,'reused',true);end if;
  return jsonb_build_object('eligible',false,'reason','retry_already_attempted');
 end if;
 pr:=public.neo_campaign_wa_retry_preview_v1(source_id,dest);
 if p_action='retry_preview' then return pr||jsonb_build_object('dispatch_allowed',coalesce(pr->'eligible'='true'::jsonb,false),'reason',case when pr->'eligible'='true'::jsonb then 'confirmation_required' else pr->>'reason' end);end if;
 if pr->'eligible' is distinct from 'true'::jsonb or pr->>'fingerprint' is distinct from fp then raise exception 'retry_preview_changed' using errcode='40001';end if;
 if not coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false) or not neo_private.campaign_wa_test_ready(actor,conn,jid) then raise exception 'retry_connect_not_ready' using errcode='42501';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where id=req) then raise exception 'retry_request_conflict' using errcode='23505';end if;
 insert into neo_private.campaign_wa_group_retries(batch_id,source_batch,owner_id,destination,fingerprint) values(req,source_id,actor,dest,fp);
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint) values(req,actor,src.editor_id,src.revision,now(),fp);
 for msg in select value from jsonb_array_elements(pr->'messages') loop
  seq:=seq+1;
  insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name,album_items)
  values(req,actor,seq,conn,jid,now(),msg->>'kind',msg->>'body',msg->>'media_bucket',msg->>'media_path',msg->>'original_mime',msg->>'original_name',msg->'album_items');
 end loop;
 insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(par.campaign_id,pub.id,actor,'retry_group',src.revision);
 return jsonb_build_object('batch_id',req,'message_count',seq);
end $function$
;
