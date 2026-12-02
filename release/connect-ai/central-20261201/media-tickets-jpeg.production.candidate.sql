-- CANDIDATE: Production WhatsApp JPEG media tickets, gate OFF. No storage writes, public routes or sending.
-- Based on published Production 81ae188 and SQL writer ee655cd06f56c0995be209b434dd33df.
begin;
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or (select drafts_enabled from neo_private.connect_ai_environment) is distinct from true
 or md5(pg_get_functiondef('public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)'::regprocedure)) is distinct from 'ee655cd06f56c0995be209b434dd33df'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or to_regclass('neo_private.connect_ai_media_tickets') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name='media_enabled')
 then raise exception 'production_media_base_changed';end if;
 if not exists(select 1 from storage.buckets where id='neo-campaign-images' and not public) then raise exception 'private_storage_required';end if;
 if not exists(select 1 from pg_attribute where attrelid=to_regclass('storage.objects')
  and attname='version' and attnum>0 and not attisdropped) then raise exception 'storage_version_unavailable';end if;
end $guard$;
alter table neo_private.connect_ai_environment
 add column media_enabled boolean not null default false,
 add column media_originals_enabled boolean not null default false;
create table neo_private.connect_ai_media_tickets(
 id uuid primary key,connection_id uuid not null references neo_private.connect_ai_connections(id) on delete cascade,
 owner_id uuid not null,channel text not null check(channel='whatsapp'),campaign_id uuid not null,
 publication_id uuid not null,block_id uuid not null,revision integer not null check(revision>=0),
 mime text not null check(mime in ('image/jpeg','application/pdf','video/mp4')),size_bytes integer not null,
 filename text not null check(length(filename) between 1 and 160),
 state text not null default 'issued' check(state in ('issued','uploading','stored','uncertain')),
 lease_id uuid,lease_until timestamptz,sha256 text check(sha256 ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null default now()+interval '24 hours',
 created_at timestamptz not null default now(),
 check((mime='image/jpeg' and size_bytes between 1 and 1048576) or (mime<>'image/jpeg' and size_bytes between 8 and 5242880))
);
alter table neo_private.connect_ai_media_tickets add column if not exists storage_version text;
alter table neo_private.connect_ai_media_tickets enable row level security;
revoke all on neo_private.connect_ai_media_tickets from public,anon,authenticated,neo_connect_ai_broker;
create or replace function neo_private.connect_ai_media_ticket(p_connection uuid,p_owner uuid,p_ticket uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare t neo_private.connect_ai_media_tickets; ch text; cid uuid; pid uuid; bid uuid; rev integer; mt text; sz integer; fn text; bucket text; path text; digest text; object_version text;
 parent neo_private.campaign_central_groups; pub neo_private.campaign_central_publications; latest integer; originals_allowed boolean;
begin
 -- Independent media gate; no dependency on unpublished job RPCs.
 select media_originals_enabled into originals_allowed from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and media_enabled for share;
 if not found then raise exception 'media_disabled' using errcode='42501';end if;
 if p_connection is null or p_owner is null or p_ticket is null then raise exception 'forbidden' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 join neo_private.admin_members a on a.user_id=c.owner_id
 where c.id=p_connection and c.owner_id=p_owner and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read','campaigns:drafts']::text[] for share of c,s,a;
 if not found then raise exception 'forbidden' using errcode='42501';end if;
 if p_action is null or p_action not in ('issue','inspect','claim','observe','finish') or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'invalid_ticket' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('connect-ai-media:'||p_ticket::text,0));
 if p_action='issue' then
  ch:=p_data->>'channel';cid:=(p_data->>'campaignId')::uuid;pid:=(p_data->>'publicationId')::uuid;bid:=(p_data->>'blockId')::uuid;rev:=(p_data->>'revision')::integer;mt:=p_data->>'mime';sz:=(p_data->>'size')::integer;fn:=p_data->>'name';
  if ch is distinct from 'whatsapp' or cid is null or pid is null or bid is null or rev is null or rev<0 or (mt is distinct from 'image/jpeg' and (not originals_allowed or mt is null or mt not in ('application/pdf','video/mp4')
   or sz not between 8 and 5242880 or length(btrim(fn))>120 or fn ~ '[:*?"<>|]'
   or lower(fn) not like case when mt='application/pdf' then '%.pdf' else '%.mp4' end))
   or sz is null or (mt='image/jpeg' and sz not between 1 and 1048576) or fn is null or length(btrim(fn)) not between 1 and 160 or fn ~ '[/\\]' or fn ~ '[[:cntrl:]]' then raise exception 'invalid_ticket' using errcode='22023';end if;
  -- Validate native parent/revision before creating a ticket. Revalidated below for every action.
  perform pg_advisory_xact_lock(hashtextextended('connect-ai-media-owner:'||p_connection::text,0));
  select * into t from neo_private.connect_ai_media_tickets where id=p_ticket;
  if found then
   if row(t.connection_id,t.owner_id,t.channel,t.campaign_id,t.publication_id,t.block_id,t.revision,t.mime,t.size_bytes,t.filename) is distinct from row(p_connection,p_owner,ch,cid,pid,bid,rev,mt,sz,fn) then raise exception 'ticket_conflict' using errcode='23505';end if;
  else
   if (select count(*) from neo_private.connect_ai_media_tickets where connection_id=p_connection and expires_at>clock_timestamp())>=120 then raise exception 'ticket_limit' using errcode='55000';end if;
   insert into neo_private.connect_ai_media_tickets(id,connection_id,owner_id,channel,campaign_id,publication_id,block_id,revision,mime,size_bytes,filename) values(p_ticket,p_connection,p_owner,ch,cid,pid,bid,rev,mt,sz,fn) returning * into t;
  end if;
 else
  select * into t from neo_private.connect_ai_media_tickets where id=p_ticket and connection_id=p_connection and owner_id=p_owner;
  if not found then raise exception 'forbidden' using errcode='42501';end if;
 end if;
 -- Revalidate the native target and revision for every ticket action, including finish and reuse.
 select * into parent from neo_private.campaign_central_groups where campaign_id=t.campaign_id and owner_id=p_owner for share;
 if not found or parent.deleted_at is not null or parent.archived_at is not null or parent.paused_at is not null then raise exception 'draft_locked' using errcode='55000';end if;
 select * into pub from neo_private.campaign_central_publications where id=t.publication_id for share;
 if found then
  if pub.campaign_id is distinct from parent.campaign_id or pub.deleted_at is not null or t.revision<1
   or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series where source_publication=pub.id)
   or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.editor_id)
  then raise exception 'draft_locked' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.editor_id,0));
  select max(v.revision) into latest from neo_private.campaign_editor_versions v where v.editor_id=pub.editor_id and v.owner_id=p_owner and v.channel='whatsapp';
  if latest is distinct from t.revision then raise exception 'revision_conflict' using errcode='40001';end if;
 elsif t.revision<>0 then raise exception 'revision_conflict' using errcode='40001';
 end if;
 if t.state='uploading' and t.lease_until<=clock_timestamp() then
  update neo_private.connect_ai_media_tickets set state='uncertain',lease_id=null,lease_until=null where id=p_ticket returning * into t;
 end if;
 if t.expires_at<=clock_timestamp() then raise exception 'ticket_expired' using errcode='55000';end if;
 if t.mime<>'image/jpeg' and (not originals_allowed or
    to_regprocedure('neo_private.campaign_original_valid(uuid,jsonb)') is null or
    not exists(select 1 from storage.buckets where id='neo-campaign-originals' and not public))
 then raise exception 'originals_unavailable' using errcode='55000';end if;
 bucket:=case when t.mime='image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end;
 path:=t.owner_id::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' else '.mp4' end;
 if p_action='claim' then
  if t.state<>'issued' then raise exception 'ticket_not_available' using errcode='55000';end if;
  update neo_private.connect_ai_media_tickets set state='uploading',lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes' where id=p_ticket returning * into t;
 elsif p_action='observe' then
  if t.state<>'uploading' or t.lease_id is distinct from (p_data->>'leaseId')::uuid or t.lease_until<=clock_timestamp() then raise exception 'invalid_lease' using errcode='55000';end if;
  select o.version::text into object_version from storage.objects o
   where o.bucket_id=bucket and o.name=path and o.metadata->>'size'=t.size_bytes::text and o.metadata->>'mimetype'=t.mime for share;
  if nullif(object_version,'') is null then raise exception 'object_not_confirmed' using errcode='55000';end if;
 elsif p_action='finish' then
  if t.state<>'uploading' or t.lease_id is distinct from (p_data->>'leaseId')::uuid or t.lease_until<=clock_timestamp() then raise exception 'invalid_lease' using errcode='55000';end if;
  digest:=p_data->>'sha256';
  if p_data->>'state'='stored' then
   select o.version::text into object_version from storage.objects o
   where o.bucket_id=bucket and o.name=path and o.metadata->>'size'=t.size_bytes::text and o.metadata->>'mimetype'=t.mime for share;
   if digest is null or digest !~ '^[a-f0-9]{64}$' or nullif(object_version,'') is null or object_version is distinct from p_data->>'storageVersion' then raise exception 'object_not_confirmed' using errcode='55000';end if;
   update neo_private.connect_ai_media_tickets set state='stored',sha256=digest,storage_version=object_version,lease_id=null,lease_until=null where id=p_ticket returning * into t;
  elsif p_data->>'state'='uncertain' then
   update neo_private.connect_ai_media_tickets set state='uncertain',lease_id=null,lease_until=null where id=p_ticket returning * into t;
  else raise exception 'invalid_result' using errcode='22023';end if;
 end if;
 if t.state='stored' then
  -- A replaced or deleted object cannot be inspected/reused as a valid stored ticket.
  if nullif(t.storage_version,'') is null or not exists(select 1 from storage.objects o where o.bucket_id=bucket and o.name=path and o.version::text=t.storage_version and o.metadata->>'size'=t.size_bytes::text and o.metadata->>'mimetype'=t.mime) then raise exception 'object_version_changed' using errcode='55000';end if;
 end if;
 return jsonb_build_object('storageVersion',case when p_action='observe' then object_version when t.state='stored' then t.storage_version else null end,'ticketId',t.id,'connectionId',t.connection_id,'ownerId',t.owner_id,'channel',t.channel,'campaignId',t.campaign_id,'publicationId',t.publication_id,'blockId',t.block_id,'requestId',t.id,'revision',t.revision,'mime',t.mime,'size',t.size_bytes,'name',t.filename,'bucket',bucket,'path',path,'blockType',case when t.mime='image/jpeg' then 'image' else 'file' end,'state',t.state,'sha256',t.sha256,'expiresAt',t.expires_at,'leaseId',case when p_action='claim' then t.lease_id else null end);
end $$;
revoke all on function neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb) to neo_connect_ai_broker;
do $verify$ begin
 if (select media_enabled or media_originals_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','execute')
 or has_function_privilege('authenticated','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','execute')
 or not has_function_privilege('neo_connect_ai_broker','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','execute')
 or has_table_privilege('neo_connect_ai_broker','neo_private.connect_ai_media_tickets','insert')
 or not (select relrowsecurity from pg_class where oid='neo_private.connect_ai_media_tickets'::regclass) then raise exception 'media_privilege_check_failed';end if;
 begin
  perform neo_private.connect_ai_media_ticket(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'inspect','{}'::jsonb);
  raise exception 'disabled_gate_was_bypassed';
 exception when insufficient_privilege then null;
 end;
end $verify$;
commit;
