-- Candidato para catálogo informativo de bens comuns cuja divulgação foi verificada.
-- NÃO executar em Produção antes de homologar e confirmar elegibilidade individual.
-- Não concede permissão de compra, publicação ou acesso à loja interna.
begin;
create table neo_private.shop_public_verified_items (
 product_id uuid primary key references neo_private.shop_products(id) on delete cascade,
 approved_snapshot text not null check(approved_snapshot ~ '^[0-9a-f]{64}$'),
 evidence_reference uuid not null,
 expires_at timestamptz not null,
 approved_at timestamptz not null default clock_timestamp(),
 check(expires_at>approved_at)
);
alter table neo_private.shop_public_verified_items enable row level security;
revoke all on neo_private.shop_public_verified_items from public,anon,authenticated,service_role;
-- Snapshot matches current text; changing reviewed content withdraws it until reverified.
create function neo_private.shop_public_snapshot(p neo_private.shop_products)
returns text language sql stable set search_path=pg_catalog
begin atomic
 select encode(sha256(convert_to(jsonb_build_array(p.id,p.name,p.description,p.category,p.payment_name,p.price_cents,p.photo_path,p.photo_paths)::text,'UTF8')),'hex');
end;
revoke all on function neo_private.shop_public_snapshot(neo_private.shop_products) from public,anon,authenticated,service_role;

create function neo_private.shop_public_information(p_id uuid default null)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(visible) order by visible.id),'[]'::jsonb))
 from (
  select p.id,p.name,p.description,p.category
  from neo_private.shop_products p
  join neo_private.shop_public_verified_items a on a.product_id=p.id
  join neo_private.shop_product_visibility v on v.product_id=p.id and v.mode='public'
  where p.active and p.deleted_at is null and a.expires_at>statement_timestamp()
   and a.approved_snapshot=neo_private.shop_public_snapshot(p)
   and not exists(select 1 from neo_private.shop_product_visibility_members m where m.product_id=p.id)
   and (p_id is null or p.id=p_id)
  order by p.id limit 100
 ) visible;
end;
revoke all on function neo_private.shop_public_information(uuid) from public,anon,authenticated,service_role;
-- No public wrapper/grants in this candidate. An anonymous endpoint remains absent.
commit;
