-- Restore definitions only; never re-enable or remove existing campaign history.
CREATE OR REPLACE FUNCTION neo_private.campaign_app_central(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid(); parent neo_private.campaign_app_groups;
 pub neo_private.campaign_app_publications; latest neo_private.campaign_editor_versions;
 campaign_key uuid:=(p_data->>'campaign_id')::uuid;
 publication_key uuid:=(p_data->>'publication_id')::uuid;
 request_key uuid:=(p_data->>'request_id')::uuid;
 title_text text; result jsonb; draft_data jsonb;
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false)
 or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'campaign_app_admin_required' using errcode='42501';end if;
 if p_action in ('repeat_list','repeat_cancel','repeat_replace') then
  return neo_private.campaign_app_repeat_manage(p_action,p_data);
 end if;
 if p_action in ('repeat_capabilities','repeat_drafts') then
  return neo_private.campaign_app_draft_repeat(p_action,p_data);
 end if;
 if p_action='pause_capabilities' then return jsonb_build_object('enabled',true,'structured_only',true);end if;
 if p_action='set_enabled' then return neo_private.campaign_group_set_enabled('app',p_data);end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.campaign_id) from (
   select g.campaign_id,g.created_at,g.archived_at,g.paused_at,c.title,
   (select count(*) from neo_private.campaign_app_publications p where p.campaign_id=g.campaign_id and p.deleted_at is null) publications,
   (select count(*) from neo_private.campaign_app_publications p where p.campaign_id=g.campaign_id and p.deleted_at is null and not exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=p.id)) drafts,
   (select min(b.starts_at) from neo_private.campaign_app_publications p join neo_private.campaign_app_official_batches b on b.editor_id=p.id and b.owner_id=actor where p.campaign_id=g.campaign_id and p.deleted_at is null and b.cancelled_at is null and b.starts_at>now()) next_at,
   (select count(*) from neo_private.campaign_app_publications p join neo_private.campaign_app_official_batches b on b.editor_id=p.id and b.owner_id=actor where p.campaign_id=g.campaign_id and p.deleted_at is null and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now()) pending,
   0 as problems,(select source_channel from neo_private.campaign_channel_copies x where x.target_id=g.campaign_id and x.owner_id=actor) origin_channel
   from neo_private.campaign_app_groups g join neo_private.campaigns c on c.id=g.campaign_id
   where g.owner_id=actor and g.deleted_at is null order by g.created_at desc,g.campaign_id
   limit 50 offset greatest(coalesce((p_data->>'offset')::integer,0),0)) q),'[]'::jsonb);
 end if;
 if p_action='create' then
  title_text:=btrim(p_data->>'title');
  if request_key is null or coalesce(length(title_text),0) not between 1 and 120 then raise exception 'campaign_app_invalid_title' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-app-create:'||actor::text||':'||request_key::text,0));
  select * into parent from neo_private.campaign_app_groups where owner_id=actor and request_id=request_key;
  if found then return jsonb_build_object('campaign_id',parent.campaign_id);end if;
  result:=public.neo_campaign_admin('save',null,jsonb_build_object('title',title_text,'body','','structured_review_only',true,'whatsapp_enabled',false,'popup_enabled',false,'push_requested',false));
  campaign_key:=(result->>'id')::uuid;
  insert into neo_private.campaign_app_groups(campaign_id,owner_id,request_id) values(campaign_key,actor,request_key);
  return jsonb_build_object('campaign_id',campaign_key);
 end if;
 select * into parent from neo_private.campaign_app_groups where campaign_id=campaign_key and owner_id=actor for update;
 if not found or parent.deleted_at is not null then raise exception 'campaign_app_owner_required' using errcode='42501';end if;
 if p_action='get' then
  return jsonb_build_object('campaign_id',campaign_key,'title',(select c.title from neo_private.campaigns c where c.id=campaign_key),'archived_at',parent.archived_at,'paused_at',parent.paused_at,
   'origin_channel',(select source_channel from neo_private.campaign_channel_copies x where x.target_id=campaign_key and x.owner_id=actor),
   'copied_rules',coalesce((select x.rule_snapshot from neo_private.campaign_channel_copies x where x.target_id=campaign_key and x.owner_id=actor),'[]'::jsonb),
   'events','[]'::jsonb,'publications',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'editor_id',p.id,'deleted_at',p.deleted_at,'revision',v.revision,
    'title',v.draft->>'title','planned_local',v.draft->>'planned_local',
    'kinds',(select jsonb_agg(b->>'type') from jsonb_array_elements(v.draft->'blocks') b),
    'batches',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'due_at',b.starts_at,'cancelled_at',b.cancelled_at,
     'states',jsonb_build_array(case when exists(select 1 from neo_private.campaign_impressions r where r.campaign_id=b.publication_campaign_id and r.displayed_at is not null) then 'accepted'
      when b.cancelled_at is not null then 'cancelled' when coalesce(b.ends_at,'infinity'::timestamptz)<=now() then 'cancelled' else 'waiting' end))
     order by b.created_at desc) from neo_private.campaign_app_official_batches b where b.editor_id=p.id and b.owner_id=actor),'[]'::jsonb)) order by p.created_at,p.id)
    from neo_private.campaign_app_publications p join lateral(select revision,draft from neo_private.campaign_editor_versions ev where ev.editor_id=p.id and ev.owner_id=actor and ev.channel='app' order by revision desc limit 1)v on true where p.campaign_id=campaign_key),'[]'::jsonb));
 end if;
 if p_action in ('archive','delete') then
  if p_action='delete' and p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  if exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_official_batches b on b.editor_id=p.id where p.campaign_id=campaign_key and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now())
  then raise exception 'campaign_app_pending_batches' using errcode='55000';end if;
  update neo_private.campaign_app_groups set archived_at=coalesce(archived_at,now()),deleted_at=case when p_action='delete' then now() else deleted_at end where campaign_id=campaign_key;
  return '{}'::jsonb;
 end if;
 if p_action='rename' then
  title_text:=btrim(p_data->>'title');
  if parent.archived_at is not null or coalesce(length(title_text),0) not between 1 and 120 then raise exception 'campaign_app_invalid_title' using errcode='22023';end if;
  update neo_private.campaigns set title=title_text,updated_at=now() where id=campaign_key;return '{}'::jsonb;
 end if;
 select * into pub from neo_private.campaign_app_publications where id=publication_key and campaign_id=campaign_key for update;
 if found then select * into latest from neo_private.campaign_editor_versions where editor_id=pub.id and owner_id=actor and channel='app' order by revision desc limit 1;end if;
 if p_action='load' then return case when latest.editor_id is not null then to_jsonb(latest)-'owner_id'-'request_id' end;end if;
 if parent.archived_at is not null or pub.deleted_at is not null then raise exception 'campaign_app_archived' using errcode='55000';end if;
 if p_action='delete_publication' then
  if pub.id is null or p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  if exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=pub.id and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now()) then raise exception 'campaign_app_pending_batches' using errcode='55000';end if;
  update neo_private.campaign_app_publications set deleted_at=now() where id=pub.id;return '{}'::jsonb;
 end if;
 if p_action in ('save','duplicate') then
  if publication_key is null or request_key is null then raise exception 'campaign_app_invalid_request' using errcode='22023';end if;
  if p_action='duplicate' then
   if latest.editor_id is null then raise exception 'campaign_app_publication_unavailable' using errcode='42501';end if;
   draft_data:=latest.draft||jsonb_build_object('title',left(latest.draft->>'title',111)||' (Cópia)','planned_local',coalesce(p_data->>'planned_local',''));
   publication_key:=request_key;
   select * into pub from neo_private.campaign_app_publications where id=publication_key and campaign_id=campaign_key;
  else
   if exists(select 1 from neo_private.campaign_app_official_batches where editor_id=publication_key) then raise exception 'campaign_app_revision_locked' using errcode='55000';end if;
   draft_data:=p_data->'draft';
  end if;
  if pub.id is null then insert into neo_private.campaign_app_publications(id,campaign_id) values(publication_key,campaign_key);end if;
  return public.neo_campaign_editor_v1('save',jsonb_build_object('channel','app','editor_id',publication_key,'request_id',request_key,
   'revision',case when p_action='duplicate' then 0 else (p_data->>'revision')::int end,'source_id',campaign_key,'draft',draft_data));
 end if;
 if latest.editor_id is null then raise exception 'campaign_app_publication_unavailable' using errcode='42501';end if;
 if p_action in ('schedule','publish') then
  if parent.paused_at is not null then raise exception 'campaign_group_paused' using errcode='55000';end if;
  if latest.revision is distinct from (p_data->>'revision')::int or p_data->'confirmed' is distinct from 'true'::jsonb or request_key is null then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  if p_action='schedule' and (nullif(p_data->>'local_time','') is null or p_data->>'local_time' is distinct from latest.draft->>'planned_local') then raise exception 'campaign_app_time_changed' using errcode='22023';end if;
  return public.neo_campaign_dispatch_admin_v1('publish_app',jsonb_build_object('editor_id',pub.id,'revision',latest.revision,'request_id',request_key,'confirmed',true,
   'local_time',case when p_action='schedule' then p_data->>'local_time' end,'weekly_count',1,'push',coalesce((latest.draft->'app_settings'->>'push_requested')::boolean,false)));
 end if;
 if p_action='cancel' then
  if not exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=pub.id and b.id=(p_data->>'batch_id')::uuid and b.owner_id=actor) then raise exception 'campaign_app_batch_unavailable' using errcode='42501';end if;
  return public.neo_campaign_dispatch_admin_v1('cancel_app',jsonb_build_object('batch_id',p_data->>'batch_id'));
 end if;
 raise exception 'campaign_app_unknown_action' using errcode='22023';
