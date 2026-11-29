-- Optional delivery of explicitly provisioned synthetic or eligible digital material.
-- Apply after commercial-order-candidate.sql. No public Storage access or grants.
begin;
create table neo_private.shop_commercial_digital_materials (
 product_id uuid primary key references neo_private.shop_products(id) on delete cascade,
 approved_snapshot text not null check(approved_snapshot ~ '^[0-9a-f]{64}$'),
 content text not null check(octet_length(content) between 1 and 262144),
 enabled boolean not null default false
);
alter table neo_private.shop_commercial_digital_materials enable row level security;
revoke all on neo_private.shop_commercial_digital_materials from public,anon,authenticated,service_role;

create function public.neo_commercial_digital_delivery(p_order uuid,p_product uuid)
returns text language sql stable security definer set search_path=pg_catalog
begin atomic
 select m.content
 from neo_private.shop_orders o
 join neo_private.shop_commercial_order_origins origin on origin.order_id=o.id
 join neo_private.shop_commercial_digital_materials m on m.product_id=p_product and m.enabled
 join neo_private.shop_products p on p.id=m.product_id and p.deleted_at is null
 join neo_private.shop_public_sale_authorizations a on a.product_id=p.id
 where o.id=p_order and o.user_id=auth.uid() and (auth.jwt()->>'is_anonymous')='false'
  and o.status=case when o.environment='test' then 'test_paid' else 'paid' end
  and a.expires_at>statement_timestamp()
  and a.approved_snapshot=m.approved_snapshot and m.approved_snapshot=neo_private.shop_public_snapshot(p)
  and exists(select 1 from jsonb_array_elements(o.items) i where i->>'product_id'=p_product::text);
end;
revoke all on function public.neo_commercial_digital_delivery(uuid,uuid) from public,anon,authenticated,service_role;
commit;
