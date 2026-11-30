-- Candidato aditivo. Aplicar em homologação somente após auditoria de metadados.
begin;
set local lock_timeout = '5s';

create function public.neo_campaign_product_draft_v1(p_action text, p_data jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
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
$$;
revoke all on function public.neo_campaign_product_draft_v1(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_product_draft_v1(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
