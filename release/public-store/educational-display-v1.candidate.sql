-- Informational projection only; no price, stock, photos, orders or payment.
create table neo_review_private.public_educational_display_v1 (
 product_id uuid primary key, source_name text not null, source_category text not null,
 source_description text not null, display_name text not null, enabled boolean not null default false,
 updated_by uuid, updated_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.public_educational_display_v1 enable row level security;
revoke all on neo_review_private.public_educational_display_v1 from public,anon,authenticated,service_role;
-- Operator confirmed this specific record is digital educational material without physical substances.
insert into neo_review_private.public_educational_display_v1(product_id,source_name,source_category,source_description,display_name)
 select id,name,category,description,name from neo_private.shop_products
 where id='02c8ee43-72cf-4b8a-8c1c-44ee8d45db6f'::uuid and deleted_at is null and active and name='Protocolo Beleza Cu100' and category='Protocolo' and description='Auxílio brleza';
create function public.neo_admin_educational_display_v1(p_id uuid,p_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare item neo_review_private.public_educational_display_v1%rowtype; eligible boolean;
begin
 perform neo_review_private.assert_catalog_admin_session();
 select * into item from neo_review_private.public_educational_display_v1 where product_id=p_id for update;
 if not found then return jsonb_build_object('eligible',false,'enabled',false);end if;
 select exists(select 1 from neo_private.shop_products p where p.id=p_id and p.deleted_at is null and p.active and p.name=item.source_name and p.category=item.source_category and p.description=item.source_description) into eligible;
 if p_enabled is not null then
  if p_enabled and not eligible then raise exception 'Material indisponível para exibição' using errcode='42501';end if;
  update neo_review_private.public_educational_display_v1 set enabled=p_enabled,updated_by=auth.uid(),updated_at=clock_timestamp() where product_id=p_id;
  item.enabled:=p_enabled;
 end if;
 return jsonb_build_object('eligible',eligible,'enabled',item.enabled and eligible);
end $$;
revoke all on function public.neo_admin_educational_display_v1(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.neo_admin_educational_display_v1(uuid,boolean) to authenticated;
create function public.neo_public_educational_display_v1(p_id uuid default null)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(v) order by v.name),'[]'::jsonb))
 from (select a.product_id as id,a.display_name as name,'Material educativo digital'::text as category,
 'Material educativo em formato digital. Não inclui substância física. Vitrine informativa, sem compra nesta página.'::text as description
 from neo_review_private.public_educational_display_v1 a join neo_private.shop_products p on p.id=a.product_id
 where a.enabled and p.deleted_at is null and p.active and p.name=a.source_name and p.category=a.source_category and p.description=a.source_description
 and (p_id is null or p.id=p_id) order by a.product_id limit 100) v;
$$;
revoke all on function public.neo_public_educational_display_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.neo_public_educational_display_v1(uuid) to anon,authenticated;
notify pgrst,'reload schema';
