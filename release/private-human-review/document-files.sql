-- Private immutable PDF evidence. Independent from any product or delivery system.
begin;
create table neo_review_private.document_files (
 document_id uuid not null references neo_review_private.documents(id),
 version bigint not null check(version>0),
 content_sha256 text not null,
 pdf bytea not null check(octet_length(pdf) between 8 and 2097152),
 recorded_by uuid references auth.users(id) on delete set null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(document_id,version),
 check(content_sha256=encode(sha256(pdf),'hex')),
 check(substring(pdf from 1 for 5)=decode('255044462d','hex'))
);
alter table neo_review_private.document_files enable row level security;
revoke all on neo_review_private.document_files from public,anon,authenticated,service_role;
create function neo_review_private.archive_pdf(p_id uuid,p_expected bigint,p_title text,p_base64 text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); bytes bytea; digest text; d neo_review_private.documents%rowtype;
begin
 if actor is null or public.neo_admin_access() is distinct from true then
  raise exception 'Acesso administrativo obrigatório' using errcode='42501';
 end if;
 if p_title is null or length(btrim(p_title)) not between 1 and 120 or
  p_base64 is null or length(p_base64) not between 12 and 2796204 or
  p_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
  raise exception 'Arquivo ou título inválido' using errcode='22023';
 end if;
 bytes:=decode(p_base64,'base64');
 if octet_length(bytes) not between 8 and 2097152 or substring(bytes from 1 for 5)<>decode('255044462d','hex') then
  raise exception 'PDF inválido ou acima de 2 MiB' using errcode='22023';
 end if;
 digest:=encode(sha256(bytes),'hex');
 -- Serialize capacity checks and archive writes within the isolated module.
 perform pg_advisory_xact_lock(642917128);
 if p_id is null then
  if p_expected is distinct from 0::bigint then raise exception 'Versão inválida' using errcode='22023';end if;
  if (select count(*) from neo_review_private.documents)>=100 then raise exception 'Limite de 100 documentos privados atingido' using errcode='22023';end if;
  insert into neo_review_private.documents(submitted_by,title,content_sha256) values(actor,btrim(p_title),digest) returning * into d;
 else
  select * into d from neo_review_private.documents where id=p_id for update;
  if not found or p_expected is distinct from d.version then raise exception 'Versão alterada; consulte novamente' using errcode='22023';end if;
  if d.content_sha256=digest and d.title=btrim(p_title) and exists(select 1 from neo_review_private.document_files where document_id=d.id and version=d.version) then
   return jsonb_build_object('id',d.id,'version',d.version::text,'hash',digest);
  end if;
  update neo_review_private.documents set version=version+1,content_sha256=digest,title=btrim(p_title) where id=d.id returning * into d;
 end if;
 if (select count(*) from neo_review_private.document_files)>=500 or (select coalesce(sum(octet_length(pdf)),0) from neo_review_private.document_files)+octet_length(bytes)>104857600 then
  raise exception 'Capacidade do arquivo privado atingida' using errcode='22023';
 end if;
 insert into neo_review_private.document_files(document_id,version,content_sha256,pdf,recorded_by) values(d.id,d.version,digest,bytes,actor);
 return jsonb_build_object('id',d.id,'version',d.version::text,'hash',digest);
end $$;
create function neo_review_private.read_pdf(p_id uuid,p_version bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); f neo_review_private.document_files%rowtype;
begin
 if actor is null or public.neo_admin_access() is distinct from true then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 select * into f from neo_review_private.document_files where document_id=p_id and version=p_version;
 if not found then raise exception 'Arquivo não arquivado' using errcode='22023';end if;
 return jsonb_build_object('id',f.document_id,'version',f.version::text,'hash',f.content_sha256,'base64',replace(encode(f.pdf,'base64'),chr(10),''));
end $$;
revoke all on function neo_review_private.archive_pdf(uuid,bigint,text,text),neo_review_private.read_pdf(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function neo_review_private.archive_pdf(uuid,bigint,text,text),neo_review_private.read_pdf(uuid,bigint) to authenticated;
create function public.neo_private_review_archive_pdf(p_id uuid,p_expected bigint,p_title text,p_base64 text)
returns jsonb language sql security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.archive_pdf(p_id,p_expected,p_title,p_base64);
end;
create function public.neo_private_review_read_pdf(p_id uuid,p_version bigint)
returns jsonb language sql stable security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.read_pdf(p_id,p_version);
end;
revoke all on function public.neo_private_review_archive_pdf(uuid,bigint,text,text),public.neo_private_review_read_pdf(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.neo_private_review_archive_pdf(uuid,bigint,text,text),public.neo_private_review_read_pdf(uuid,bigint) to authenticated;
commit;
