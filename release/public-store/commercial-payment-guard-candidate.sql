-- Install after commercial-order-candidate.sql. No changes to the financial functions.
begin;
create function public.neo_shop_commercial_payment_route(p_order uuid,p_user uuid)
returns text language sql stable security definer set search_path=pg_catalog
begin atomic
 select case
  when c.order_id is null then 'internal'
  when jsonb_typeof(o.items)='array' and jsonb_array_length(o.items)>0 and not exists (
   select 1 from jsonb_array_elements(o.items) i
   where not exists (
    select 1 from neo_private.shop_public_sale_authorizations a
    join neo_private.shop_products p on p.id=a.product_id
    where p.id::text=i->>'product_id' and a.expires_at>statement_timestamp()
     and a.approved_snapshot=neo_private.shop_public_snapshot(p)
     and jsonb_array_length(neo_private.shop_public_information(p.id)->'items')=1
   )
  ) then 'commercial'
  else 'blocked'
 end
 from neo_private.shop_orders o
 left join neo_private.shop_commercial_order_origins c on c.order_id=o.id
 where o.id=p_order and o.user_id=p_user;
end;
revoke all on function public.neo_shop_commercial_payment_route(uuid,uuid)
 from public,anon,authenticated,service_role;
commit;
