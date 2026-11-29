-- Apply after educational display and commercial order. No grants by default.
begin;
create function public.neo_public_commercial_catalogue_v1(p_id uuid default null)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select jsonb_build_object('items',coalesce(jsonb_agg(item||jsonb_build_object(
  'price_cents',p.price_cents,'available',p.stock>0) order by p.id),'[]'::jsonb))
 from jsonb_array_elements(public.neo_public_educational_display_v1(p_id)->'items') item
 join neo_private.shop_products p on p.id::text=item->>'id'
 join neo_private.shop_public_sale_authorizations a on a.product_id=p.id
 where a.expires_at>statement_timestamp() and a.approved_snapshot=neo_private.shop_public_snapshot(p)
  and jsonb_array_length(neo_private.shop_public_information(p.id)->'items')=1;
end;
revoke all on function public.neo_public_commercial_catalogue_v1(uuid)
 from public,anon,authenticated,service_role;
commit;
