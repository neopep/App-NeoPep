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
 perform neo_review_private.assert_catalog_admin_session();
 if p_actor is null or p_actor is distinct from auth.uid() or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>1600000
  or (p_payload - array['price_cents','stock','payment_name','images']) <> '{}'::jsonb
  or jsonb_typeof(p_payload->'price_cents') is distinct from 'number'
  or jsonb_typeof(p_payload->'stock') is distinct from 'number'
  or coalesce(p_payload->>'price_cents','') !~ '^[1-9][0-9]{0,8}$'
  or coalesce(p_payload->>'stock','') !~ '^[0-9]{1,7}$'
  or (p_payload->>'price_cents')::numeric>100000000 or (p_payload->>'stock')::numeric>1000000 then
  raise exception 'Dados complementares inválidos' using errcode='22023';
 end if;
 if p_payload ? 'payment_name' and (jsonb_typeof(p_payload->'payment_name') is distinct from 'string'
  or length(btrim(p_payload->>'payment_name')) not between 2 and 120) then
  raise exception 'Nome de pagamento inválido' using errcode='22023';
 end if;
 if p_payload ? 'images' then
  if jsonb_typeof(p_payload->'images') is distinct from 'array' then
   raise exception 'Galeria inválida' using errcode='22023';
  end if;
  if jsonb_array_length(p_payload->'images')>6 or exists(
   select 1 from jsonb_array_elements(p_payload->'images') image
   where jsonb_typeof(image) is distinct from 'string'
    or length(image#>>'{}') not between 8 and 262144
    or image#>>'{}' !~ '^/9j/[A-Za-z0-9+/]+={0,2}$'
    or length(image#>>'{}')%4<>0
  ) then raise exception 'Galeria inválida' using errcode='22023';end if;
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
-- Verified evidence is provisioned independently. The reviewer only activates
-- evidence scoped to the exact draft and opinion.
create table neo_review_private.catalog_verified_evidence (
 id uuid primary key,
 product_id uuid not null references neo_review_private.catalog_import_drafts(product_id),
 opinion_id bigint not null references neo_review_private.history(id),
 snapshot text not null check(snapshot ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
create table neo_review_private.catalog_authorization_audit (
 id bigint generated always as identity primary key,
 product_id uuid not null,
 evidence_reference uuid not null,
 actor uuid not null,
 action text not null check(action in ('authorize','revoke')),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.catalog_verified_evidence enable row level security;
alter table neo_review_private.catalog_authorization_audit enable row level security;
revoke all on neo_review_private.catalog_verified_evidence,neo_review_private.catalog_authorization_audit
 from public,anon,authenticated,service_role;

create function public.neo_private_manage_catalog_complement(p_actor uuid,p_product uuid,p_evidence uuid,p_enable boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare
 draft neo_review_private.catalog_import_drafts%rowtype;
 evidence neo_review_private.catalog_verified_evidence%rowtype;
begin
 perform neo_review_private.assert_catalog_admin_session();
 if p_actor is null or p_actor is distinct from auth.uid() or public.neo_admin_access() is distinct from true
  or not exists(select 1 from neo_review_private.responsible where singleton and user_id=p_actor) then
  raise exception 'Somente o responsável designado pode alterar a autorização' using errcode='42501';
 end if;
 if p_enable is true then
  select * into draft from neo_review_private.catalog_import_drafts where product_id=p_product;
  select * into evidence from neo_review_private.catalog_verified_evidence
   where id=p_evidence and product_id=p_product and opinion_id=draft.opinion_id and expires_at>clock_timestamp() for share;
  if not found then raise exception 'Evidência verificada indisponível' using errcode='42501';end if;
  perform 1 from neo_review_private.documents where id=draft.document_id and version=draft.document_version
   and content_sha256=draft.receipt_sha256 for update;
  if not found or not exists(select 1 from (
   select id,finding from neo_review_private.history where document_id=draft.document_id order by id desc limit 1
  ) h where h.id=draft.opinion_id and h.finding='reviewed') then
   raise exception 'Parecer vigente obrigatório' using errcode='42501';
  end if;
  insert into neo_review_private.catalog_complement_authorizations values(
   p_product,evidence.opinion_id,evidence.snapshot,evidence.id,evidence.expires_at)
   on conflict(product_id) do nothing;
 elsif p_enable is false then
  delete from neo_review_private.catalog_complement_authorizations
   where product_id=p_product and evidence_reference=p_evidence;
 else
  raise exception 'Ação inválida' using errcode='22023';
 end if;
 if not found then return false;end if;
 insert into neo_review_private.catalog_authorization_audit(product_id,evidence_reference,actor,action)
  values(p_product,p_evidence,p_actor,case when p_enable then 'authorize' else 'revoke' end);
 return true;
end $$;
revoke all on function public.neo_private_manage_catalog_complement(uuid,uuid,uuid,boolean)
 from public,anon,authenticated,service_role;

commit;
