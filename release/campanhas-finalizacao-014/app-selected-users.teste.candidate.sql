begin;
do $guard$ begin
 if md5(pg_get_functiondef('neo_private.campaign_app_settings_valid(jsonb)'::regprocedure))<>'b3817c2884ab8a655aaf3ff42cd9cc8a' then raise exception 'Definição inesperada: neo_private.campaign_app_settings_valid(jsonb)';end if;
 if md5(pg_get_functiondef('public.neo_campaign_test_admin_v1(text,jsonb)'::regprocedure))<>'b94fdf0915fca57bb44f354eca68a7f1' then raise exception 'Definição inesperada: public.neo_campaign_test_admin_v1(text,jsonb)';end if;
end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_app_settings_valid(s jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when jsonb_typeof(s) is distinct from 'object' then false else coalesce(
  (s-array['audience','targets','popup_enabled','push_requested','frequency_hours','max_views','priority','weekdays','opens_at','closes_at','ends_local'])='{}'::jsonb
  and s->>'audience' in ('all','plan','segment','users')
  and jsonb_typeof(s->'targets')='array'
  and case when jsonb_typeof(s->'targets')='array' then jsonb_array_length(s->'targets')<=20
    and (s->>'audience'<>'users' or (select count(distinct x) from jsonb_array_elements_text(s->'targets') x)=jsonb_array_length(s->'targets'))
    and (s->>'audience'='all' and jsonb_array_length(s->'targets')=0 or s->>'audience'<>'all' and jsonb_array_length(s->'targets')>=1)
    and not exists(select 1 from jsonb_array_elements(s->'targets') x where jsonb_typeof(x)<>'string'
     or (s->>'audience'='plan' and x#>>'{}' !~ '^[A-Za-z0-9_.-]{1,50}$')
     or (s->>'audience'='users' and x#>>'{}' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
     or (s->>'audience'='segment' and x#>>'{}' not in ('recent','established','community')))
    else false end
  and jsonb_typeof(s->'popup_enabled')='boolean' and jsonb_typeof(s->'push_requested')='boolean'
  and (s->'popup_enabled'='true'::jsonb or s->'push_requested'='true'::jsonb)
  and case when s->>'frequency_hours'~'^[0-9]{1,4}$' then (s->>'frequency_hours')::int between 1 and 8760 else false end
  and case when s->>'max_views'~'^[0-9]{1,3}$' then (s->>'max_views')::int between 1 and 100 else false end
  and case when s->>'priority'~'^[0-9]{1,3}$' then (s->>'priority')::int between 0 and 100 else false end
  and case when jsonb_typeof(s->'weekdays')='array' then jsonb_array_length(s->'weekdays') between 1 and 7
   and not exists(select 1 from jsonb_array_elements_text(s->'weekdays') d where d is null or d!~'^[0-6]$') else false end
  and s->>'opens_at'~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
  and s->>'closes_at'~'^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
  and s->>'opens_at'<s->>'closes_at'
  and (coalesce(s->>'ends_local','')='' or s->>'ends_local'~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'),false) end
$function$
;
CREATE OR REPLACE FUNCTION public.neo_campaign_test_admin_v1(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 allowed boolean;
 batch neo_private.campaign_test_batches%rowtype;
 version neo_private.campaign_editor_versions%rowtype; private_version neo_private.campaign_product_revisions%rowtype; private_format boolean:=false; replaces uuid; replaced neo_private.campaign_test_batches%rowtype;
 request_key uuid;
 editor uuid;
 revision_number int;
 start_time timestamptz;
 body_text text;
 rendered_blocks jsonb;
 settings jsonb;
 end_time timestamptz;
 destinations uuid[];
begin
 if not neo_private.campaign_test_session() or not coalesce(neo_private.campaign_admin_allowed(),false) then
  raise exception 'campaign_test_admin_required' using errcode='42501';
 end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'invalid_payload' using errcode='22023';end if;
 select enabled into strict allowed from neo_private.campaign_test_config for share;
 if p_action='diagnostics' then
  return (select jsonb_build_object('enabled',allowed,'destinations',count(*),'rich_popup',true,
   'audience_key',md5(coalesce(string_agg(user_id::text,',' order by user_id),'')))
   from neo_private.campaign_test_accounts where enabled and
    (not (p_data ? 'users') or coalesce(p_data->'users' ? user_id::text,false)));
 end if;

 if p_action='status' then
  return coalesce((select jsonb_agg(to_jsonb(entry) order by entry.starts_at desc) from (
   select b.id,b.title,b.starts_at,b.cancelled_at,b.revision,
    exists(select 1 from neo_private.campaign_product_revisions v where v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=b.owner_id) as private_format,
    (select coalesce(jsonb_agg(jsonb_build_object('account_id',r.user_id,
     'status',case when r.displayed_at is not null then 'displayed'
      when b.cancelled_at is not null then 'cancelled'
      when a.enabled is distinct from true then 'revoked'
      when not allowed then 'paused'
      when b.starts_at>now() then 'scheduled'
      when neo_private.campaign_test_end(b)<=now() then 'expired'
      when r.offered_at is not null then 'offered' else 'available' end,
     'displayed_at',r.displayed_at) order by r.user_id),'[]')
     from neo_private.campaign_test_recipients r left join neo_private.campaign_test_accounts a on a.user_id=r.user_id
     where r.batch_id=b.id) as recipients
   from neo_private.campaign_test_batches b where b.owner_id=actor and b.editor_id=(p_data->>'editor_id')::uuid
   order by b.starts_at desc limit 20
  ) entry),'[]');
 end if;

 if p_action='cancel' then
  select * into batch from neo_private.campaign_test_batches where id=(p_data->>'batch_id')::uuid and owner_id=actor for update;
  if not found then raise exception 'campaign_test_batch_unavailable' using errcode='42501';end if;
  update neo_private.campaign_test_batches set cancelled_at=now() where id=batch.id and cancelled_at is null;
  return jsonb_build_object('ok',true);
 end if;

 if p_action is distinct from 'publish' or p_data->'confirmed' is distinct from 'true'::jsonb
    or (p_data-ARRAY['request_id','editor_id','revision','local_time','confirmed','destination_count','audience_key','replaces_batch'])<>'{}'::jsonb then
  raise exception 'campaign_test_confirmation_required' using errcode='22023';
 end if;
 request_key:=(p_data->>'request_id')::uuid;
 editor:=(p_data->>'editor_id')::uuid;
 revision_number:=(p_data->>'revision')::int;
 if request_key is null or editor is null or revision_number is null then raise exception 'campaign_test_invalid_intent' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('neo-campaign-test:'||editor,0));
 select * into batch from neo_private.campaign_test_batches where id=request_key;
 if found then
  if (batch.owner_id,batch.intent) is distinct from (actor,p_data) then raise exception 'campaign_test_request_conflict' using errcode='23505';end if;
  return jsonb_build_object('batch_id',batch.id);
 end if;
 if not allowed then raise exception 'campaign_test_disabled' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('campaign-product:'||editor,0));
 select * into private_version from neo_private.campaign_product_revisions v where v.editor_id=editor
  order by v.revision desc limit 1;
 if found then
  private_format:=true;
  if private_version.owner_id is distinct from actor or private_version.revision<>revision_number or private_version.channel<>'app'
   or not neo_private.campaign_parent_enabled(editor,'app')
   or exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
      where p.id=editor and g.owner_id is distinct from actor)
   or (p_data->>'local_time' is not null and p_data->>'local_time' is distinct from private_version.draft->>'planned_local')
  then raise exception 'campaign_test_revision_unavailable' using errcode='40001';end if;
  version.draft:=private_version.draft;
  rendered_blocks:=neo_private.campaign_product_app_blocks(actor,version.draft->'blocks');
  replaces:=(p_data->>'replaces_batch')::uuid;
  if replaces is not null then
   select * into replaced from neo_private.campaign_test_batches b where b.id=replaces and b.owner_id=actor and b.editor_id=editor for update;
   if not found or replaced.cancelled_at is not null or replaced.starts_at<=clock_timestamp()
    or replaced.revision>=revision_number or p_data->>'local_time' is null
    or not exists(select 1 from neo_private.campaign_product_revisions r where r.editor_id=editor and r.revision=replaced.revision and r.owner_id=actor)
   then raise exception 'campaign_schedule_replace_unavailable' using errcode='40001';end if;
   update neo_private.campaign_test_batches set cancelled_at=now() where id=replaced.id;
  end if;
  if exists(select 1 from neo_private.campaign_test_batches b where b.editor_id=editor and b.cancelled_at is null and b.starts_at>clock_timestamp())
  then raise exception 'campaign_pending_schedule_exists' using errcode='55000';end if;
 else
  if p_data ? 'replaces_batch' then raise exception 'campaign_schedule_replace_private_only' using errcode='22023';end if;
  select * into version from neo_private.campaign_editor_versions v where v.editor_id=editor and v.owner_id=actor
   order by v.revision desc limit 1;
  if not found or version.revision<>revision_number or version.channel<>'app' then
   raise exception 'campaign_test_revision_unavailable' using errcode='40001';
  end if;
  rendered_blocks:=neo_private.campaign_popup_blocks(actor,version.draft->'blocks');
 end if;
 select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into body_text from jsonb_array_elements(rendered_blocks) x where x->>'type' is distinct from 'product_draft';
 if btrim(body_text)='' then body_text:='Conteúdo da campanha';end if;
 start_time:=coalesce(neo_private.campaign_wall_time(p_data->>'local_time','America/Sao_Paulo'),now());
 if start_time<now()-interval '1 minute' or start_time>now()+interval '90 days'
   or (private_format and p_data->>'local_time' is not null and start_time<=clock_timestamp()) then
  raise exception 'campaign_test_invalid_schedule' using errcode='22023';
 end if;
 select array_agg(a.user_id order by a.user_id) into destinations from (
   select user_id from neo_private.campaign_test_accounts where enabled
    and ((version.draft->'app_settings'->>'audience') is distinct from 'users' or
     coalesce(version.draft->'app_settings'->'targets' ? user_id::text,false))
    order by user_id limit 31 for share
 ) a;
 if version.draft->'app_settings'->>'audience'='users'
    and coalesce(cardinality(destinations),0)<>jsonb_array_length(version.draft->'app_settings'->'targets')
 then raise exception 'campaign_selected_users_not_allowlisted' using errcode='42501';end if;
 if coalesce(cardinality(destinations),0) not between 1 and 30 then raise exception 'campaign_test_accounts_required' using errcode='22023';end if;
 if (p_data->>'destination_count')::int is distinct from cardinality(destinations)
    or p_data->>'audience_key' is distinct from md5(array_to_string(destinations,',')) then
  raise exception 'campaign_test_accounts_changed' using errcode='40001';
 end if;
 settings:=version.draft->'app_settings';
 if settings is not null and (not neo_private.campaign_app_settings_valid(settings) or settings->'popup_enabled' is distinct from 'true'::jsonb) then
  raise exception 'campaign_test_popup_settings_required' using errcode='22023';end if;
 if nullif(settings->>'ends_local','') is not null then
  end_time:=neo_private.campaign_wall_time(settings->>'ends_local','America/Sao_Paulo');
  if end_time<=start_time or end_time>start_time+interval '90 days' then raise exception 'campaign_test_invalid_end' using errcode='22023';end if;
 end if;
 insert into neo_private.campaign_test_batches(id,owner_id,editor_id,revision,intent,title,body,starts_at,app_settings,ends_at,rich_blocks)
 values(request_key,actor,editor,revision_number,p_data,version.draft->>'title',body_text,start_time,settings,end_time,rendered_blocks);
 insert into neo_private.campaign_test_recipients(batch_id,user_id) select request_key,unnest(destinations);
 return jsonb_build_object('batch_id',request_key);
end $function$
;
create function neo_private.campaign_selected_users_ready_014() returns boolean
language sql immutable set search_path=pg_catalog as $$select true$$;
revoke all on function neo_private.campaign_selected_users_ready_014() from public,anon,authenticated;
commit;
