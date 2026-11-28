-- Candidate: private retention only. Never activate without documented controller approval.
-- No scheduler, no API grant, no deletion during installation.
begin;
set local lock_timeout='5s';
do $$begin
 if exists(select 1 from neo_review_private.documents) then
  raise exception 'Existing documents require a verified creation-date backfill';
 end if;
end $$;
alter table neo_review_private.documents add column created_at timestamptz not null default clock_timestamp();
create table neo_review_private.retention_policy(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 pending_days integer not null default 90 check(pending_days between 1 and 3650),
 closed_days integer not null default 365 check(closed_days between 1 and 3650),
 approval_reference uuid,
 backup_procedure_reference uuid,
 check(not enabled or (approval_reference is not null and backup_procedure_reference is not null))
);
insert into neo_review_private.retention_policy default values;
create table neo_review_private.retention_holds(
 document_id uuid primary key references neo_review_private.documents(id) on delete restrict,
 reference uuid not null,
 created_at timestamptz not null default clock_timestamp()
);
create table neo_review_private.retention_events(
 event_id uuid primary key default gen_random_uuid(),
 document_id uuid not null unique,
 approval_reference uuid not null,
 restore_ledger_reference uuid not null unique,
 purged_at timestamptz not null default clock_timestamp(),
 pdf_versions integer not null check(pdf_versions>=0),
 json_receipts integer not null check(json_receipts>=0),
 findings integer not null check(findings>=0)
);
alter table neo_review_private.retention_policy enable row level security;
alter table neo_review_private.retention_holds enable row level security;
alter table neo_review_private.retention_events enable row level security;
revoke all on neo_review_private.retention_policy,neo_review_private.retention_holds,neo_review_private.retention_events from public,anon,authenticated,service_role;

-- Private operator inventory; no raw content, no human identity.
create function neo_review_private.retention_inventory()
returns table(document_id uuid,version bigint,content_hash text,review_state text,last_activity timestamptz,eligible_at timestamptz,held boolean,eligible boolean)
language sql stable security invoker set search_path=pg_catalog as $$
 with base as (
  select d.id,d.version,d.content_sha256,
   coalesce(h.finding,'pending') as finding,
   greatest(d.created_at,
    (select max(f.recorded_at) from neo_review_private.document_files f where f.document_id=d.id),
    (select max(j.recorded_at) from neo_review_private.json_intakes j where j.document_id=d.id),
    (select max(x.recorded_at) from neo_review_private.history x where x.document_id=d.id)) as activity,
   exists(select 1 from neo_review_private.retention_holds k where k.document_id=d.id) as held,
   p.enabled,
   case when h.finding in ('reviewed','withdrawn') then p.closed_days else p.pending_days end as days
  from neo_review_private.documents d cross join neo_review_private.retention_policy p
  left join lateral(select x.finding from neo_review_private.history x where x.document_id=d.id and x.document_version=d.version and x.content_sha256=d.content_sha256 order by x.id desc limit 1) h on true
  where p.singleton
 )
 select id,version,content_sha256,finding,activity,activity+days*interval '1 day',held,
  enabled and not held and activity+days*interval '1 day'<=statement_timestamp()
 from base
$$;
revoke all on function neo_review_private.retention_inventory() from public,anon,authenticated,service_role;

-- Dormant manual operator routine. No SECURITY DEFINER, no wrapper, no external role.
-- The caller must have independently approved a specific deletion and recorded its ID in
-- a durable restore ledger outside the restorable database BEFORE executing this routine.
-- A UUID reference is not proof of that external approval: operational verification is required.
create function neo_review_private.retention_purge(p_id uuid,p_version bigint,p_hash text,p_approval uuid,p_restore_ledger uuid)
returns uuid language plpgsql volatile security invoker set search_path=pg_catalog as $$
declare target neo_review_private.documents%rowtype; event uuid; f integer; j integer; h integer;
begin
 if p_id is null or p_version is null or p_hash is null or p_approval is null or p_restore_ledger is null then
  raise exception 'Autorização de eliminação incompleta' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(642917127);
 perform pg_advisory_xact_lock(642917128);
 perform 1 from neo_review_private.retention_policy where singleton and enabled for share;
 if not found then raise exception 'Retenção não ativada' using errcode='42501';end if;
 select * into target from neo_review_private.documents where id=p_id for update;
 if not found or target.version is distinct from p_version or target.content_sha256 is distinct from p_hash then
  raise exception 'Documento ou versão alterada' using errcode='22023';
 end if;
 if not exists(select 1 from neo_review_private.retention_inventory() i where i.document_id=p_id and i.eligible) then
  raise exception 'Documento protegido ou prazo ainda não cumprido' using errcode='42501';
 end if;
 delete from neo_review_private.history where document_id=p_id; get diagnostics h=row_count;
 delete from neo_review_private.document_files where document_id=p_id; get diagnostics f=row_count;
 delete from neo_review_private.json_intakes where document_id=p_id; get diagnostics j=row_count;
 delete from neo_review_private.documents where id=p_id;
 insert into neo_review_private.retention_events(document_id,approval_reference,restore_ledger_reference,pdf_versions,json_receipts,findings)
 values(p_id,p_approval,p_restore_ledger,f,j,h) returning event_id into event;
 return event;
end $$;
revoke all on function neo_review_private.retention_purge(uuid,bigint,text,uuid,uuid) from public,anon,authenticated,service_role;
commit;
