-- Install after verified-information-candidate.sql. No Storage privileges are changed.
begin;
create table neo_private.shop_public_verified_images (
 product_id uuid not null references neo_private.shop_products(id) on delete cascade,
 position smallint not null check(position between 1 and 6),
 approved_snapshot text not null check(approved_snapshot ~ '^[a-f0-9]{64}$'),
 evidence_reference uuid not null,
 expires_at timestamptz not null,
 jpeg bytea not null check(octet_length(jpeg) between 4 and 196608
  and substring(jpeg from 1 for 3)=decode('ffd8ff','hex')),
 primary key(product_id,position)
);
alter table neo_private.shop_public_verified_images enable row level security;
revoke all on neo_private.shop_public_verified_images from public,anon,authenticated,service_role;

create function public.neo_public_shop_gallery(p_id uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select coalesce(jsonb_agg(replace(encode(i.jpeg,'base64'),chr(10),'') order by i.position),'[]'::jsonb)
 from neo_private.shop_public_verified_images i
 join neo_private.shop_public_verified_items a on a.product_id=i.product_id and a.approved_snapshot=i.approved_snapshot
 where p_id is not null and i.product_id=p_id and i.expires_at>statement_timestamp()
  and jsonb_array_length(neo_private.shop_public_information(p_id)->'items')=1;
end;
revoke all on function public.neo_public_shop_gallery(uuid) from public,anon,authenticated,service_role;
commit;
