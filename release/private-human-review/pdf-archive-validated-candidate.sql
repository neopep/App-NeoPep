-- CANDIDATE ONLY: do not install or grant before dedicated host, backup and scanner homologation.
-- Reports are assertions from a trusted server, NOT proof when supplied by an untrusted client.
-- No grants to any external role, including service_role, are made here.
begin;
set local lock_timeout='5s';
create table neo_review_private.pdf_archive_requests(
 request_id uuid primary key,
 document_id uuid not null references neo_review_private.documents(id) on delete cascade,
 actor uuid references auth.users(id) on delete set null,
 target_id uuid,
 expected_version bigint not null,
 archived_version bigint not null,
 content_sha256 text not null check(content_sha256 ~ '^[a-f0-9]{64}$'),
 title text not null,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.pdf_archive_requests enable row level security;
revoke all on neo_review_private.pdf_archive_requests from public,anon,authenticated,service_role;

create function neo_review_private.archive_validated_pdf(
 p_actor uuid,p_session uuid,p_request uuid,p_id uuid,p_expected bigint,p_title text,
 p_base64 text,p_structure jsonb,p_scan jsonb
) returns jsonb language plpgsql volatile security definer set search_path=pg_catalog as $$
declare
 bytes bytea; digest text; receipt jsonb; previous neo_review_private.pdf_archive_requests%rowtype;
 old_claims text:=current_setting('request.jwt.claims',true);
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 assigned uuid;
begin
 if p_actor is null or p_session is null or p_request is null or p_expected is null
 or p_expected<0 or (p_id is null and p_expected<>0) or (p_id is not null and p_expected=0) then
  raise exception 'Solicitação inválida' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(642917127);
 perform 1 from auth.sessions s where s.id=p_session and s.user_id=p_actor
  and (s.not_after is null or s.not_after>clock_timestamp()) for share;
 if not found then raise exception 'Sessão inválida' using errcode='42501';end if;
 perform neo_review_private.assert_review_member(p_actor);
 perform pg_advisory_xact_lock(642917128);
 perform 1 from neo_review_private.retention_policy where singleton
  and approval_reference is not null and backup_procedure_reference is not null for share;
 if not found then raise exception 'Retenção e recuperação não aprovadas' using errcode='42501';end if;
 select user_id into assigned from neo_review_private.responsible where singleton for share;
 perform neo_review_private.assert_review_member(assigned);
 if p_title is null or length(btrim(p_title)) not between 1 and 120
 or p_base64 is null or length(p_base64) not between 12 and 2796204
 or p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
  raise exception 'Arquivo ou título inválido' using errcode='22023';
 end if;
 bytes:=decode(p_base64,'base64');
 if octet_length(bytes) not between 8 and 2097152 or substring(bytes from 1 for 5)<>decode('255044462d','hex') then
  raise exception 'PDF inválido' using errcode='22023';
 end if;
 digest:=encode(sha256(bytes),'hex');
 if jsonb_typeof(p_structure) is distinct from 'object'
 or p_structure->'ok' is distinct from 'true'::jsonb
 or p_structure->>'profile' is distinct from 'private-review-pdf-preflight-v1'
 or p_structure->>'sha256' is distinct from digest
 or p_structure->'bytes' is distinct from to_jsonb(octet_length(bytes))
 or jsonb_typeof(p_structure->'pages') is distinct from 'number'
 or coalesce(p_structure->>'pages','') !~ '^([1-9][0-9]?|100)$'
 or jsonb_typeof(p_scan) is distinct from 'object'
 or p_scan->>'profile' is distinct from 'private-review-malware-v1'
 or p_scan->'clean' is distinct from 'true'::jsonb
 or p_scan->'signatures_current' is distinct from 'true'::jsonb
 or p_scan->>'sha256' is distinct from digest then
  raise exception 'Análise inválida ou incompatível com os bytes' using errcode='22023';
 end if;
 select * into previous from neo_review_private.pdf_archive_requests where request_id=p_request;
 if found then
  if previous.actor is distinct from p_actor or previous.target_id is distinct from p_id
   or previous.expected_version is distinct from p_expected or previous.content_sha256 is distinct from digest
   or previous.title is distinct from btrim(p_title) then
    raise exception 'Identificador de operação já utilizado' using errcode='22023';
  end if;
  return jsonb_build_object('id',previous.document_id,'version',previous.archived_version::text,'hash',digest);
 end if;
 -- A PDF replacement must refer to an existing PDF version, never a JSON receipt.
 if p_id is not null and (exists(select 1 from neo_review_private.json_intakes where document_id=p_id)
  or not exists(select 1 from neo_review_private.document_files where document_id=p_id and version=p_expected)) then
  raise exception 'Documento PDF ou versão indisponível' using errcode='22023';
 end if;
 -- Reuse the existing, still-dormant archive function with an explicit verified identity.
 -- Both settings are scoped to this transaction and restored before returning.
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'session_id',p_session,'role','authenticated')::text,true);
 receipt:=neo_review_private.archive_pdf(p_id,p_expected,p_title,p_base64);
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 if receipt->>'hash' is distinct from digest then raise exception 'Integridade do recibo inválida';end if;
 insert into neo_review_private.pdf_archive_requests(request_id,document_id,actor,target_id,expected_version,archived_version,content_sha256,title)
 values(p_request,(receipt->>'id')::uuid,p_actor,p_id,p_expected,(receipt->>'version')::bigint,digest,btrim(p_title));
 return receipt;
end $$;
revoke all on function neo_review_private.archive_validated_pdf(uuid,uuid,uuid,uuid,bigint,text,text,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.neo_private_review_archive_validated_pdf(
 p_actor uuid,p_session uuid,p_request uuid,p_id uuid,p_expected bigint,p_title text,p_base64 text,p_structure jsonb,p_scan jsonb
) returns jsonb language sql volatile security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.archive_validated_pdf(p_actor,p_session,p_request,p_id,p_expected,p_title,p_base64,p_structure,p_scan);
end;
revoke all on function public.neo_private_review_archive_validated_pdf(uuid,uuid,uuid,uuid,bigint,text,text,jsonb,jsonb) from public,anon,authenticated,service_role;
commit;
