-- Apply after catalog-promote-draft.candidate.sql.
begin;
create function public.neo_private_catalog_import_selection()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform neo_review_private.assert_review_session();
 perform 1 from neo_private.admin_members where user_id=auth.uid() for share;
 if not found or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(rows)),'[]'::jsonb) from (
  select d.product_id,d.name,d.category,(c.payload->>'price_cents')::int as price_cents,
   case when jsonb_typeof(c.payload->'images')='array' then jsonb_array_length(c.payload->'images') else 0 end as image_count
  from neo_review_private.catalog_import_drafts d
  join neo_review_private.documents doc on doc.id=d.document_id and doc.version=d.document_version and doc.content_sha256=d.receipt_sha256
  join lateral (select id,finding from neo_review_private.history where document_id=d.document_id order by id desc limit 1) h
   on h.id=d.opinion_id and h.finding='reviewed'
  join neo_review_private.catalog_import_authorizations a on a.product_id=d.product_id and a.document_id=d.document_id
   and a.opinion_id=d.opinion_id and a.evidence_reference=d.evidence_reference and a.expires_at>statement_timestamp()
  join neo_review_private.catalog_complements c on c.product_id=d.product_id
  join neo_review_private.catalog_complement_authorizations ca on ca.product_id=d.product_id and ca.opinion_id=d.opinion_id
   and ca.snapshot=c.snapshot and ca.evidence_reference=c.evidence_reference and ca.expires_at>statement_timestamp()
  where not exists(select 1 from neo_private.shop_products p where p.id=d.product_id)
  order by d.imported_at desc,d.product_id limit 100
 ) rows);
end $$;
revoke all on function public.neo_private_catalog_import_selection() from public,anon,authenticated,service_role;
commit;
