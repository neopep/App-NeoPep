-- Requires catalog-import-selection.candidate.sql.
begin;
create function public.neo_private_catalog_import_image_preview(p_product uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare images jsonb;
begin
 if not exists (
  select 1 from jsonb_array_elements(public.neo_private_catalog_import_selection()) item
  where item->>'product_id'=p_product::text
 ) then
  raise exception 'Produto indisponível para conferência' using errcode='42501';
 end if;
 select c.payload->'images' into images from neo_review_private.catalog_complements c
 where c.product_id=p_product;
 return coalesce(images,'[]'::jsonb);
end $$;
revoke all on function public.neo_private_catalog_import_image_preview(uuid) from public,anon,authenticated,service_role;
commit;
