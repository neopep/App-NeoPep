-- CANDIDATE ONLY: no deployment or enablement authorized by this file.
-- Existing connections stay read-only; no tokens, secrets, sessions or campaigns changed.
begin;
do $guard$
begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or md5(pg_get_functiondef('public.neo_connect_ai_connections(text,uuid,text,text)'::regprocedure)) is distinct from '1b0315d74cf8eaf687e5f85ce5cdae0f'
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and ((table_name='connect_ai_environment' and column_name='drafts_enabled') or (table_name='connect_ai_connections' and column_name='scopes'))) then
 raise exception 'connect_ai_production_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column drafts_enabled boolean not null default false;
alter table neo_private.connect_ai_connections add column scopes text[] not null default array['campaigns:read']::text[];
alter table neo_private.connect_ai_connections add constraint connect_ai_connections_scopes_check check(scopes=array['campaigns:read']::text[] or scopes=array['campaigns:read','campaigns:drafts']::text[]);
grant select(scopes) on neo_private.connect_ai_connections to neo_connect_ai_broker;
CREATE OR REPLACE FUNCTION public.neo_connect_ai_connections(p_action text, p_id uuid DEFAULT NULL::uuid, p_client text DEFAULT NULL::text, p_label text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); item neo_private.connect_ai_connections;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then
  raise exception 'connect_ai_session_required' using errcode='42501';
 end if;
 -- Former administrators may still revoke their own connection.
 if p_action is distinct from 'revoke' and not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'connect_ai_admin_required' using errcode='42501';
 end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(r)-'owner_id' order by r.created_at desc,r.id)
   from (select * from neo_private.connect_ai_connections where owner_id=actor order by created_at desc,id limit 100) r),'[]'::jsonb);
 elsif p_action='register' then
  insert into neo_private.connect_ai_connections(owner_id,client_id,label)
  values(actor,p_client,btrim(p_label)) returning * into item;
 elsif p_action='register_drafts' then
  if not exists(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled) then
   raise exception 'connect_ai_drafts_disabled' using errcode='42501';
  end if;
  insert into neo_private.connect_ai_connections(owner_id,client_id,label,scopes)
  values(actor,p_client,btrim(p_label),array['campaigns:read','campaigns:drafts']::text[]) returning * into item;
 elsif p_action='inspect' then
  select * into item from neo_private.connect_ai_connections where id=p_id and owner_id=actor;
 elsif p_action='revoke' then
  update neo_private.connect_ai_connections set revoked_at=coalesce(revoked_at,now())
  where id=p_id and owner_id=actor returning * into item;
 else raise exception 'connect_ai_invalid_operation' using errcode='22023';
 end if;
 if item.id is null then return null; end if;
 return to_jsonb(item)||jsonb_build_object('environment','production','resource','https://connect.neopep.com.br/mcp',
  'scopes',to_jsonb(item.scopes));
end $function$;
do $verify$
begin
 if exists(select 1 from neo_private.connect_ai_connections where scopes is distinct from array['campaigns:read']::text[]) or (select drafts_enabled from neo_private.connect_ai_environment) is distinct from false then raise exception 'unexpected_permission_change';end if;
 if has_function_privilege('anon','public.neo_connect_ai_connections(text,uuid,text,text)','execute') then raise exception 'unexpected_anon_grant';end if;
end $verify$;
-- CANDIDATE ONLY — Production text pilot. Install only after authenticated Teste round-trip and explicit approval. Gate stays false.

do $guard$
begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'c41b803181c6863f83940268cc4ea3b2'
 or (select drafts_enabled from neo_private.connect_ai_environment) is distinct from false
 or to_regprocedure('public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)') is not null then
  raise exception 'connect_ai_text_mvp_base_changed';
 end if;
end $guard$;

