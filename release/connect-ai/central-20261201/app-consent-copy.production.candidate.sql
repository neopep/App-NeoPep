-- Apply AFTER media-consent.production.candidate.sql; transaction managed by caller.
-- App/copy consent is separate, optionally combined with media. No scope granted automatically.
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE
 reg text:=pg_get_functiondef('public.neo_connect_ai_connections(text,uuid,text,text)'::regprocedure);
 writer text:=pg_get_functiondef('public.neo_connect_ai_app_text_draft_v1(uuid,text,jsonb)'::regprocedure);
 anchor text:=$s$ elsif p_action='inspect' then$s$;
 old_scope text:=$s$array['campaigns:read','campaigns:drafts']::text[]$s$;
 branch text:=$s$ elsif p_action in ('register_app_drafts','register_app_media') then
  if not exists(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa'
   and drafts_enabled and app_read_enabled and app_drafts_enabled
   and (p_action='register_app_drafts' or media_enabled)) then
   raise exception 'connect_ai_app_drafts_disabled' using errcode='42501';
  end if;
  insert into neo_private.connect_ai_connections(owner_id,client_id,label,scopes)
  values(actor,p_client,btrim(p_label),case when p_action='register_app_media'
   then array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[]
   else array['campaigns:read','campaigns:drafts','campaigns:app-drafts']::text[] end) returning * into item;
 elsif p_action='inspect' then$s$;
