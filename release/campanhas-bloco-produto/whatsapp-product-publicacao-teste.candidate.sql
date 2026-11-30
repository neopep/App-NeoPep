-- Installation preflight: no in-flight legacy messages; gate remains false.
lock table neo_private.campaign_wa_rich_messages in share row exclusive mode;
do $install$ begin if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started')) then raise exception 'wa_queue_active';end if;end $install$;
-- P1: read-only preview for the official WhatsApp gallery. Teste contract only; pinned destination and six-message ceiling remain unchanged.
-- This is NOT a publication authorization, and never inserts a dispatch job.
do $guard$
begin
 if md5(pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure)) <> 'c87c536ef1668d0364b297a8ccd4f436'
 or md5(pg_get_functiondef('public.neo_campaign_product_draft_v1(text,jsonb)'::regprocedure)) <> 'a211d930bd40f61d8a5bc41f8a7be477'
 or md5(pg_get_functiondef('neo_private.campaign_wa_test_allowed(uuid,uuid,text)'::regprocedure)) <> '56dc24e9be39fdb45fae61f3247add51'
 or md5(pg_get_functiondef('public.neo_campaign_product_revision_v1(text,jsonb)'::regprocedure)) <> '10ca7e4e008942524ce5758c94522edb' then
  raise exception 'wa_gallery_contract_changed';
 end if;
 if to_regprocedure('public.neo_campaign_product_wa_preview_v1(uuid,integer,boolean)') is not null then
  raise exception 'wa_gallery_preview_already_exists';
 end if;
end
$guard$;
create function neo_private.campaign_product_wa_plan_v1(p_editor uuid,p_revision integer,p_scheduled boolean,p_recheck boolean)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog'
as $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions%rowtype;
 cfg neo_private.campaign_wa_test_config%rowtype;
 bl jsonb; photo jsonb; product jsonb; offer jsonb; target text;
 local_time text; due timestamptz;
 price integer; original integer; expiry timestamptz; caption text; media_identity jsonb;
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
 if jsonb_array_length(saved.draft->'blocks')=0 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','empty_gallery');end if;
 for bl in select value from jsonb_array_elements(saved.draft->'blocks') loop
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
   if photo->>'source' is distinct from 'gallery' or not coalesce((product->'gallery') ? (photo->>'path'),false)
   or not exists(select 1 from storage.objects o where o.bucket_id='neo-shop-products' and o.name=photo->>'path'
     and o.metadata->>'mimetype'='image/jpeg' and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$'
       then (o.metadata->>'size')::bigint between 4 and 1048576 else false end)
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   select jsonb_build_object('object_id',o.id,'version',o.version,'updated_at',o.updated_at,'etag',o.metadata->>'eTag','size',o.metadata->>'size')
   into media_identity from storage.objects o where o.bucket_id='neo-shop-products' and o.name=photo->>'path'
   and o.archived_at is null and not coalesce(o.is_delete_marker,false) and nullif(o.version,'') is not null;
   if media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_version_missing');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind','image','product_id',product->>'id','price_cents',price,'original_price_cents',original,
    'offer_valid_until',expiry,'media_path',photo->>'path','media_identity',media_identity,'body',case when first_photo then caption else '' end));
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
$function$;
revoke all on function neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean) from public,anon,authenticated;
create function public.neo_campaign_product_wa_preview_v1(p_editor uuid,p_revision integer,p_scheduled boolean)
returns jsonb language sql stable security definer set search_path to 'pg_catalog'
as $wrapper$ select neo_private.campaign_product_wa_plan_v1(p_editor,p_revision,p_scheduled,false) $wrapper$;
revoke all on function public.neo_campaign_product_wa_preview_v1(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.neo_campaign_product_wa_preview_v1(uuid,integer,boolean) to authenticated;

-- New gallery only: fail-closed gate. Legacy jobs never depend on this gate.
create table neo_private.campaign_product_wa_control(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into neo_private.campaign_product_wa_control values(true,false);
alter table neo_private.campaign_product_wa_control enable row level security;
revoke all on neo_private.campaign_product_wa_control from public,anon,authenticated;
create table neo_private.campaign_product_wa_approvals(
 batch_id uuid primary key references neo_private.campaign_wa_rich_batches(id),
 owner_id uuid not null,editor_id uuid not null,revision integer not null,
 scheduled boolean not null,fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 approved_at timestamptz not null default now(),
 unique(owner_id,editor_id,revision,fingerprint)
);
alter table neo_private.campaign_product_wa_approvals enable row level security;
revoke all on neo_private.campaign_product_wa_approvals from public,anon,authenticated;

create function public.neo_campaign_product_wa_publish_v1(p_editor uuid,p_revision integer,p_scheduled boolean,p_request uuid,p_fingerprint text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog'
as $publish$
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
   insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path)
   values(p_request,actor,n,cfg.connection_id,split_part(target,':',2),due,msg->>'kind',msg->>'body',
    case when msg->>'kind'='image' then 'neo-shop-products' end,msg->>'media_path');
  end loop;
 end loop;
 return jsonb_build_object('batch_id',p_request,'message_count',n,'scheduled_for',due);
end $publish$;
revoke all on function public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean) to authenticated;

create function neo_private.campaign_product_wa_recheck_v1(p_batch uuid)
returns boolean language plpgsql stable security definer set search_path to 'pg_catalog'
as $recheck$
declare a neo_private.campaign_product_wa_approvals; pr jsonb;
begin
 select * into a from neo_private.campaign_product_wa_approvals where batch_id=p_batch;
 if not found then return true;end if;
 if a.owner_id is distinct from auth.uid() or not coalesce((select enabled from neo_private.campaign_product_wa_control where singleton),false)
 then return false;end if;
 pr:=neo_private.campaign_product_wa_plan_v1(a.editor_id,a.revision,a.scheduled,true);
 return coalesce(pr->'preview_valid'='true'::jsonb and pr->>'confirmation_fingerprint'=a.fingerprint,false);
exception when others then return false;
end $recheck$;
revoke all on function neo_private.campaign_product_wa_recheck_v1(uuid) from public,anon,authenticated;

-- Preserve every byte of the existing transport apart from the gallery-only start guard.
do $patch$
declare old text; new text; anchor text:='  update neo_private.campaign_wa_rich_messages set state=''started'' where id=m.id;';
begin
 old:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 if md5(old)<>'98f059321c12701ab5d7270bb152fcb9' then raise exception 'wa_gallery_device_contract_changed';end if;
 if (length(old)-length(replace(old,anchor,'')))/length(anchor)<>1 then raise exception 'wa_gallery_device_anchor_changed';end if;
 new:=replace(old,anchor,$insert$
  if not neo_private.campaign_product_wa_recheck_v1(m.batch_id) then
   update neo_private.campaign_wa_rich_messages set state='cancelled',lease_until=null
   where batch_id=m.batch_id and owner_id=actor and connection_id=m.connection_id and group_jid=m.group_jid
    and (id=m.id or state='waiting');
   insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'cancelled',p_device);
   return null;
  end if;
$insert$||anchor);
 execute new;
end $patch$;
