-- Apply after educational display and commercial order. No grants by default.
begin;
-- Compare public, unconditional offers with the same discount planner used by checkout.
create function neo_private.shop_commercial_public_offer(p neo_private.shop_products)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare
 rule record;
 items jsonb;
 plan jsonb;
 best jsonb:='{"discount_cents":0,"discounts":[]}';
 combined jsonb:='[]';
 mode text;
 cut bigint;
 expires timestamptz;
begin
 if p.stock<1 or p.price_cents<=1 then return null;end if;
 select discount_mode into mode from neo_private.shop_settings where singleton;
 items:=jsonb_build_array(jsonb_build_object('product_id',p.id,'quantity',1,'unit_price_cents',p.price_cents));
 for rule in
  select r.id,r.stackable,jsonb_build_object('id',r.id,'name',r.name,'kind',r.kind,'value',r.value,
   'product_ids',to_jsonb(r.product_ids),'max_discount_cents',r.max_discount_cents) payload
  from neo_private.shop_promotions r
  where r.active and r.code is null and r.kind in ('percent','fixed') and r.payment_method='any'
   and r.min_quantity<=1 and r.min_subtotal_cents<=p.price_cents
   and (cardinality(r.product_ids)=0 or p.id=any(r.product_ids))
   and (r.starts_at is null or r.starts_at<=statement_timestamp())
   and (r.ends_at is null or r.ends_at>statement_timestamp())
   and not r.restricted_to_user and r.restricted_user_id is null
   and r.max_uses is null and r.per_user_limit is null
  order by r.created_at,r.id
 loop
  plan:=neo_private.shop_discount_plan(items,jsonb_build_array(rule.payload));
  if (plan->>'discount_cents')::bigint>(best->>'discount_cents')::bigint then best:=plan;end if;
  if rule.stackable then combined:=combined||jsonb_build_array(rule.payload);end if;
 end loop;
 if mode='combine' then
  plan:=neo_private.shop_discount_plan(items,combined);
  if (plan->>'discount_cents')::bigint>(best->>'discount_cents')::bigint then best:=plan;end if;
 end if;
 cut:=(best->>'discount_cents')::bigint;
 if cut<=0 or cut>=p.price_cents then return null;end if;
 select min(r.ends_at) into expires from neo_private.shop_promotions r
 where exists(select 1 from jsonb_array_elements(best->'discounts') d where d->>'id'=r.id::text);
 return jsonb_build_object('original_price_cents',p.price_cents,'price_cents',p.price_cents-cut,'valid_until',expires);
end $$;
revoke all on function neo_private.shop_commercial_public_offer(neo_private.shop_products)
 from public,anon,authenticated,service_role;

create function public.neo_public_commercial_catalogue_v1(p_id uuid default null)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select jsonb_build_object('items',coalesce(jsonb_agg(item||jsonb_build_object(
  'price_cents',p.price_cents,'available',p.stock>0,'offer',neo_private.shop_commercial_public_offer(p)) order by p.id),'[]'::jsonb))
 from jsonb_array_elements(public.neo_public_educational_display_v1(p_id)->'items') item
 join neo_private.shop_products p on p.id::text=item->>'id'
 join neo_private.shop_public_sale_authorizations a on a.product_id=p.id
 where a.expires_at>statement_timestamp() and a.approved_snapshot=neo_private.shop_public_snapshot(p)
  and jsonb_array_length(neo_private.shop_public_information(p.id)->'items')=1;
end;
revoke all on function public.neo_public_commercial_catalogue_v1(uuid)
 from public,anon,authenticated,service_role;
commit;
