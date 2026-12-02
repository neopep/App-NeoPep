-- Coordinated release order: this migration BEFORE media-consent and app-consent-copy.
-- App writer baseline hash is intentionally the installed, pre-upgrade hash.
-- Do not execute original batch-preview candidate as well.
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
-- Candidate: bounded atomic text batches and recurrence previews in Production.
-- No schedule, dispatch, push, popup activation or changes to native functions.

do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)'::regprocedure)) is distinct from 'ee655cd06f56c0995be209b434dd33df'
 or md5(pg_get_functiondef('public.neo_connect_ai_app_text_draft_v1(uuid,text,jsonb)'::regprocedure)) is distinct from '8b4749fd18115c2cd4444e692462b623'
 or md5(pg_get_functiondef('neo_private.campaign_app_draft_dates(jsonb,timestamp with time zone)'::regprocedure)) is distinct from '478975d9da62eb0c09b7811dbe68606f'
 or md5(pg_get_functiondef('public.neo_campaign_weekly_v1(text,jsonb)'::regprocedure)) is distinct from '65f4b0c46db61d1abf357dabd36ba25c'
 or to_regprocedure('public.neo_connect_ai_text_batch_v1(uuid,jsonb)') is not null
 or to_regprocedure('public.neo_connect_ai_recurrence_preview_v1(uuid,jsonb)') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name in ('text_batch_enabled','recurrence_preview_enabled'))
 then raise exception 'batch_preview_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column text_batch_enabled boolean not null default false,
 add column recurrence_preview_enabled boolean not null default false;
create function public.neo_connect_ai_text_batch_v1(p_connection_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); ch text; cid uuid; item jsonb; r jsonb; results jsonb:='[]'::jsonb; ids uuid[]:='{}'; reqs uuid[]:='{}'; pid uuid; rid uuid; rev integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or (p_data-array['channel','campaign_id','items'])<>'{}'::jsonb or coalesce(p_data->>'channel','') not in ('app','whatsapp') or jsonb_typeof(p_data->'items') is distinct from 'array' then raise exception 'batch_invalid' using errcode='22023';end if;
 ch:=p_data->>'channel';cid:=(p_data->>'campaign_id')::uuid;
 if cid is null or jsonb_array_length(p_data->'items') not between 1 and 6 or octet_length(p_data::text)>180000 then raise exception 'batch_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and drafts_enabled and text_batch_enabled and (ch='whatsapp' or (app_read_enabled and app_drafts_enabled)) for share;
 if not found then raise exception 'batch_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read','campaigns:drafts']::text[] and (ch='whatsapp' or c.scopes @> array['campaigns:app-drafts']::text[]) for share of c,s;
 if not found then raise exception 'batch_scope_required' using errcode='42501';end if;
 -- Validate the complete batch before saving, native writers validate each payload.
 for item in select value from jsonb_array_elements(p_data->'items') loop
  if jsonb_typeof(item) is distinct from 'object' or (item-array['publication_id','request_id','revision','draft'])<>'{}'::jsonb or jsonb_typeof(item->'revision') is distinct from 'number' or jsonb_typeof(item->'draft') is distinct from 'object' then raise exception 'batch_invalid' using errcode='22023';end if;
  pid:=(item->>'publication_id')::uuid;rid:=(item->>'request_id')::uuid;rev:=(item->>'revision')::integer;
  if pid is null or rid is null or rev is null or rev<0 or pid=any(ids) or rid=any(reqs) then raise exception 'batch_duplicate_or_invalid' using errcode='22023';end if;
  ids:=array_append(ids,pid);reqs:=array_append(reqs,rid);
 end loop;
 -- One parent lock serializes same-channel batch writes with native Central.
 if ch='app' then
  perform 1 from neo_private.campaign_app_groups where campaign_id=cid and owner_id=actor and deleted_at is null and archived_at is null and paused_at is null for update;
 else
  perform 1 from neo_private.campaign_central_groups where campaign_id=cid and owner_id=actor and deleted_at is null and archived_at is null and paused_at is null for update;
 end if;
 if not found then raise exception 'batch_parent_locked' using errcode='55000';end if;
 for item in select value from jsonb_array_elements(p_data->'items') loop
  r:=case when ch='app' then public.neo_connect_ai_app_text_draft_v1(p_connection_id,'save',item||jsonb_build_object('campaign_id',cid))
   else public.neo_connect_ai_text_draft_v1(p_connection_id,'save',item||jsonb_build_object('campaign_id',cid)) end;
  if (r->>'revision')::integer is distinct from (item->>'revision')::integer+1 then raise exception 'batch_not_confirmed' using errcode='55000';end if;
  results:=results||jsonb_build_array(jsonb_build_object('publication_id',item->'publication_id','revision',r->'revision','status','draft_saved_or_reused'));
 end loop;
 return jsonb_build_object('campaign_id',cid,'channel',ch,'results',results);
