-- Private document-review candidate. Not a public-catalog authorization mechanism.
-- Test only with synthetic documents. No connection to products, checkout or Storage.
begin;
create schema neo_review_private;
revoke all on schema neo_review_private from public, anon, authenticated, service_role;
create table neo_review_private.responsible (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null references auth.users(id) on delete cascade,
 assigned_at timestamptz not null default now()
);
create table neo_review_private.documents (
 id uuid primary key default gen_random_uuid(),
 submitted_by uuid references auth.users(id) on delete set null,
 title text not null check(length(btrim(title)) between 1 and 120),
 content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 version bigint not null default 1 check(version>0)
);
create table neo_review_private.history (
 id bigint generated always as identity primary key,
 document_id uuid not null references neo_review_private.documents(id),
 document_version bigint not null,
 content_sha256 text not null,
 reviewer uuid references auth.users(id) on delete set null,
 finding text not null check(finding in ('reviewed','needs_changes','withdrawn')),
 opinion text not null check(length(btrim(opinion)) between 1 and 4000),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table neo_review_private.responsible enable row level security;
alter table neo_review_private.documents enable row level security;
alter table neo_review_private.history enable row level security;
revoke all on all tables in schema neo_review_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema neo_review_private from public, anon, authenticated, service_role;

-- Only the trusted database operator provisions the reviewer in this candidate.
-- No self-assignment or permission escalation via a client.
create function neo_review_private.record_finding(p_id uuid,p_version bigint,p_hash text,p_finding text,p_opinion text)
returns bigint language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); reviewer_id uuid; d neo_review_private.documents%rowtype; result_id bigint;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 select user_id into reviewer_id from neo_review_private.responsible where singleton for share;
 if reviewer_id is distinct from actor then
  raise exception 'Somente o responsável designado pode registrar parecer' using errcode='42501';
 end if;
 select * into d from neo_review_private.documents where id=p_id for update;
 if not found or p_version is distinct from d.version or p_hash is distinct from d.content_sha256 then
  raise exception 'Documento ou versão não corresponde' using errcode='22023';
 end if;
 insert into neo_review_private.history(document_id,document_version,content_sha256,reviewer,finding,opinion)
 values(d.id,d.version,d.content_sha256,actor,p_finding,p_opinion) returning id into result_id;
 return result_id;
end $$;
revoke all on function neo_review_private.record_finding(uuid,bigint,text,text,text) from public,anon,authenticated,service_role;
-- Deliberately no exposed RPC or release flag. Findings never grant commercial rights.
commit;
