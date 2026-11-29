-- Apply after catalog-import-candidate.sql. Approvals are written by the authorized operator.
begin;
create table neo_review_private.catalog_complement_authorizations (
 product_id uuid primary key references neo_review_private.catalog_import_drafts(product_id),
 opinion_id bigint not null references neo_review_private.history(id),
 snapshot text not null check(snapshot ~ '^[0-9a-f]{64}$'),
 evidence_reference uuid not null,
 expires_at timestamptz not null
);
create table neo_review_private.catalog_complements (
 product_id uuid primary key references neo_review_private.catalog_import_drafts(product_id),
 snapshot text not null,
 evidence_reference uuid not null,
 payload jsonb not null,
 recovered_by uuid,
 recovered_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.catalog_complement_authorizations enable row level security;
alter table neo_review_private.catalog_complements enable row level security;
revoke all on neo_review_private.catalog_complement_authorizations,neo_review_private.catalog_complements
 from public,anon,authenticated,service_role;
create function public.neo_private_recover_catalog_complement(p_actor uuid,p_product uuid,p_source text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare
 draft neo_review_private.catalog_import_drafts%rowtype;
 approval neo_review_private.catalog_complement_authorizations%rowtype;
 digest text;
begin
 perform neo_review_private.assert_review_session();
 if p_actor is null or p_actor is distinct from auth.uid() or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>4096
  or (p_payload - array['price_cents','stock']) <> '{}'::jsonb
  or jsonb_typeof(p_payload->'price_cents') is distinct from 'number'
  or jsonb_typeof(p_payload->'stock') is distinct from 'number'
  or coalesce(p_payload->>'price_cents','') !~ '^[1-9][0-9]{0,8}$'
  or coalesce(p_payload->>'stock','') !~ '^[0-9]{1,7}$'
  or (p_payload->>'price_cents')::numeric>100000000 or (p_payload->>'stock')::numeric>1000000 then
  raise exception 'Dados complementares inválidos' using errcode='22023';
 end if;
 select * into draft from neo_review_private.catalog_import_drafts where product_id=p_product;
 if not found or draft.source_sha256 is distinct from p_source then
  raise exception 'Backup ou rascunho indisponível' using errcode='22023';
 end if;
 perform 1 from neo_review_private.documents where id=draft.document_id and version=draft.document_version
  and content_sha256=draft.receipt_sha256 for update;
 if not found or not exists(select 1 from (
   select * from neo_review_private.history where document_id=draft.document_id order by id desc limit 1
  ) h where h.id=draft.opinion_id and h.finding='reviewed') then
  raise exception 'Parecer vigente obrigatório' using errcode='42501';
 end if;
 digest:=encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
 select * into approval from neo_review_private.catalog_complement_authorizations
  where product_id=p_product and opinion_id=draft.opinion_id and snapshot=digest
   and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Valores sem autorização individual' using errcode='42501';end if;
 insert into neo_review_private.catalog_complements(product_id,snapshot,evidence_reference,payload,recovered_by)
  values(p_product,digest,approval.evidence_reference,p_payload,p_actor) on conflict do nothing;
 if found then return true;end if;
 if exists(select 1 from neo_review_private.catalog_complements where product_id=p_product and snapshot=digest) then
  return false;
 end if;
 raise exception 'Rascunho complementar já existe' using errcode='22023';
end $$;
revoke all on function public.neo_private_recover_catalog_complement(uuid,uuid,text,jsonb)
 from public,anon,authenticated,service_role;
commit;
