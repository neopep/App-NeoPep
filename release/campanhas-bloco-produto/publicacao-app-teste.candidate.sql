-- Test-only App publication of private product revisions. No WhatsApp, push or public shop.
begin;
set local lock_timeout='5s';
create function neo_private.campaign_product_app_blocks(p_owner uuid,p_blocks jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $fn$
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
  select coalesce(jsonb_agg(jsonb_build_object('source','gallery','path',x.value->>'path') order by x.pos),'[]') into media
   from jsonb_array_elements(b->'product_media') with ordinality x(value,pos);
  result:=result||jsonb_build_array(jsonb_build_object('type','product_draft','ref',p.id,'product_version',1,'text',caption,'product_media',media));
 end loop;
 return result;
end
$fn$;
revoke all on function neo_private.campaign_product_app_blocks(uuid,jsonb) from public,anon,authenticated,service_role;

-- Revalidate at delivery; never return private captions or gallery paths for a denied product.
create function neo_private.campaign_product_app_delivery(p_actor uuid,p_blocks jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $fn$
declare b jsonb; p neo_private.shop_products; result jsonb:='[]'; media jsonb;
begin
 if p_actor is null or p_actor is distinct from auth.uid() then raise exception 'popup_recipient_required' using errcode='42501'; end if;
 for b in select value from jsonb_array_elements(coalesce(p_blocks,'[]')) loop
  if b->>'type' is distinct from 'product_draft' then result:=result||jsonb_build_array(b);continue;end if;
  select s.* into p from neo_private.shop_products s left join neo_private.shop_product_visibility v on v.product_id=s.id
   where s.id=(b->>'ref')::uuid and s.active and s.deleted_at is null and s.stock>0 and s.price_cents>0
    and coalesce(v.mode,'public')='public' and not neo_private.shop_product_blocked(p_actor,s.id);
  if not found then continue;end if;
  select coalesce(jsonb_agg(jsonb_build_object('source','gallery','path',x.value->>'path') order by x.pos),'[]') into media
   from jsonb_array_elements(b->'product_media') with ordinality x(value,pos)
   where x.value->>'source'='gallery' and x.value->>'path'=any(array_prepend(p.photo_path,p.photo_paths))
     and public.neo_shop_photo(x.value->>'path',false);
  result:=result||jsonb_build_array(jsonb_build_object('type','product_draft','ref',p.id,'product_version',1,'text',b->>'text','product_media',media));
 end loop;
 return result;
end
$fn$;
revoke all on function neo_private.campaign_product_app_delivery(uuid,jsonb) from public,anon,authenticated,service_role;

do $migration$
declare
 admin_def text:=pg_get_functiondef('public.neo_campaign_test_admin_v1(text,jsonb)'::regprocedure);
 visit_def text:=pg_get_functiondef('public.neo_campaign_test_visit_v1(text,uuid)'::regprocedure);
 check_def text:=pg_get_functiondef('public.neo_campaign_product_publication_check_v1(uuid,integer)'::regprocedure);
begin
 if md5(admin_def)<>'638663325af4c5ad2f8b91b90beaac6d' or md5(visit_def)<>'7b39a51cbdcd105d8185cf4d89248658'
  or md5(check_def)<>'6ce8bcda4fa9fa5bd8fb28716cd29b20' then raise exception 'campaign_contract_changed';end if;
 admin_def:=replace(admin_def,' version neo_private.campaign_editor_versions%rowtype;',
 ' version neo_private.campaign_editor_versions%rowtype; private_version neo_private.campaign_product_revisions%rowtype; private_format boolean:=false;');
 admin_def:=replace(admin_def,$old$ select * into version from neo_private.campaign_editor_versions v where v.editor_id=editor and v.owner_id=actor
  order by v.revision desc limit 1;
 if not found or version.revision<>revision_number or version.channel<>'app' then
  raise exception 'campaign_test_revision_unavailable' using errcode='40001';
 end if;
 rendered_blocks:=neo_private.campaign_popup_blocks(actor,version.draft->'blocks');$old$,$new$ perform pg_advisory_xact_lock(hashtextextended('campaign-product:'||editor,0));
 select * into private_version from neo_private.campaign_product_revisions v where v.editor_id=editor
  order by v.revision desc limit 1;
 if found then
  private_format:=true;
  if private_version.owner_id is distinct from actor or private_version.revision<>revision_number or private_version.channel<>'app'
   or not neo_private.campaign_parent_enabled(editor,'app')
   or (p_data->>'local_time' is not null and p_data->>'local_time' is distinct from private_version.draft->>'planned_local')
  then raise exception 'campaign_test_revision_unavailable' using errcode='40001';end if;
  version.draft:=private_version.draft;
  rendered_blocks:=neo_private.campaign_product_app_blocks(actor,version.draft->'blocks');
 else
  select * into version from neo_private.campaign_editor_versions v where v.editor_id=editor and v.owner_id=actor
   order by v.revision desc limit 1;
  if not found or version.revision<>revision_number or version.channel<>'app' then
   raise exception 'campaign_test_revision_unavailable' using errcode='40001';
  end if;
  rendered_blocks:=neo_private.campaign_popup_blocks(actor,version.draft->'blocks');
 end if;$new$);
 -- Never copy product captions into the fallback body, which is not filtered by recipient.
 admin_def:=replace(admin_def,$old$from jsonb_array_elements(rendered_blocks) x;$old$,$new$from jsonb_array_elements(rendered_blocks) x where x->>'type' is distinct from 'product_draft';$new$);
 -- Old API remains in charge of idempotency, audience confirmation, scheduling and cancellation.
 visit_def:=replace(visit_def,$old$'blocks',batch.rich_blocks$old$,$new$'blocks',neo_private.campaign_product_app_delivery(actor,batch.rich_blocks)$new$);
 check_def:=replace(check_def,$old$ return jsonb_build_object('ready',false,'reason','publication_authorization_unavailable');$old$,$new$ if saved.channel='app' and neo_private.campaign_test_session()
  and exists(select 1 from neo_private.campaign_test_config where enabled)
  and (select count(*) from neo_private.campaign_test_accounts where enabled) between 1 and 30
  and neo_private.campaign_parent_enabled(saved.editor_id,'app') then
   perform neo_private.campaign_product_app_blocks(actor,saved.draft->'blocks');
   return jsonb_build_object('ready',true,'scope','test_app_only');
 end if;
 return jsonb_build_object('ready',false,'reason','publication_authorization_unavailable');$new$);
 if strpos(admin_def,'private_version.draft')=0 or strpos(admin_def,'where x->>''type'' is distinct from ''product_draft''')=0
  or strpos(visit_def,'campaign_product_app_delivery')=0 or strpos(check_def,'test_app_only')=0 then raise exception 'campaign_contract_patch_failed';end if;
 execute admin_def;
 execute visit_def;
 execute check_def;
end
$migration$;
notify pgrst,'reload schema';
commit;
