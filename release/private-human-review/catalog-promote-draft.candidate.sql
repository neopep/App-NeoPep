-- Requires catalog-import, catalog-complements and the review session guard.
begin;
create function public.neo_private_promote_catalog_draft(p_product uuid,p_photos text[] default array[]::text[])
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 draft neo_review_private.catalog_import_drafts%rowtype;
 fields jsonb;
 opinion bigint;
 result jsonb;
begin
 perform neo_review_private.assert_review_session();
 perform 1 from neo_private.admin_members where user_id=auth.uid() for share;
 if not found or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select * into draft from neo_review_private.catalog_import_drafts where product_id=p_product;
 if not found then raise exception 'Rascunho não encontrado' using errcode='22023';end if;
 perform 1 from neo_review_private.documents where id=draft.document_id and version=draft.document_version
  and content_sha256=draft.receipt_sha256 for update;
 if not found then raise exception 'Versão do comprovante alterada' using errcode='42501';end if;
 select case when finding='reviewed' then id end into opinion
 from neo_review_private.history where document_id=draft.document_id order by id desc limit 1;
 if opinion is distinct from draft.opinion_id then raise exception 'Parecer vigente obrigatório' using errcode='42501';end if;
 perform 1 from neo_review_private.catalog_import_authorizations
 where document_id=draft.document_id and opinion_id=opinion and product_id=p_product
  and evidence_reference=draft.evidence_reference and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Autorização individual vigente obrigatória' using errcode='42501';end if;
 select c.payload into fields from neo_review_private.catalog_complements c
 join neo_review_private.catalog_complement_authorizations a using(product_id)
 where c.product_id=p_product and a.opinion_id=opinion and a.snapshot=c.snapshot
  and a.evidence_reference=c.evidence_reference and a.expires_at>clock_timestamp() for share of a,c;
 if not found then raise exception 'Recupere os valores autorizados antes de importar' using errcode='42501';end if;
 perform pg_advisory_xact_lock(642917200);
 if exists(select 1 from neo_private.shop_products where id=p_product) then
  return jsonb_build_object('status','skipped','id',p_product);
 end if;
 if p_photos is null or cardinality(p_photos)<>coalesce(jsonb_array_length(fields->'images'),0)
  or cardinality(p_photos)>6 or cardinality(p_photos)<>(select count(distinct path) from unnest(p_photos) as requested(path))
  or exists(select 1 from unnest(p_photos) as requested(path) where not exists(
   select 1 from neo_private.shop_photos f join storage.objects o
    on o.bucket_id='neo-shop-products' and o.name=f.path
   where f.path=requested.path and f.user_id=auth.uid() and f.created_at>clock_timestamp()-interval '1 hour'
  )) then raise exception 'Imagens autorizadas indisponíveis para importação' using errcode='22023';end if;
 result:=public.neo_shop('product',jsonb_build_object('id',p_product,'name',draft.name,
  'description',draft.description,'category',draft.category,'payment_name',coalesce(fields->>'payment_name','Produto'),
  'price_cents',(fields->>'price_cents')::integer,'stock',0,'active',false,'featured',false,
  'photo_path',p_photos[1],'photo_paths',to_jsonb(p_photos)));
 if result->>'id' is distinct from p_product::text or not exists (
  select 1 from neo_private.shop_products where id=p_product and not active and stock=0 and deleted_at is null and photo_paths=p_photos
 ) then raise exception 'Importação não confirmada';end if;
 return jsonb_build_object('status','imported','id',p_product);
end $$;
revoke all on function public.neo_private_promote_catalog_draft(uuid,text[]) from public,anon,authenticated,service_role;
commit;