create function public.neo_connect_ai_text_draft_v1(p_connection_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
 actor uuid:=auth.uid();
 parent neo_private.campaign_central_groups;
 pub neo_private.campaign_central_publications;
 previous neo_private.campaign_editor_versions;
 receipt neo_private.campaign_editor_versions;
 payload jsonb;
 revision_key integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'connect_ai_admin_required' using errcode='42501';
 end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled for share;
 if not found then raise exception 'connect_ai_drafts_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now()
 and s.expires_at>now() and c.scopes @> array['campaigns:read','campaigns:drafts']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_drafts_scope_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or p_action is null or p_action not in ('create','save') then
  raise exception 'connect_ai_text_invalid' using errcode='22023';
 end if;
 if p_action='create' then
  if (p_data-array['title','request_id'])<>'{}'::jsonb or nullif(btrim(p_data->>'title'),'') is null
   or (p_data->>'request_id')::uuid is null then raise exception 'connect_ai_text_invalid' using errcode='22023';end if;
  return public.neo_campaign_central_v1('create',p_data);
 end if;
 if (p_data-array['campaign_id','publication_id','request_id','revision','draft'])<>'{}'::jsonb
  or (p_data->>'campaign_id')::uuid is null or (p_data->>'publication_id')::uuid is null
  or (p_data->>'request_id')::uuid is null or (p_data->>'revision')::integer is null
  or (p_data->>'revision')::integer<0 then raise exception 'connect_ai_text_invalid' using errcode='22023';end if;
 payload:=p_data->'draft';revision_key:=(p_data->>'revision')::integer;
 if jsonb_typeof(payload) is distinct from 'object' or payload->'groups' is distinct from '[]'::jsonb
 or coalesce(payload->>'planned_local','')<>'' or payload->>'timezone' is distinct from 'America/Sao_Paulo'
 or payload->>'audience' is distinct from 'all' or payload ? 'app_settings'
 or jsonb_typeof(payload->'blocks') is distinct from 'array' then
  raise exception 'connect_ai_text_invalid' using errcode='22023';
 end if;
 if jsonb_array_length(payload->'blocks') not between 1 and 6
 or exists(select 1 from jsonb_array_elements(payload->'blocks') b
   where jsonb_typeof(b) is distinct from 'object' or b->>'type' is distinct from 'text'
   or coalesce(b->>'id','') !~ '^[0-9a-fA-F-]{36}$' or jsonb_typeof(b->'text') is distinct from 'string'
   or coalesce(length(btrim(b->>'text')),0) not between 1 and 2000
   or (b-array['id','type','text','layout'])<>'{}'::jsonb)
 or (select count(distinct b->>'id') from jsonb_array_elements(payload->'blocks') b)<>jsonb_array_length(payload->'blocks') then
  raise exception 'connect_ai_text_invalid' using errcode='22023';
 end if;
 select * into parent from neo_private.campaign_central_groups
 where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor for update;
 if not found or parent.deleted_at is not null or parent.archived_at is not null then
  raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
 select * into pub from neo_private.campaign_central_publications
 where id=(p_data->>'publication_id')::uuid and campaign_id=parent.campaign_id for update;
 if pub.id is not null then
  if pub.deleted_at is not null or exists(select 1 from neo_private.campaign_dispatch_batch where editor_id=pub.editor_id)
  or exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=pub.editor_id)
  or exists(select 1 from neo_private.campaign_weekly_series where source_publication=pub.id)
  or exists(select 1 from neo_private.campaign_product_revisions where editor_id=pub.editor_id) then
   raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.editor_id,0));
  select * into previous from neo_private.campaign_editor_versions where editor_id=pub.editor_id and owner_id=actor order by revision desc limit 1;
  select * into receipt from neo_private.campaign_editor_versions where request_id=(p_data->>'request_id')::uuid;
  if receipt.request_id is not null then
   if receipt.owner_id is distinct from actor or receipt.editor_id is distinct from pub.editor_id
   or receipt.draft is distinct from payload or receipt.revision is distinct from revision_key+1
   or previous.revision is distinct from receipt.revision then raise exception 'connect_ai_revision_changed' using errcode='40001';end if;
   return public.neo_campaign_central_v1('save',p_data);
  end if;
  if previous.revision is distinct from revision_key or revision_key<1 then
   raise exception 'connect_ai_revision_changed' using errcode='40001';end if;
  if (previous.draft-'blocks') is distinct from (payload-'blocks') or jsonb_typeof(previous.draft->'blocks') is distinct from 'array'
   or jsonb_array_length(previous.draft->'blocks')<>jsonb_array_length(payload->'blocks')
   or exists(select 1 from jsonb_array_elements(previous.draft->'blocks') with ordinality old(b,i)
      join jsonb_array_elements(payload->'blocks') with ordinality new(b,i) using(i)
      where (old.b-'text') is distinct from (new.b-'text')) then
   raise exception 'connect_ai_draft_locked' using errcode='55000';end if;
 elsif revision_key<>0 then raise exception 'connect_ai_revision_changed' using errcode='40001';
 end if;
 return public.neo_campaign_central_v1('save',p_data);
end;
$function$;
revoke all on function public.neo_connect_ai_text_draft_v1(uuid,text,jsonb) from public,anon;
grant execute on function public.neo_connect_ai_text_draft_v1(uuid,text,jsonb) to authenticated;
do $verify$
begin
 if has_function_privilege('anon','public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)','execute')
 or not has_function_privilege('authenticated','public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)','execute') then
 raise exception 'connect_ai_unexpected_grants';end if;
 begin
  perform public.neo_connect_ai_text_draft_v1(gen_random_uuid(),'create','{}');
  raise exception 'anonymous_write_accepted';
 exception when insufficient_privilege then null;end;
end $verify$;
commit;
