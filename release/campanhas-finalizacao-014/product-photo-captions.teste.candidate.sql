begin;
do $guard$ begin
 if md5(pg_get_functiondef('public.neo_campaign_product_revision_v1(text,jsonb)'::regprocedure))<>'10ca7e4e008942524ce5758c94522edb' then raise exception 'Definição inesperada: neo_campaign_product_revision_v1';end if;
 if md5(pg_get_functiondef('neo_private.campaign_product_app_blocks(uuid,jsonb)'::regprocedure))<>'60bccd2099f8d485d1f20352615fd3d7' then raise exception 'Definição inesperada: campaign_product_app_blocks';end if;
 if md5(pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure))<>'c7c372b8691e4d9ff8ff3a91b01b0d5c' then raise exception 'Definição inesperada: campaign_product_wa_plan_v1';end if;
end $guard$;
create function neo_private.campaign_product_photo_caption_014(photo jsonb)
returns text language plpgsql immutable set search_path=pg_catalog as $$
declare value text:=btrim(coalesce(photo->>'caption',''));
begin
 if (photo ? 'caption' and jsonb_typeof(photo->'caption') is distinct from 'string') or length(value)>1000
    or value~*'(https?://|www[.]|/storage/v1/|[?&](token|signature|apikey)=)'
 then raise exception 'product_photo_caption_invalid' using errcode='22023';end if;
 return value;
end $$;
revoke all on function neo_private.campaign_product_photo_caption_014(jsonb) from public,anon,authenticated;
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
CREATE OR REPLACE FUNCTION neo_private.campaign_product_app_blocks(p_owner uuid, p_blocks jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
declare b jsonb; p neo_private.shop_products; result jsonb:='[]'; media jsonb; caption text;
begin
 if jsonb_typeof(p_blocks) is distinct from 'array' or jsonb_array_length(p_blocks) not between 1 and 12 then
  raise exception 'popup_blocks_invalid' using errcode='22023';
 end if;
 for b in select value from jsonb_array_elements(p_blocks) loop
  if b->>'type' is distinct from 'product_draft' then
   result:=result||neo_private.campaign_popup_blocks(p_owner,jsonb_build_array(b));
   continue;
  end if;
  caption:=coalesce(b->>'text','');
  if b->'product_version' is distinct from '1'::jsonb or jsonb_typeof(b->'product_media') is distinct from 'array'
     or jsonb_array_length(b->'product_media')>12 or length(caption)>1000
     or caption~*'(https?://|www[.]|/storage/v1/|[?&](token|signature|apikey)=)' then
   raise exception 'popup_product_invalid' using errcode='22023';
  end if;
  select s.* into p from neo_private.shop_products s left join neo_private.shop_product_visibility v on v.product_id=s.id
   where s.id=(b->>'ref')::uuid and s.active and s.deleted_at is null and s.stock>0 and s.price_cents>0
    and coalesce(v.mode,'public')='public';
  if not found then raise exception 'popup_product_unavailable' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(b->'product_media') x where
    x->>'source' is distinct from 'gallery' or x->>'path' is null
    or not coalesce(x->>'path'=any(array_prepend(p.photo_path,p.photo_paths)),false)) then
   raise exception 'popup_product_media_unavailable' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('source','gallery','path',x.value->>'path') || jsonb_build_object('caption',neo_private.campaign_product_photo_caption_014(x.value)) order by x.pos),'[]') into media
   from jsonb_array_elements(b->'product_media') with ordinality x(value,pos);
  result:=result||jsonb_build_array(jsonb_build_object('type','product_draft','ref',p.id,'product_version',1,'text',caption,'product_media',media));
 end loop;
 return result;
end
$function$
;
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
commit;
