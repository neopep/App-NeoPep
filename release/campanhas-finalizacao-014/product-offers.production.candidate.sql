-- Produção. Extende somente a leitura e a validação de campanhas.
begin;
set local lock_timeout='5s';
do $migration$
declare
 general_offer text:=pg_get_functiondef('neo_private.campaign_public_offer_v1(uuid,jsonb)'::regprocedure);
 catalog text:=pg_get_functiondef('public.neo_campaign_product_draft_v1(text,jsonb)'::regprocedure);
 plan text:=pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure);
begin
 if md5(general_offer)<>'edfc9cb7f91fed79447ba9c595fa5d4e'
 or md5(catalog)<>'a211d930bd40f61d8a5bc41f8a7be477'
 or md5(plan)<>'b7dba4f290c3f520a6815884451cf1a5'
 then raise exception 'campaign_product_contract_changed';end if;
 general_offer:=replace(general_offer,'neo_private.campaign_public_offer_v1(', 'neo_private.campaign_general_offer_014(');
 general_offer:=replace(general_offer,$old$kind in ('percent','fixed')$old$,$new$kind in ('percent','fixed','fixed_unit')$new$);
 if strpos(general_offer,'''fixed_unit''')=0 then raise exception 'campaign_offer_patch_failed';end if;
 execute general_offer;
 revoke all on function neo_private.campaign_general_offer_014(uuid,jsonb) from public,anon,authenticated,service_role;

 catalog:=replace(catalog,' result jsonb;',' result jsonb; items jsonb; item jsonb;');
 catalog:=replace(catalog,$old$ -- Actor-specific storefront discounts must not be announced as general offers.$old$,$new$ items:=case when p_action='list' then result when result is null then '[]'::jsonb else jsonb_build_array(result) end;
 result:='[]'::jsonb;
 for item in select value from jsonb_array_elements(items) loop
  -- Keep the independent storefront check to protect member-specific prices.
  public_offer:=null; store_offer:=null;
$new$);
 catalog:=replace(catalog,$old$ if p_action='get' and result is not null and result->>'visibility'='public'
   and not (result->>'hidden')::boolean and (result->>'active')::boolean
   and (result->>'stock')::integer>0$old$,$new$ if item->>'visibility'='public'
   and not (item->>'hidden')::boolean and (item->>'active')::boolean
   and (item->>'stock')::integer>0$new$);
 catalog:=replace(catalog,'neo_private.campaign_public_offer_v1','neo_private.campaign_general_offer_014');
 catalog:=replace(catalog,'(actor,result)','(actor,item)');
 catalog:=replace(catalog,$old$and public_offer->>'valid_until' is not distinct from store_offer->>'valid_until'$old$,$new$and (public_offer->>'valid_until')::timestamptz is not distinct from (store_offer->>'valid_until')::timestamptz$new$);
 catalog:=replace(catalog,$old$   result := result||jsonb_build_object('offer',public_offer);
  end if;
 end if;
 return result;$old$,$new$   item := item||jsonb_build_object('offer',public_offer);
  end if;
 end if;
 result:=result||jsonb_build_array(item);
 end loop;
 return case when p_action='get' then result->0 else result end;$new$);
 plan:=replace(plan,$old$photo->'offer_snapshot' is distinct from jsonb_build_object('price_cents',price,'original_price_cents',original,'valid_until',expiry)$old$,$new$(photo->'offer_snapshot'->'price_cents' is distinct from to_jsonb(price)
    or photo->'offer_snapshot'->'original_price_cents' is distinct from to_jsonb(original)
    or not (photo->'offer_snapshot' ? 'valid_until')
    or (photo->'offer_snapshot'->>'valid_until')::timestamptz is distinct from expiry)$new$);
 if strpos(catalog,'end loop;')=0 or strpos(catalog,'(actor,item)')=0
  or strpos(plan,'::timestamptz is distinct from expiry')=0 then raise exception 'campaign_offer_patch_failed';end if;
 execute catalog;
 execute plan;
end
$migration$;
notify pgrst,'reload schema';
commit;