end;$function$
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
CREATE OR REPLACE FUNCTION public.neo_campaign_editor_v1(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  actor uuid:=auth.uid();
  target uuid;
  source_campaign uuid;
  request_key uuid;
  channel_name text;
  payload jsonb;
  previous neo_private.campaign_editor_versions;
  saved neo_private.campaign_editor_versions;
  new_campaign jsonb;
  result jsonb;
  title text;
begin
  if not coalesce(neo_private.campaign_admin_allowed(),false) or actor is null then
    raise exception 'campaign_editor_admin_required' using errcode='42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'campaign_editor_invalid_payload' using errcode='22023';
  end if;

  if p_action='public_offer' then
    if coalesce(p_data->>'id','')!~'^[0-9a-f-]{36}$' then raise exception 'invalid_product' using errcode='22023';end if;
    select neo_private.campaign_public_offer_v1(actor,jsonb_build_object('id',p.id,'label',p.name,'price_cents',p.price_cents,'photo_path',p.photo_path))
    into result from neo_private.shop_products p left join neo_private.shop_product_visibility v on v.product_id=p.id
    where p.id=(p_data->>'id')::uuid and p.active and p.deleted_at is null and p.stock>0 and coalesce(v.mode,'public')='public';
    return result;
  end if;

  if p_action='catalog' then
    select coalesce(jsonb_agg(to_jsonb(chosen) order by label,id),'[]') into result from (
      select p.id,p.name as label,p.price_cents
      from neo_private.shop_products p left join neo_private.shop_product_visibility v on v.product_id=p.id
      where p_data->>'kind'='product' and p.active and p.deleted_at is null and p.stock>0
        and coalesce(v.mode,'public')='public'
        and strpos(lower(p.name),lower(left(coalesce(p_data->>'search',''),100)))>0
      union all
      select m.id,m.title,null::int from neo_private.community_materials m
      where p_data->>'kind'='document' and strpos(lower(m.title),lower(left(coalesce(p_data->>'search',''),100)))>0
      union all
      select p.id,'Publicação · '||to_char(p.created_at at time zone 'America/Sao_Paulo','DD/MM/YYYY')||' · '||left(p.id::text,8),null::int
      from neo_private.community_posts p
      where p_data->>'kind'='community' and p.status='published'
        and strpos(p.id::text,lower(left(coalesce(p_data->>'search',''),36)))>0
      order by 2,1 limit 30
    ) chosen;
    return result;
  end if;

  if p_action='review' then
    select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc),'[]') into result from (
      select e.campaign_id,e.source_id,e.channel,e.revision,e.created_at,c.title,
        jsonb_array_length(e.draft->'groups') as destinations,'blocked'::text as state,
        e.draft->>'planned_local' as planned_local, e.draft->>'timezone' as timezone
      from neo_private.campaign_editor_versions e join neo_private.campaigns c on c.id=e.campaign_id
      where e.owner_id=actor and c.status='draft'
        and not exists(select 1 from neo_private.campaign_editor_versions newer
          where newer.editor_id=e.editor_id and newer.revision>e.revision)
      order by e.created_at desc limit 30
    ) v;
    return result;
  end if;

  if p_action='load' then
    select * into saved from neo_private.campaign_editor_versions
      where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor
      order by revision desc limit 1;
    return case when found then to_jsonb(saved)-'owner_id'-'request_id' end;
  end if;
  if p_action is distinct from 'save' then
    raise exception 'campaign_editor_action_unavailable' using errcode='22023';
  end if;

  target:=(p_data->>'editor_id')::uuid;
  request_key:=(p_data->>'request_id')::uuid;
  source_campaign:=nullif(p_data->>'source_id','')::uuid;
  channel_name:=p_data->>'channel';
  payload:=p_data->'draft';
  title:=btrim(payload->>'title');
  if target is null or request_key is null or channel_name is null or channel_name not in ('app','whatsapp')
      or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>60000
      or coalesce(length(title),0) not between 1 and 120
      or jsonb_typeof(payload->'blocks') is distinct from 'array'
      or jsonb_typeof(payload->'groups') is distinct from 'array' then
    raise exception 'campaign_editor_invalid_draft' using errcode='22023';
  end if;
  if jsonb_array_length(payload->'blocks')>32 or jsonb_array_length(payload->'groups')>30
    or exists(select 1 from jsonb_array_elements(payload->'groups') g
      where jsonb_typeof(g)<>'string' or length(g#>>'{}')>200)
    or exists(select 1 from jsonb_array_elements(payload->'blocks') b
      where jsonb_typeof(b)<>'object' or (coalesce(b->>'type','') not in ('text','image','file','link','product','document','community') and not (channel_name='app' and b->>'type'='product_draft'))
        or (case when b->>'type'='product_draft' then b-array['id','type','text','ref','product_version','product_media']
            else b-array['id','type','text','label','ref','name','url','layout','media_path'] end) <> '{}'
        or (b->>'media_path' is not null and (
          split_part(b->>'media_path','/',1)<>actor::text or
          not (case when b->>'type'='file' then neo_private.campaign_original_valid(actor,b)
           when b->>'type' in ('image','document') then b->>'media_path' ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
           else false end)))
        or coalesce(length(b->>'text'),0)>4000
        or (b->>'url' is not null and (b->>'type'<>'link'
          or b->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
          or b->>'url' ~* '/storage/v1/object/(sign|authenticated)/|[?&](token|signature|apikey|x-amz-[^=]*)='
          or length(b->>'url')>2000))) then
    raise exception 'campaign_editor_invalid_blocks' using errcode='22023';
  end if;
  if channel_name='app' and (jsonb_array_length(payload->'groups')<>0
     or coalesce(payload->>'audience','') not in ('all','free','premium')) then
    raise exception 'campaign_editor_invalid_app_audience' using errcode='22023';
  end if;
  if payload ? 'app_settings' and not neo_private.campaign_app_settings_valid(payload->'app_settings') then
    raise exception 'campaign_editor_invalid_app_settings' using errcode='22023';end if;
  if (payload - array['title','blocks','groups','planned_local','timezone','audience','app_settings'])<>'{}'
     or coalesce(payload->>'timezone','')<>'America/Sao_Paulo'
     or (nullif(payload->>'planned_local','') is not null
         and (payload->>'planned_local') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$') then
    raise exception 'campaign_editor_invalid_review' using errcode='22023';
  end if;
  if nullif(payload->>'planned_local','') is not null then
    perform neo_private.campaign_wall_time(payload->>'planned_local',payload->>'timezone');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||target,0));
  select * into saved from neo_private.campaign_editor_versions where request_id=request_key;
  if found then
    if row(saved.owner_id,saved.editor_id,saved.channel,saved.source_id,saved.draft)
       is distinct from row(actor,target,channel_name,source_campaign,payload) then
      raise exception 'campaign_editor_request_conflict' using errcode='23505';
    end if;
    return to_jsonb(saved)-'owner_id'-'request_id';
  end if;
  select * into previous from neo_private.campaign_editor_versions where editor_id=target
    order by revision desc limit 1;
  if found and row(previous.owner_id,previous.channel,previous.source_id)
    is distinct from row(actor,channel_name,source_campaign) then
    raise exception 'campaign_editor_owner_required' using errcode='42501';
  end if;
  if coalesce(previous.revision,0) is distinct from (p_data->>'revision')::int then
    raise exception 'campaign_editor_revision_changed' using errcode='40001';
  end if;
  if previous.campaign_id is not null then
    perform 1 from neo_private.campaigns where id=previous.campaign_id and status='draft' for update;
    if not found then raise exception 'campaign_editor_existing_campaign_changed' using errcode='40001'; end if;
  end if;
  if source_campaign is not null and not exists(select 1 from neo_private.campaigns where id=source_campaign) then
    raise exception 'campaign_editor_source_missing' using errcode='22023';
  end if;

  if exists(select 1 from jsonb_array_elements(payload->'blocks') b where
    (b->>'type'='product' and not exists(select 1 from neo_private.shop_products p
       left join neo_private.shop_product_visibility v on v.product_id=p.id
       where p.id::text=b->>'ref' and p.active and p.deleted_at is null and p.stock>0 and coalesce(v.mode,'public')='public'))
    or (b->>'type'='document' and not exists(select 1 from neo_private.community_materials m where m.id::text=b->>'ref'))
    or (b->>'type'='community' and not exists(select 1 from neo_private.community_posts p where p.id::text=b->>'ref' and p.status='published'))) then
    raise exception 'campaign_editor_reference_unavailable' using errcode='22023';
  end if;

  if exists(select 1 from jsonb_array_elements(payload->'blocks') b where b->>'type'='product_draft') then
    if channel_name<>'app' or not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
     where p.id=target and p.campaign_id=source_campaign and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null)
    then raise exception 'official_app_product_owner_required' using errcode='42501';end if;
    perform neo_private.campaign_product_app_blocks(actor,payload->'blocks');
  end if;
  -- A title-only shadow in the existing list. Do not set popup/push/activation,
  -- publication rows, Connect tasks, or reminders from this review endpoint.
  new_campaign:=public.neo_campaign_admin('save',previous.campaign_id,jsonb_build_object(
    'title',title,'body','','structured_review_only',true,'whatsapp_enabled',false,'popup_enabled',false,'push_requested',false));
  insert into neo_private.campaign_editor_versions(editor_id,revision,request_id,campaign_id,source_id,owner_id,channel,draft)
    values(target,coalesce(previous.revision,0)+1,request_key,(new_campaign->>'id')::uuid,source_campaign,actor,channel_name,payload)
    returning * into saved;
  return to_jsonb(saved)-'owner_id'-'request_id';
