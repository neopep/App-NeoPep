-- Official App gallery candidate, based on inspected Production contracts.
-- Keep disabled feature flags unchanged. Requires catalogue/revision candidates for editor features.
-- No external dispatch, push, public shop or private art authorization.
begin;
set local lock_timeout='5s';

do $guard$
begin
 if md5(pg_get_functiondef('public.neo_campaign_editor_v1(text,jsonb)'::regprocedure)) <> '92b5e03f80b4c77c8c4aac5a4162208a'
 or md5(pg_get_functiondef('public.neo_campaign_dispatch_admin_v1(text,jsonb)'::regprocedure)) <> '5bd3c60ca8b6918b9a803ccd97ea2d78'
 or md5(pg_get_functiondef('public.neo_campaign_visit(text,uuid)'::regprocedure)) <> 'fa65957a8d0c086d30f8ec3d5474e9e0'
 or md5(pg_get_functiondef('neo_private.campaign_app_central(text,jsonb)'::regprocedure)) <> '9f98333f2e20d9e8bce6a2a0a76ba369'
 or md5(pg_get_functiondef('neo_private.campaign_popup_blocks(uuid,jsonb)'::regprocedure)) <> 'e0ff3ab64448522a2c5e57f2ce3ed1c2'
 then raise exception 'official_campaign_contract_changed'; end if;
end
$guard$;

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
 editor_def text:=pg_get_functiondef('public.neo_campaign_editor_v1(text,jsonb)'::regprocedure);
 dispatch_def text:=pg_get_functiondef('public.neo_campaign_dispatch_admin_v1(text,jsonb)'::regprocedure);
 visit_def text:=pg_get_functiondef('public.neo_campaign_visit(text,uuid)'::regprocedure);
begin
 -- Permit the additional fields only for the internal App gallery type.
 editor_def:=replace(editor_def,$old$coalesce(b->>'type','') not in ('text','image','file','link','product','document','community')
        or (b - array['id','type','text','label','ref','name','url','layout','media_path']) <> '{}'$old$,$new$(coalesce(b->>'type','') not in ('text','image','file','link','product','document','community') and not (channel_name='app' and b->>'type'='product_draft'))
        or (case when b->>'type'='product_draft' then b-array['id','type','text','ref','product_version','product_media']
            else b-array['id','type','text','label','ref','name','url','layout','media_path'] end) <> '{}'$new$);
 editor_def:=replace(editor_def,$old$  -- A title-only shadow in the existing list.$old$,$new$  if exists(select 1 from jsonb_array_elements(payload->'blocks') b where b->>'type'='product_draft') then
    if channel_name<>'app' or not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
     where p.id=target and p.campaign_id=source_campaign and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null)
    then raise exception 'official_app_product_owner_required' using errcode='42501';end if;
    perform neo_private.campaign_product_app_blocks(actor,payload->'blocks');
  end if;
  -- A title-only shadow in the existing list.$new$);
 -- Expose a capability; do not change app_enabled.
 dispatch_def:=replace(dispatch_def,$old$'app_rich_popup',true);$old$,$new$'app_rich_popup',true,'app_product_gallery',true);$new$);
 dispatch_def:=replace(dispatch_def,$old$   rendered_blocks:=neo_private.campaign_popup_blocks(actor,v.draft->'blocks');
  select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into payload from jsonb_array_elements(rendered_blocks) x;$old$,$new$   rendered_blocks:=neo_private.campaign_popup_blocks(actor,v.draft->'blocks');
  select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into payload from jsonb_array_elements(rendered_blocks) x;$new$);
 -- Exact production indentation is intentionally checked below.
 dispatch_def:=replace(dispatch_def,$old$  rendered_blocks:=neo_private.campaign_popup_blocks(actor,v.draft->'blocks');
  select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into payload from jsonb_array_elements(rendered_blocks) x;$old$,$new$  if exists(select 1 from jsonb_array_elements(v.draft->'blocks') b where b->>'type'='product_draft') then
   if not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
     where p.id=v.editor_id and p.campaign_id=v.source_id and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null and g.paused_at is null)
    or coalesce((v.draft->'app_settings'->>'push_requested')::boolean,false)
    or coalesce((p_data->>'push')::boolean,false)
   then raise exception 'official_app_product_scope_required' using errcode='42501';end if;
   rendered_blocks:=neo_private.campaign_product_app_blocks(actor,v.draft->'blocks');
  else
   rendered_blocks:=neo_private.campaign_popup_blocks(actor,v.draft->'blocks');
  end if;
  select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into payload from jsonb_array_elements(rendered_blocks) x where x->>'type' is distinct from 'product_draft';$new$);
 visit_def:=replace(visit_def,$old$'blocks',campaign.rich_blocks$old$,$new$'blocks',case when exists(select 1 from jsonb_array_elements(coalesce(campaign.rich_blocks,'[]')) b where b->>'type'='product_draft') then neo_private.campaign_product_app_delivery(account,campaign.rich_blocks) else campaign.rich_blocks end$new$);
 if strpos(editor_def,'official_app_product_owner_required')=0 or strpos(editor_def,'product_media')=0
  or strpos(dispatch_def,'official_app_product_scope_required')=0 or strpos(dispatch_def,'app_product_gallery')=0
  or strpos(visit_def,'campaign_product_app_delivery')=0 then raise exception 'official_campaign_patch_failed';end if;
 execute editor_def;execute dispatch_def;execute visit_def;
end
$migration$;
notify pgrst,'reload schema';
commit;
