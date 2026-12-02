-- Candidate only. Uses the same Central save operation and revisions as the editor.
begin;
do $guard$
begin
 if not exists(select 1 from neo_private.connect_ai_environment
   where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and not media_enabled)
 or to_regprocedure('neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)') is null
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 then raise exception 'connect_ai_jpeg_base_changed'; end if;
end $guard$;

create table neo_private.connect_ai_jpeg_draft_receipts(
 request_id uuid primary key, owner_id uuid not null, connection_id uuid not null, publication_id uuid not null,
 request_hash bytea not null, revision integer not null check(revision>0)
);
alter table neo_private.connect_ai_jpeg_draft_receipts enable row level security;
revoke all on neo_private.connect_ai_jpeg_draft_receipts from public,anon,authenticated,neo_connect_ai_broker;

create function public.neo_connect_ai_jpeg_draft_v1(p_connection_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 parent neo_private.campaign_central_groups;
 pub neo_private.campaign_central_publications;
 previous neo_private.campaign_editor_versions;
 replay neo_private.connect_ai_jpeg_draft_receipts;
 request_key uuid; publication uuid; expected_revision integer; input_hash bytea;
 draft jsonb; block jsonb; old_block jsonb; native_blocks jsonb:='[]'::jsonb;
 block_ids uuid[]:='{}'; ticket_ids uuid[]:='{}'; block_key uuid; ticket_key uuid;
 source_path text; source_name text; reference_id uuid; catalog jsonb; material jsonb; originals_allowed boolean; result jsonb;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
  or not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 select media_originals_enabled into originals_allowed from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and media_enabled for share;
 if not found then raise exception 'connect_ai_media_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now()
  and s.expires_at>now() and c.scopes @> array['campaigns:read','campaigns:drafts']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_drafts_scope_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object'
  or (p_data-array['campaign_id','publication_id','request_id','revision','draft'])<>'{}'::jsonb
  or octet_length(p_data::text)>16000 then raise exception 'invalid_draft' using errcode='22023';end if;
 request_key:=(p_data->>'request_id')::uuid;
 publication:=(p_data->>'publication_id')::uuid;
 expected_revision:=(p_data->>'revision')::integer;
 draft:=p_data->'draft';
 if request_key is null or publication is null or expected_revision is null or expected_revision<0
  or jsonb_typeof(draft) is distinct from 'object' or jsonb_typeof(draft->'blocks') is distinct from 'array'
  or jsonb_typeof(draft->'title') is distinct from 'string' or length(btrim(draft->>'title')) not between 1 and 120 then
  raise exception 'invalid_draft' using errcode='22023';end if;
 if jsonb_array_length(draft->'blocks') not between 1 and 32 then raise exception 'invalid_draft' using errcode='22023';end if;
 input_hash:=sha256(convert_to(p_data::text,'UTF8'));
 select * into parent from neo_private.campaign_central_groups where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor for update;
 if not found or parent.deleted_at is not null or parent.archived_at is not null or parent.paused_at is not null then
  raise exception 'draft_locked' using errcode='55000';end if;
 select * into pub from neo_private.campaign_central_publications where id=publication for update;
 if found then
  if pub.campaign_id is distinct from parent.campaign_id or pub.deleted_at is not null
   or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series where source_publication=publication)
   or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.editor_id)
   then raise exception 'draft_locked' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.editor_id,0));
  select * into previous from neo_private.campaign_editor_versions
   where editor_id=pub.editor_id and owner_id=actor and channel='whatsapp' order by revision desc limit 1;
  select * into replay from neo_private.connect_ai_jpeg_draft_receipts where request_id=request_key;
  if found then
   if replay.owner_id is distinct from actor or replay.connection_id is distinct from p_connection_id
    or replay.publication_id is distinct from publication or replay.request_hash is distinct from input_hash
    or previous.revision is distinct from replay.revision then raise exception 'revision_conflict' using errcode='40001';end if;
   return jsonb_build_object('revision',replay.revision);
  end if;
  if previous.revision is distinct from expected_revision or expected_revision=0 then raise exception 'revision_conflict' using errcode='40001';end if;
  if (previous.draft-'blocks'-'title') is distinct from (draft-'blocks'-'title') then raise exception 'draft_locked' using errcode='55000';end if;
 elsif expected_revision<>0 or (draft-array['title','blocks','groups','planned_local','timezone','audience'])<>'{}'::jsonb
  or draft->'groups' is distinct from '[]'::jsonb or draft->>'planned_local' is distinct from ''
  or draft->>'timezone' is distinct from 'America/Sao_Paulo' or draft->>'audience' is distinct from 'all' then
  raise exception 'invalid_draft' using errcode='22023';
 end if;
 for block in select value from jsonb_array_elements(draft->'blocks') loop
  if jsonb_typeof(block) is distinct from 'object' or coalesce(block->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   then raise exception 'invalid_block' using errcode='22023';end if;
  block_key:=(block->>'id')::uuid;
  if block_key=any(block_ids) then raise exception 'invalid_block' using errcode='22023';end if;
  block_ids:=array_append(block_ids,block_key);
  select value into old_block from jsonb_array_elements(coalesce(previous.draft->'blocks','[]'::jsonb))
   where value->>'id'=block_key::text;
  if block ? 'ticket_id' then
   ticket_key:=(block->>'ticket_id')::uuid;
   if ticket_key is null or ticket_key=any(ticket_ids) or coalesce(block->>'type','') not in ('image','file')
    or (block->>'type'='file' and (not originals_allowed or block ? 'album_id'))
    or (block-array['id','type','text','ticket_id','album_id'])<>'{}'::jsonb
    or jsonb_typeof(block->'text') is distinct from 'string' or length(block->>'text')>1000
    or (block ? 'album_id' and ticket_key<>block_key)
    or (old_block is not null and old_block->>'type' is distinct from block->>'type')
    then raise exception 'invalid_block' using errcode='22023';end if;
   select o.name,t.filename into source_path,source_name from neo_private.connect_ai_media_tickets t join storage.objects o
    on o.bucket_id=case when t.mime='image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end
    and o.name=actor::text||'/'||ticket_key::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
    and o.version::text=t.storage_version and o.metadata->>'mimetype'=t.mime and o.metadata->>'size'=t.size_bytes::text
   where t.id=ticket_key and t.owner_id=actor and t.connection_id=p_connection_id and t.channel='whatsapp'
    and t.campaign_id=parent.campaign_id and t.publication_id=publication and t.block_id=block_key
    and t.revision=expected_revision and t.state='stored' and t.expires_at>clock_timestamp()
    and t.mime in ('image/jpeg','application/pdf','video/mp4')
    and (t.mime='image/jpeg')=(block->>'type'='image')
    and t.sha256~'^[a-f0-9]{64}$' for share of t,o;
   if not found then raise exception 'media_not_verified' using errcode='55000';end if;
   ticket_ids:=array_append(ticket_ids,ticket_key);
   block:=(block-'ticket_id')||jsonb_build_object('media_path',source_path,
    'layout',case when nullif(btrim(block->>'text'),'') is null then 'separate' else 'caption' end);
   if block->>'type'='file' then
    block:=block||jsonb_build_object('name',source_name);
    if not exists(select 1 from storage.buckets where id='neo-campaign-originals' and not public)
     or to_regprocedure('neo_private.campaign_original_valid(uuid,jsonb)') is null
    then raise exception 'originals_unavailable' using errcode='55000';end if;
    if not neo_private.campaign_original_valid(actor,block) then
     raise exception 'media_not_verified' using errcode='55000';end if;
   end if;
  elsif block ? 'reference_search' then
   if block->>'type' is distinct from 'document' or (block-array['id','type','text','ref','reference_search'])<>'{}'::jsonb
    or jsonb_typeof(block->'reference_search') is distinct from 'string'
    or length(btrim(block->>'reference_search')) not between 1 and 100
    or jsonb_typeof(block->'text') is distinct from 'string' or length(block->>'text')>1000
    or block->>'text' ~* 'https?://|www[.]|/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
    or (old_block is not null and (old_block->>'type' is distinct from 'document' or old_block->>'ref' is distinct from block->>'ref'))
   then raise exception 'invalid_reference' using errcode='22023';end if;
   reference_id:=(block->>'ref')::uuid;
   if reference_id is null or to_regprocedure('public.neo_campaign_editor_v1(text,jsonb)') is null
    or to_regprocedure('public.neo_library(text,jsonb)') is null
   then raise exception 'reference_unavailable' using errcode='55000';end if;
   catalog:=public.neo_campaign_editor_v1('catalog',jsonb_build_object('kind','document','search',btrim(block->>'reference_search')));
   if jsonb_typeof(catalog) is distinct from 'array' then raise exception 'reference_unavailable' using errcode='55000';end if;
   select min(r->>'label') into source_name from jsonb_array_elements(catalog) r where r->>'id'=reference_id::text
    having count(*)=1;
   material:=public.neo_library('get',jsonb_build_object('id',reference_id));
   if nullif(btrim(source_name),'') is null or material#>>'{material,id}' is distinct from reference_id::text
   then raise exception 'reference_unavailable' using errcode='55000';end if;
   block:=(block-'reference_search')||jsonb_build_object('label',left(source_name,200));
  elsif block->>'type'='text' then
   if (block-array['id','type','text','layout'])<>'{}'::jsonb or jsonb_typeof(block->'text') is distinct from 'string'
    or length(btrim(block->>'text')) not between 1 and 2000
    or (old_block is not null and old_block->>'type' is distinct from 'text')
    then raise exception 'invalid_block' using errcode='22023';end if;
  elsif block->>'type' in ('image','file') then
   if old_block is null or (old_block-'text'-'layout') is distinct from (block-'text'-'layout')
    or jsonb_typeof(block->'text') is distinct from 'string' or length(block->>'text')>1000
    then raise exception 'media_not_verified' using errcode='55000';end if;
   block:=block||jsonb_build_object('layout',case when nullif(btrim(block->>'text'),'') is null then 'separate' else 'caption' end);
  elsif old_block is distinct from block then
   raise exception 'invalid_block' using errcode='22023';
  end if;
  native_blocks:=native_blocks||jsonb_build_array(block);
 end loop;
 if exists(select 1 from jsonb_array_elements(native_blocks) b where b ? 'album_id'
   and (b->>'type' is distinct from 'image' or coalesce(b->>'album_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'))
  or exists(select 1 from jsonb_array_elements(native_blocks) with ordinality as x(b,n) where b ? 'album_id'
   group by b->>'album_id' having count(*) not between 2 and 4 or max(n)-min(n)+1<>count(*)
    or count(distinct b->>'media_path')<>count(*))
 then raise exception 'invalid_album' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(native_blocks) b where b->>'type'='text'
   and left(b->>'id',9) in ('01432001-','01432002-')) then
  if to_regprocedure('neo_private.campaign_caption_attach_01432(jsonb)') is null then
   raise exception 'native_caption_unavailable' using errcode='55000';end if;
  -- Validate the effective caption without folding away the editable marker.
  perform neo_private.campaign_caption_attach_01432(native_blocks);
 end if;
 -- The native contract validates blocks and albums again and owns the revision mutation.
 result:=public.neo_campaign_central_v1('save',jsonb_set(p_data,'{draft,blocks}',native_blocks));
 if (result->>'revision')::integer is distinct from expected_revision+1 then
  raise exception 'revision_conflict' using errcode='40001';end if;
 insert into neo_private.connect_ai_jpeg_draft_receipts values(request_key,actor,p_connection_id,publication,input_hash,expected_revision+1);
 return jsonb_build_object('revision',expected_revision+1);
end;
$$;
revoke all on function public.neo_connect_ai_jpeg_draft_v1(uuid,jsonb) from public,anon;
grant execute on function public.neo_connect_ai_jpeg_draft_v1(uuid,jsonb) to authenticated;
commit;