end $fn$;
create function public.neo_connect_ai_recurrence_preview_v1(p_connection_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid(); ch text; cid uuid; pid uuid; eid uuid; rev integer; v neo_private.campaign_editor_versions; dates jsonb; rule jsonb;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' or not coalesce(neo_private.campaign_admin_allowed(),false) then raise exception 'connect_ai_admin_required' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or (p_data-array['channel','campaign_id','publication_id','source_revision','rule'])<>'{}'::jsonb or coalesce(p_data->>'channel','') not in ('app','whatsapp') or jsonb_typeof(p_data->'source_revision') is distinct from 'number' or jsonb_typeof(p_data->'rule') is distinct from 'object' then raise exception 'preview_invalid' using errcode='22023';end if;
 ch:=p_data->>'channel';cid:=(p_data->>'campaign_id')::uuid;pid:=(p_data->>'publication_id')::uuid;rev:=(p_data->>'source_revision')::integer;rule:=p_data->'rule';
 if cid is null or pid is null or rev is null or rev<1 or octet_length(rule::text)>4000 then raise exception 'preview_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and recurrence_preview_enabled and (ch='whatsapp' or app_read_enabled) for share;
 if not found then raise exception 'preview_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now() and c.scopes @> array['campaigns:read']::text[] for share of c,s;
 if not found then raise exception 'preview_scope_required' using errcode='42501';end if;
 if ch='app' then
  perform 1 from neo_private.campaign_app_groups where campaign_id=cid and owner_id=actor and deleted_at is null and archived_at is null and paused_at is null for share;
  if not found then raise exception 'preview_parent_locked' using errcode='42501';end if;
  select id into eid from neo_private.campaign_app_publications where id=pid and campaign_id=cid and deleted_at is null for share;
 else
  perform 1 from neo_private.campaign_central_groups where campaign_id=cid and owner_id=actor and deleted_at is null and archived_at is null and paused_at is null for share;
  if not found then raise exception 'preview_parent_locked' using errcode='42501';end if;
  select editor_id into eid from neo_private.campaign_central_publications where id=pid and campaign_id=cid and deleted_at is null for share;
 end if;
 if eid is null then raise exception 'preview_source_not_found' using errcode='42501';end if;
 select * into v from neo_private.campaign_editor_versions where editor_id=eid and owner_id=actor and channel=ch and source_id=cid order by revision desc limit 1;
 if not found or v.revision is distinct from rev then raise exception 'preview_revision_changed' using errcode='40001';end if;
 -- Shared subset of both native recurrence contracts: daily 1..8 times,
 -- weekly one time or day_times, at most 24 occurrences, horizon 89 days.
 dates:=neo_private.campaign_app_draft_dates(rule,statement_timestamp());
 if jsonb_array_length(dates)=0 then raise exception 'preview_no_dates' using errcode='22023';end if;
 if ch='app' and nullif(v.draft#>>'{app_settings,ends_local}','') is not null and exists(select 1 from jsonb_array_elements_text(dates) x where x>=v.draft#>>'{app_settings,ends_local}') then raise exception 'preview_after_end' using errcode='22023';end if;
 return jsonb_build_object('channel',ch,'campaign_id',cid,'publication_id',pid,'source_revision',rev,'timezone','America/Sao_Paulo','dates',dates,'count',jsonb_array_length(dates),'preview_only',true,'destination_verified',false,'native_action',case when ch='app' then 'repeat_drafts' else 'schedule' end);
end $fn$;
revoke all on function public.neo_connect_ai_text_batch_v1(uuid,jsonb),public.neo_connect_ai_recurrence_preview_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_text_batch_v1(uuid,jsonb),public.neo_connect_ai_recurrence_preview_v1(uuid,jsonb) to authenticated;
do $verify$ begin
 if (select text_batch_enabled or recurrence_preview_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','public.neo_connect_ai_text_batch_v1(uuid,jsonb)','execute')
 or has_function_privilege('anon','public.neo_connect_ai_recurrence_preview_v1(uuid,jsonb)','execute') then raise exception 'batch_preview_grants_invalid';end if;
end $verify$;
