-- Use instead of the original App rich candidate; cap aligned with native popup renderer.
-- Candidate rich draft writer. Existing textual writer remains unchanged.
begin;
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or to_regprocedure('neo_private.connect_ai_validate_rich_blocks(uuid,jsonb)') is null
 then raise exception 'app_rich_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column app_rich_drafts_enabled boolean not null default false;
create table neo_private.connect_ai_app_rich_receipts(
 request_id uuid primary key,owner_id uuid not null,connection_id uuid not null,publication_id uuid not null,
 request_hash bytea not null,revision integer not null
);
alter table neo_private.connect_ai_app_rich_receipts enable row level security;
revoke all on neo_private.connect_ai_app_rich_receipts from public,anon,authenticated;
create function public.neo_connect_ai_app_rich_draft_v1(p_connection_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 actor uuid:=auth.uid();
 parent neo_private.campaign_app_groups;
 pub neo_private.campaign_app_publications;
 previous neo_private.campaign_editor_versions;
 receipt neo_private.connect_ai_app_rich_receipts;
 block jsonb; blocks jsonb:='[]'; prior jsonb; ticket neo_private.connect_ai_media_tickets; result jsonb; catalog jsonb; label text;
 payload jsonb; settings jsonb; authorized_plans jsonb;
 revision_key integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'connect_ai_admin_required' using errcode='42501';
 end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and app_read_enabled and app_drafts_enabled and app_rich_drafts_enabled and media_enabled for share;
 if not found then raise exception 'connect_ai_drafts_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now()
 and s.expires_at>now() and c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_drafts_scope_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or p_action is null or p_action not in ('create','save','configure') then
  raise exception 'connect_ai_text_invalid' using errcode='22023';
 end if;
 if p_action='create' then
  if (p_data-array['title','request_id'])<>'{}'::jsonb or nullif(btrim(p_data->>'title'),'') is null
   or (p_data->>'request_id')::uuid is null then raise exception 'connect_ai_text_invalid' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-app-create:'||actor::text||':'||(p_data->>'request_id')::uuid::text,0));
  select * into parent from neo_private.campaign_app_groups where owner_id=actor and request_id=(p_data->>'request_id')::uuid for update;
  if found and (parent.deleted_at is not null or parent.archived_at is not null or not exists(select 1 from neo_private.campaigns c where c.id=parent.campaign_id and c.title=btrim(p_data->>'title'))) then raise exception 'connect_ai_create_conflict' using errcode='40001';end if;
  return public.neo_campaign_central_v1('app_create',p_data);
 end if;
 if (p_data-array['campaign_id','publication_id','request_id','revision','draft'])<>'{}'::jsonb
  or (p_data->>'campaign_id')::uuid is null or (p_data->>'publication_id')::uuid is null
  or (p_data->>'request_id')::uuid is null or (p_data->>'revision')::integer is null
  or (p_data->>'revision')::integer<0 then raise exception 'connect_ai_text_invalid' using errcode='22023';end if;
 payload:=p_data->'draft';revision_key:=(p_data->>'revision')::integer;
 if jsonb_typeof(payload) is distinct from 'object' or jsonb_typeof(payload->'blocks') is distinct from 'array'
  or payload->'groups' is distinct from '[]'::jsonb or octet_length(payload::text)>16000
  or jsonb_typeof(payload->'title') is distinct from 'string' or length(btrim(payload->>'title')) not between 1 and 120
  or jsonb_array_length(payload->'blocks') not between 1 and 12
 then raise exception 'connect_ai_app_rich_invalid' using errcode='22023';end if;
 select * into parent from neo_private.campaign_app_groups
 where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor for update;
 if not found or parent.deleted_at is not null or parent.archived_at is not null or parent.paused_at is not null then
  raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
 select * into pub from neo_private.campaign_app_publications
 where id=(p_data->>'publication_id')::uuid and campaign_id=parent.campaign_id for update;
 if pub.id is not null then
  if pub.deleted_at is not null or exists(select 1 from neo_private.campaign_app_official_batches where editor_id=pub.id)
  or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.id)
  or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.id) then
   raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.id,0));
  select * into previous from neo_private.campaign_editor_versions where editor_id=pub.id and owner_id=actor and channel='app' and source_id=parent.campaign_id order by revision desc limit 1;
  select * into receipt from neo_private.connect_ai_app_rich_receipts where request_id=(p_data->>'request_id')::uuid;
  if found then
   if receipt.owner_id is distinct from actor or receipt.connection_id is distinct from p_connection_id
    or receipt.publication_id is distinct from pub.id or receipt.request_hash is distinct from sha256(convert_to(jsonb_build_array(p_action,p_data)::text,'UTF8'))
    or previous.revision is distinct from receipt.revision then raise exception 'connect_ai_revision_changed' using errcode='40001';end if;
   return jsonb_build_object('revision',receipt.revision);
  end if;
  if previous.revision is distinct from revision_key or revision_key<1 then
   raise exception 'connect_ai_revision_changed' using errcode='40001';end if;
  if p_action='configure' then
   settings:=payload->'app_settings';
   if (previous.draft-'app_settings') is distinct from (payload-'app_settings')
    or jsonb_typeof(settings) is distinct from 'object'
    or coalesce(settings->>'audience','') not in ('all','plan','segment')
    or to_regprocedure('neo_private.campaign_app_settings_valid(jsonb)') is null
   then raise exception 'invalid_app_settings' using errcode='22023';end if;
   if not coalesce(neo_private.campaign_app_settings_valid(settings),false)
   then raise exception 'invalid_app_settings' using errcode='22023';end if;
   if settings->>'audience'='plan' then
    authorized_plans:=public.neo_campaign_app_report_014('plans','{}'::jsonb);
    if jsonb_typeof(authorized_plans) is distinct from 'array' or exists(
      select 1 from jsonb_array_elements_text(settings->'targets') as plan(code) where not authorized_plans ? plan.code)
    then raise exception 'invalid_app_settings' using errcode='22023';end if;
   end if;
  elsif (previous.draft-'blocks'-'title') is distinct from (payload-'blocks'-'title') then
   raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
 elsif p_action='configure' or revision_key<>0 or exists(select 1 from neo_private.campaign_editor_versions where editor_id=(p_data->>'publication_id')::uuid)
  or (payload-array['title','blocks','groups','planned_local','timezone','audience'])<>'{}'::jsonb
  or payload->>'planned_local' is distinct from '' or payload->>'timezone' is distinct from 'America/Sao_Paulo'
  or payload->>'audience' is distinct from 'all' then raise exception 'connect_ai_app_rich_invalid' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(payload->'blocks') b where b ? 'album_id'
  or (b->>'id') ~ '^(01432001|01432002)-') or
  (select count(distinct b->>'id') from jsonb_array_elements(payload->'blocks') b)<>jsonb_array_length(payload->'blocks')
 then raise exception 'connect_ai_app_rich_incompatible' using errcode='22023';end if;
 for block in select value from jsonb_array_elements(payload->'blocks') loop
  select b into prior from jsonb_array_elements(coalesce(previous.draft->'blocks','[]'::jsonb)) b where b->>'id'=block->>'id';
  if block ? 'ticket_id' then
   if (block-array['id','type','text','ticket_id'])<>'{}'::jsonb or block->>'type' not in ('image','file') then
    raise exception 'connect_ai_app_rich_invalid' using errcode='22023';end if;
   select * into ticket from neo_private.connect_ai_media_tickets t where t.id=(block->>'ticket_id')::uuid
    and t.owner_id=actor and t.connection_id=p_connection_id and t.state='stored' and t.expires_at>clock_timestamp()
    and t.channel='app' and t.campaign_id=parent.campaign_id and t.publication_id=(p_data->>'publication_id')::uuid
    and t.block_id=(block->>'id')::uuid and t.revision=revision_key for share;
   if not found or (ticket.mime='image/jpeg') is distinct from (block->>'type'='image') then
    raise exception 'rich_media_unverified' using errcode='55000';end if;
   block:=(block-'ticket_id')||jsonb_build_object('media_path',actor::text||'/'||ticket.id::text||
    case ticket.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end,
    'layout',case when nullif(btrim(block->>'text'),'') is null then 'separate' else 'caption' end)
    ||case when block->>'type'='file' then jsonb_build_object('name',ticket.filename) else '{}'::jsonb end;
  elsif block->>'type' in ('image','file') then
   if prior is null or (block-'text'-'layout') is distinct from (prior-'text'-'layout') then
    raise exception 'rich_media_unverified' using errcode='55000';end if;
  elsif block->>'type' in ('product','document') then
   if (block-array['id','type','text','ref','reference_search','label'])<>'{}'::jsonb then
    raise exception 'connect_ai_app_rich_invalid' using errcode='22023';end if;
   if prior is null or (block-'text') is distinct from (prior-'text') then
    if length(btrim(coalesce(block->>'reference_search',''))) not between 1 and 100 then
     raise exception 'rich_reference_unavailable' using errcode='55000';end if;
    catalog:=public.neo_campaign_editor_v1('catalog',jsonb_build_object('kind',block->>'type','search',btrim(block->>'reference_search')));
    if jsonb_typeof(catalog) is distinct from 'array' then raise exception 'rich_reference_unavailable' using errcode='55000';end if;
    select min(b->>'label') into label from jsonb_array_elements(catalog) b where b->>'id'=block->>'ref' having count(*)=1;
    if nullif(btrim(label),'') is null then raise exception 'rich_reference_unavailable' using errcode='55000';end if;
    block:=(block-'reference_search')||jsonb_build_object('label',left(label,200));
   end if;
  elsif (block-array['id','type','text','layout','url'])<>'{}'::jsonb then
   raise exception 'connect_ai_app_rich_invalid' using errcode='22023';
  end if;
  blocks:=blocks||jsonb_build_array(block);
 end loop;
 perform neo_private.connect_ai_validate_rich_blocks(actor,blocks);
 result:=public.neo_campaign_central_v1('app_save',jsonb_set(p_data,'{draft,blocks}',blocks));
 if (result->>'revision')::integer is distinct from revision_key+1 then raise exception 'connect_ai_revision_changed' using errcode='40001';end if;
 if exists(select 1 from neo_private.campaign_editor_versions ev join neo_private.campaigns c on c.id=ev.campaign_id
  where ev.editor_id=(p_data->>'publication_id')::uuid and ev.revision=revision_key+1
   and (c.status<>'draft' or c.popup_enabled or c.push_requested or c.whatsapp_enabled))
  or exists(select 1 from neo_private.campaign_app_official_batches where editor_id=(p_data->>'publication_id')::uuid)
 then raise exception 'unexpected_app_activation' using errcode='55000';end if;
 insert into neo_private.connect_ai_app_rich_receipts values((p_data->>'request_id')::uuid,actor,p_connection_id,
  (p_data->>'publication_id')::uuid,sha256(convert_to(jsonb_build_array(p_action,p_data)::text,'UTF8')),revision_key+1);
 return jsonb_build_object('revision',revision_key+1);
end $function$;
revoke all on function public.neo_connect_ai_app_rich_draft_v1(uuid,text,jsonb) from public,anon,service_role;
grant execute on function public.neo_connect_ai_app_rich_draft_v1(uuid,text,jsonb) to authenticated;
commit;
