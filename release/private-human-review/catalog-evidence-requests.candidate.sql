-- Private documentary requests only. No commercial catalog writes or authorization grants.
create table neo_review_private.catalog_evidence_requests_v1 (
 id bigint generated always as identity primary key,
 document_id uuid not null references neo_review_private.documents(id),
 opinion_id bigint not null references neo_review_private.history(id),
 product_id uuid not null,
 documentary_reference text not null check(char_length(documentary_reference) between 3 and 180),
 submitted_by uuid not null,
 submitted_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.catalog_evidence_requests_v1 enable row level security;
revoke all on neo_review_private.catalog_evidence_requests_v1 from public,anon,authenticated,service_role;
create function public.neo_private_catalog_evidence_request_v1(p_document uuid,p_product uuid,p_reference text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d neo_review_private.documents%rowtype; h neo_review_private.history%rowtype; receipt jsonb; receipt_hash text; req bigint;
begin
 perform neo_review_private.assert_catalog_admin_session();
 if auth.uid() is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select * into d from neo_review_private.documents where id=p_document for update;
 if not found then raise exception 'Documento indisponível' using errcode='22023'; end if;
 select j.receipt,j.receipt_sha256 into receipt,receipt_hash from neo_review_private.json_intakes j where j.document_id=d.id;
 if not found or d.version<>1 or d.content_sha256 is distinct from receipt_hash or receipt_hash is distinct from encode(sha256(convert_to(receipt::text,'UTF8')),'hex')
 or not exists(select 1 from jsonb_array_elements(receipt) r where r->>'id'=p_product::text) then
  raise exception 'Comprovante incompatível' using errcode='22023';
 end if;
 select * into h from neo_review_private.history where document_id=d.id order by id desc limit 1;
 if not found or h.finding<>'reviewed' or h.document_version<>d.version or h.content_sha256 is distinct from receipt_hash then
  raise exception 'Parecer vigente obrigatório' using errcode='42501';
 end if;
 select id into req from neo_review_private.catalog_evidence_requests_v1 where document_id=d.id and opinion_id=h.id and product_id=p_product order by id desc limit 1;
 if p_reference is not null then
  if char_length(btrim(p_reference)) not between 3 and 180 or p_reference ~ '[[:cntrl:]]' then raise exception 'Referência inválida' using errcode='22023'; end if;
  if not exists(select 1 from neo_review_private.catalog_evidence_requests_v1 where id=req and documentary_reference=btrim(p_reference)) then
   insert into neo_review_private.catalog_evidence_requests_v1(document_id,opinion_id,product_id,documentary_reference,submitted_by)
    values(d.id,h.id,p_product,btrim(p_reference),auth.uid()) returning id into req;
  end if;
 end if;
 return jsonb_build_object('registered',req is not null,'authorized',exists(select 1 from neo_review_private.catalog_import_authorizations a
  where a.document_id=d.id and a.opinion_id=h.id and a.product_id=p_product and a.expires_at>clock_timestamp()));
end $$;
revoke all on function public.neo_private_catalog_evidence_request_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_catalog_evidence_request_v1(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