BEGIN
 IF md5(writer)<>'8b4749fd18115c2cd4444e692462b623'
 OR position('register_media' in reg)=0 OR position('register_app_drafts' in reg)>0
 OR NOT EXISTS(select 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and not app_drafts_enabled and not media_enabled)
 OR (length(reg)-length(replace(reg,anchor,'')))/length(anchor)<>1
 OR (length(writer)-length(replace(writer,old_scope,'')))/length(old_scope)<>1
 THEN RAISE EXCEPTION 'app_consent_preflight_mismatch'; END IF;
 ALTER TABLE neo_private.connect_ai_connections DROP CONSTRAINT connect_ai_connections_scopes_check;
 ALTER TABLE neo_private.connect_ai_connections ADD CONSTRAINT connect_ai_connections_scopes_check CHECK (
 scopes=ARRAY['campaigns:read']::text[] OR scopes=ARRAY['campaigns:read','campaigns:drafts']::text[]
 OR scopes=ARRAY['campaigns:read','campaigns:drafts','campaigns:media']::text[]
 OR scopes=ARRAY['campaigns:read','campaigns:drafts','campaigns:app-drafts']::text[]
 OR scopes=ARRAY['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[]);
 EXECUTE replace(reg,anchor,branch);
 EXECUTE replace(writer,old_scope,$s$array['campaigns:read','campaigns:drafts','campaigns:app-drafts']::text[]$s$);
END $guard$;
-- Candidate only: native cross-channel copy of neutral text drafts; never schedules or sends.

do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or md5(pg_get_functiondef('neo_private.campaign_copy_channel(jsonb)'::regprocedure)) is distinct from '3c618dbcbda0c8081b5390b10a23ffae'
 or to_regprocedure('public.neo_connect_ai_copy_text_v1(uuid,jsonb)') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name='copy_text_enabled')
 then raise exception 'copy_text_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column copy_text_enabled boolean not null default false;
create function public.neo_connect_ai_copy_text_v1(p_connection_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); source_key uuid; request_key uuid; source_kind text; target_kind text;
 item record; v neo_private.campaign_editor_versions; prior neo_private.campaign_channel_copies;
 n integer:=0; result jsonb; target_key uuid;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and app_read_enabled and app_drafts_enabled and copy_text_enabled for share;
 if not found then raise exception 'connect_ai_copy_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:app-drafts']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_drafts_scope_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or (p_data-array['channel','campaign_id','request_id','confirmed'])<>'{}'::jsonb
 or p_data->'confirmed' is distinct from 'true'::jsonb or coalesce(p_data->>'channel','') not in ('app','whatsapp')
 then raise exception 'connect_ai_copy_invalid' using errcode='22023';end if;
 source_key:=(p_data->>'campaign_id')::uuid;request_key:=(p_data->>'request_id')::uuid;source_kind:=p_data->>'channel';
 if source_key is null or request_key is null then raise exception 'connect_ai_copy_invalid' using errcode='22023';end if;
 target_kind:=case when source_kind='app' then 'whatsapp' else 'app' end;
 perform pg_advisory_xact_lock(hashtextextended('campaign-cross:'||actor::text||':'||request_key::text,0));
 select * into prior from neo_private.campaign_channel_copies where owner_id=actor and request_id=request_key;
 if found then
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
  select p.editor_id from neo_private.campaign_central_publications p where source_kind='whatsapp' and p.campaign_id=source_key and p.deleted_at is null
  union all select p.id from neo_private.campaign_app_publications p where source_kind='app' and p.campaign_id=source_key and p.deleted_at is null
  order by 1
 loop
  n:=n+1;if n>60 then raise exception 'connect_ai_copy_limit' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||item.editor_id,0));
  select * into v from neo_private.campaign_editor_versions where editor_id=item.editor_id and owner_id=actor and channel=source_kind and source_id=source_key order by revision desc limit 1;
  if not found or jsonb_typeof(v.draft) is distinct from 'object' or v.draft->'groups' is distinct from '[]'::jsonb
   or coalesce(v.draft->>'planned_local','')<>'' or v.draft->>'audience' is distinct from 'all' or v.draft ? 'app_settings'
   or jsonb_typeof(v.draft->'blocks') is distinct from 'array' or (v.draft-array['title','groups','planned_local','timezone','audience','blocks'])<>'{}'::jsonb
  then raise exception 'connect_ai_copy_requires_review' using errcode='55000';end if;
  if jsonb_array_length(v.draft->'blocks') not between 1 and 6 or exists(select 1 from jsonb_array_elements(v.draft->'blocks') b
   where b->>'type' is distinct from 'text' or (b-array['id','type','text','layout'])<>'{}'::jsonb
   or coalesce(length(btrim(b->>'text')),0) not between 1 and 2000)
  then raise exception 'connect_ai_copy_requires_review' using errcode='55000';end if;
 end loop;
 if n=0 then raise exception 'connect_ai_copy_empty' using errcode='22023';end if;
 result:=public.neo_campaign_central_v1('copy_channel',p_data);
 target_key:=(result->>'campaign_id')::uuid;
 if target_key is null or result->>'channel' is distinct from target_kind or (result->>'publications')::integer is distinct from n
 or (result->>'recurrence_rules')::integer is distinct from 0 then raise exception 'connect_ai_copy_contract_changed' using errcode='55000';end if;
 -- Verify newly created native parent and shadows remain inert, and no queue exists.
 if exists(select 1 from neo_private.campaigns c where c.id=target_key and (c.status<>'draft' or c.popup_enabled or c.push_requested or c.whatsapp_enabled))
 or exists(select 1 from neo_private.campaign_editor_versions e join neo_private.campaigns c on c.id=e.campaign_id where e.source_id=target_key
  and (c.status<>'draft' or c.popup_enabled or c.push_requested or c.whatsapp_enabled
  or exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=e.editor_id)
  or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=e.editor_id)
  or exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=e.editor_id)))
 then raise exception 'connect_ai_copy_unexpected_delivery' using errcode='55000';end if;
 return result;
end $fn$;
revoke all on function public.neo_connect_ai_copy_text_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_copy_text_v1(uuid,jsonb) to authenticated;
do $verify$ begin
 if (select copy_text_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','public.neo_connect_ai_copy_text_v1(uuid,jsonb)','execute')
 or not has_function_privilege('authenticated','public.neo_connect_ai_copy_text_v1(uuid,jsonb)','execute')
 then raise exception 'copy_text_grants_invalid';end if;
end $verify$;