end
$function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_product_draft_v1(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid := auth.uid();
 wanted_id uuid;
 public_offer jsonb;
 store_offer jsonb;
 result jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'Autorização administrativa obrigatória.' using errcode='42501';
 end if;
 if p_action not in ('list','get') or p_action is null or jsonb_typeof(p_data) is distinct from 'object' then
  raise exception 'Consulta inválida.' using errcode='22023';
 end if;
 if p_action='get' then
  wanted_id := (p_data->>'id')::uuid;
  if wanted_id is null then raise exception 'Produto obrigatório.' using errcode='22023'; end if;
 end if;
 select case when p_action='get' then jsonb_agg(row.value order by row.name,row.id)->0
             else coalesce(jsonb_agg(row.value order by row.name,row.id),'[]'::jsonb) end
 into result
 from (
  select p.id,p.name,jsonb_build_object(
    'id',p.id,'label',p.name,'price_cents',p.price_cents,'active',p.active,'stock',p.stock,
    'visibility',coalesce(v.mode,'public'),
    'hidden',coalesce(v.mode,'public')='hidden' or coalesce(to_jsonb(p)->>'hidden','false')='true'
      or (coalesce(v.mode,'public')='allowlist' and not exists (
        select 1 from neo_private.shop_product_visibility_members m
        where m.product_id=p.id and m.list='allowlist'
      )),
    'dispatch_allowed',false,
    'thumbnail_path',(select x.path from unnest(array_prepend(p.photo_path,p.photo_paths)) with ordinality x(path,pos)
                       where x.path is not null and public.neo_shop_photo(x.path,false) order by x.pos limit 1)
  ) || case when p_action='get' then jsonb_build_object('gallery',coalesce((
    select jsonb_agg(g.path order by g.pos) from (
     select x.path,min(x.pos) pos
     from unnest(array_prepend(p.photo_path,p.photo_paths)) with ordinality x(path,pos)
     where x.path is not null and public.neo_shop_photo(x.path,false)
     group by x.path order by min(x.pos) limit 6
    ) g),'[]'::jsonb)) else '{}'::jsonb end as value
  from neo_private.shop_products p left join neo_private.shop_product_visibility v on v.product_id=p.id
  where p.deleted_at is null and (wanted_id is null or p.id=wanted_id)
    and (p_action='get' or strpos(lower(p.name),lower(left(btrim(coalesce(p_data->>'search','')),120)))>0)
  order by p.name,p.id limit 30
 ) row;
 -- Actor-specific storefront discounts must not be announced as general offers.
 if p_action='get' and result is not null and result->>'visibility'='public'
   and not (result->>'hidden')::boolean and (result->>'active')::boolean
   and (result->>'stock')::integer>0
   and to_regprocedure('neo_private.campaign_public_offer_v1(uuid,jsonb)') is not null
   and to_regprocedure('neo_private.shop_catalog_offer_v1(uuid,jsonb)') is not null then
  public_offer := neo_private.campaign_public_offer_v1(actor,result)->'offer';
  store_offer := neo_private.shop_catalog_offer_v1(actor,result)->'offer';
  if public_offer is not null and public_offer->'price_cents'=store_offer->'price_cents'
    and public_offer->'original_price_cents'=store_offer->'original_price_cents'
    and public_offer->>'valid_until' is not distinct from store_offer->>'valid_until' then
   result := result||jsonb_build_object('offer',public_offer);
  end if;
 end if;
 return result;
end;
$function$
;
drop function neo_private.campaign_app_legacy_action_014(text,jsonb);
drop function neo_private.campaign_app_stop_deliveries_014(uuid,uuid,uuid);
drop function neo_private.campaign_general_offer_014(uuid,jsonb);
notify pgrst,'reload schema';
