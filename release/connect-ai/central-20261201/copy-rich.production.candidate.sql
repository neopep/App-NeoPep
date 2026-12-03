-- Candidate only: native cross-channel copy of compatible rich drafts; never schedules or sends.
begin;
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or md5(pg_get_functiondef('neo_private.campaign_copy_channel(jsonb)'::regprocedure)) is distinct from '3c618dbcbda0c8081b5390b10a23ffae'
 or to_regprocedure('neo_private.connect_ai_validate_rich_blocks(uuid,jsonb)') is null
 or to_regprocedure('public.neo_connect_ai_copy_rich_v1(uuid,jsonb)') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name='copy_rich_enabled')
 then raise exception 'copy_rich_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column copy_rich_enabled boolean not null default false;
create table neo_private.connect_ai_rich_copy_receipts(
 owner_id uuid not null, request_id uuid not null, connection_id uuid not null, input_hash bytea not null,
 primary key(owner_id,request_id)
);
alter table neo_private.connect_ai_rich_copy_receipts enable row level security;
revoke all on neo_private.connect_ai_rich_copy_receipts from public,anon,authenticated;
create function public.neo_connect_ai_copy_rich_v1(p_connection_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); source_key uuid; request_key uuid; source_kind text; target_kind text;
 item record; v neo_private.campaign_editor_versions; prior neo_private.campaign_channel_copies;
 n integer:=0; result jsonb; target_key uuid; source_blocks jsonb; target_blocks jsonb;
 capability jsonb; expected jsonb:='{}'::jsonb;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and app_read_enabled and app_drafts_enabled and copy_rich_enabled for share;
 if not found then raise exception 'connect_ai_copy_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_drafts_scope_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or (p_data-array['channel','campaign_id','request_id','confirmed','revisions'])<>'{}'::jsonb
 or p_data->'confirmed' is distinct from 'true'::jsonb or coalesce(p_data->>'channel','') not in ('app','whatsapp')
 then raise exception 'connect_ai_copy_invalid' using errcode='22023';end if;
 source_key:=(p_data->>'campaign_id')::uuid;request_key:=(p_data->>'request_id')::uuid;source_kind:=p_data->>'channel';
 if source_key is null or request_key is null then raise exception 'connect_ai_copy_invalid' using errcode='22023';end if;
 expected:=p_data->'revisions';
 if jsonb_typeof(expected) is distinct from 'object' or octet_length(expected::text)>6000 then
  raise exception 'connect_ai_copy_invalid' using errcode='22023';end if;
 capability:=public.neo_campaign_central_v1('copy_capabilities','{}'::jsonb);
 if capability->'enabled' is distinct from 'true'::jsonb then raise exception 'connect_ai_copy_disabled' using errcode='42501';end if;
 target_kind:=case when source_kind='app' then 'whatsapp' else 'app' end;
 perform pg_advisory_xact_lock(hashtextextended('campaign-cross:'||actor::text||':'||request_key::text,0));
 select * into prior from neo_private.campaign_channel_copies where owner_id=actor and request_id=request_key;
 if found then
  if not exists(select 1 from neo_private.connect_ai_rich_copy_receipts r where r.owner_id=actor
    and r.request_id=request_key and r.connection_id=p_connection_id and r.input_hash=sha256(convert_to(p_data::text,'UTF8')))
  then raise exception 'connect_ai_copy_conflict' using errcode='23505';end if;
  if prior.source_id is distinct from source_key or prior.source_channel is distinct from source_kind then raise exception 'connect_ai_copy_conflict' using errcode='23505';end if;
  if not exists(select 1 from neo_private.campaign_app_groups g where target_kind='app' and g.campaign_id=prior.target_id and g.owner_id=actor and g.deleted_at is null)
   and not exists(select 1 from neo_private.campaign_central_groups g where target_kind='whatsapp' and g.campaign_id=prior.target_id and g.owner_id=actor and g.deleted_at is null)
  then raise exception 'connect_ai_copy_target_unavailable' using errcode='55000';end if;
  return jsonb_build_object('campaign_id',prior.target_id,'channel',target_kind,'reused',true);
 end if;
 if source_kind='app' then
  perform 1 from neo_private.campaign_app_groups where campaign_id=source_key and owner_id=actor and deleted_at is null for update;
 else
  perform 1 from neo_private.campaign_central_groups where campaign_id=source_key and owner_id=actor and deleted_at is null for update;
 end if;
 if not found then raise exception 'connect_ai_copy_owner_required' using errcode='42501';end if;
 if exists(select 1 from neo_private.campaign_weekly_series where source_kind='whatsapp' and campaign_id=source_key and owner_id=actor and state<>'cancelled')
 or exists(select 1 from neo_private.campaign_channel_copies where source_kind='app' and target_id=source_key and owner_id=actor and rule_snapshot is distinct from '[]'::jsonb)
 then raise exception 'connect_ai_copy_requires_review' using errcode='55000';end if;
 -- Lock source publications and the same editor advisory keys as native save.
 if source_kind='app' then
  perform 1 from neo_private.campaign_app_publications where campaign_id=source_key and deleted_at is null order by id for update;
 else
  perform 1 from neo_private.campaign_central_publications where campaign_id=source_key and deleted_at is null order by id for update;
 end if;
 for item in
  select p.editor_id,p.id from neo_private.campaign_central_publications p where source_kind='whatsapp' and p.campaign_id=source_key and p.deleted_at is null
  union all select p.id,p.id from neo_private.campaign_app_publications p where source_kind='app' and p.campaign_id=source_key and p.deleted_at is null
  order by 1
 loop
  n:=n+1;if n>60 then raise exception 'connect_ai_copy_limit' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||item.editor_id,0));
  select * into v from neo_private.campaign_editor_versions where editor_id=item.editor_id and owner_id=actor and channel=source_kind and source_id=source_key order by revision desc limit 1;
  if not found or jsonb_typeof(v.draft) is distinct from 'object' or v.draft->'groups' is distinct from '[]'::jsonb
   or coalesce(v.draft->>'planned_local','')<>'' or v.draft->>'audience' is distinct from 'all' or v.draft ? 'app_settings'
   or jsonb_typeof(v.draft->'blocks') is distinct from 'array' or (v.draft-array['title','groups','planned_local','timezone','audience','blocks'])<>'{}'::jsonb
  then raise exception 'connect_ai_copy_requires_review' using errcode='55000';end if;
  if expected->>item.id::text is distinct from v.revision::text then
   raise exception 'connect_ai_copy_revision_changed' using errcode='40001';end if;
  if jsonb_array_length(v.draft->'blocks') not between 1 and 32
   or exists(select 1 from jsonb_array_elements(v.draft->'blocks') b
    where coalesce(b->>'type','') not in ('text','link','image','file','document','product')
     or b ? 'album_id' or (b->>'type'='document' and b ? 'media_path') or b->>'id' ~ '^(01432001|01432002)-'
     or (b->>'type'='link' and coalesce(b->>'url','') !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'))
  then raise exception 'connect_ai_copy_incompatible_block' using errcode='22023';end if;
  perform neo_private.connect_ai_validate_rich_blocks(actor,v.draft->'blocks');
 end loop;
 if n=0 or n<>(select count(*) from jsonb_object_keys(expected)) then
  raise exception 'connect_ai_copy_revision_changed' using errcode='40001';end if;
 result:=public.neo_campaign_central_v1('copy_channel',p_data-'revisions');
 target_key:=(result->>'campaign_id')::uuid;
 if target_key is null or result->>'channel' is distinct from target_kind or (result->>'publications')::integer is distinct from n
 or (result->>'recurrence_rules')::integer is distinct from 0 then raise exception 'connect_ai_copy_contract_changed' using errcode='55000';end if;
 -- Compare complete block sequences, including duplicate publications, without relying on random IDs.
 select jsonb_agg(x.blocks order by x.blocks::text) into source_blocks
 from (select distinct on (e.editor_id) e.draft->'blocks' blocks
  from neo_private.campaign_editor_versions e where e.source_id=source_key and e.owner_id=actor
   and e.channel=source_kind and e.editor_id in (
    select p.editor_id from neo_private.campaign_central_publications p where source_kind='whatsapp' and p.campaign_id=source_key and p.deleted_at is null
    union all select p.id from neo_private.campaign_app_publications p where source_kind='app' and p.campaign_id=source_key and p.deleted_at is null)
  order by e.editor_id,e.revision desc) x;
 select jsonb_agg(e.draft->'blocks' order by (e.draft->'blocks')::text) into target_blocks
  from neo_private.campaign_editor_versions e where e.source_id=target_key and e.owner_id=actor and e.channel=target_kind;
 if source_blocks is distinct from target_blocks or exists(
  select 1 from neo_private.campaign_editor_versions e where e.source_id=target_key and
   (e.revision<>1 or e.draft->'groups' is distinct from '[]'::jsonb or coalesce(e.draft->>'planned_local','')<>''
    or e.draft->>'audience' is distinct from 'all' or e.draft ? 'app_settings'))
 then raise exception 'connect_ai_copy_content_changed' using errcode='55000';end if;
 -- Verify newly created native parent and shadows remain inert, and no queue exists.
 if exists(select 1 from neo_private.campaigns c where c.id=target_key and (c.status<>'draft' or c.popup_enabled or c.push_requested or c.whatsapp_enabled))
 or exists(select 1 from neo_private.campaign_editor_versions e join neo_private.campaigns c on c.id=e.campaign_id where e.source_id=target_key
  and (c.status<>'draft' or c.popup_enabled or c.push_requested or c.whatsapp_enabled
  or exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=e.editor_id)
  or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=e.editor_id)
  or exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=e.editor_id)))
 then raise exception 'connect_ai_copy_unexpected_delivery' using errcode='55000';end if;
 insert into neo_private.connect_ai_rich_copy_receipts values(actor,request_key,p_connection_id,sha256(convert_to(p_data::text,'UTF8')));
 return result;
end $fn$;
revoke all on function public.neo_connect_ai_copy_rich_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_copy_rich_v1(uuid,jsonb) to authenticated;
do $verify$ begin
 if (select copy_rich_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','public.neo_connect_ai_copy_rich_v1(uuid,jsonb)','execute')
 or not has_function_privilege('authenticated','public.neo_connect_ai_copy_rich_v1(uuid,jsonb)','execute')
 then raise exception 'copy_rich_grants_invalid';end if;
end $verify$;
commit;
