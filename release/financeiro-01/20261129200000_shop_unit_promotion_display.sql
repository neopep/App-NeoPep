begin;
set local lock_timeout = '5s';

-- Enrich only display responses. Preserve quote tokens, order discount snapshots,
-- and the discount planner used to check renewed orders.
do $migration$
declare
 catalog regprocedure := 'neo_private.shop_catalog_offer_v1(uuid,jsonb)'::regprocedure;
 shop regprocedure := 'public.neo_shop(text,jsonb)'::regprocedure;
 catalog_sql text := pg_get_functiondef(catalog);
 shop_sql text := pg_get_functiondef(shop);
 kinds_old text := $s$kind in ('percent','fixed')$s$;
 kinds_new text := $s$kind in ('percent','fixed','fixed_unit')$s$;
 offer_old text := $s$'price_cents',p.price_cents-cut,'valid_until',ends));$s$;
 offer_new text := $s$'price_cents',p.price_cents-cut,'valid_until',ends,
  'unit_discount_cents',case when jsonb_array_length(best->'discounts')=1 then (
   select pr.value from neo_private.shop_promotions pr
   where pr.id=(best->'discounts'->0->>'id')::uuid and pr.kind='fixed_unit' and pr.value=cut
  ) end));$s$;
 quote_old text := E'\n return result;\nend';
 quote_new text := $s$
 if p_action='quote' and jsonb_typeof(result->'discounts')='array' then
  result:=jsonb_set(result,'{discounts}',coalesce((
   select jsonb_agg(case when pr.kind='fixed_unit'
    then d.item||jsonb_build_object('unit_discount_cents',pr.value) else d.item end order by d.pos)
   from jsonb_array_elements(result->'discounts') with ordinality d(item,pos)
   left join neo_private.shop_promotions pr on pr.id=(d.item->>'id')::uuid
  ),'[]'::jsonb));
 end if;
 return result;
end$s$;
begin
 if position('fixed_unit' in pg_get_functiondef('neo_private.shop_discount_plan(jsonb,jsonb)'::regprocedure))=0 then
  raise exception 'Prerequisite: fixed_unit discount planner';
 end if;
 if cardinality(string_to_array(catalog_sql,kinds_old))=2 then
  catalog_sql:=replace(catalog_sql,kinds_old,kinds_new);
 elsif cardinality(string_to_array(catalog_sql,kinds_new))<>2 then
  raise exception 'Unexpected catalog promotion kinds';
 end if;
 if position(offer_new in catalog_sql)=0 then
  if cardinality(string_to_array(catalog_sql,offer_old))<>2 then
   raise exception 'Unexpected catalog offer response';
  end if;
  execute replace(catalog_sql,offer_old,offer_new);
 end if;
 if position(quote_new in shop_sql)=0 then
  if cardinality(string_to_array(shop_sql,quote_old))<>2 then
   raise exception 'Unexpected shop response';
  end if;
  execute replace(shop_sql,quote_old,quote_new);
 end if;
end;
$migration$;
notify pgrst,'reload schema';
commit;
