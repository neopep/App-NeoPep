-- Roll back both App Teste integration migrations; do not delete campaign rows.
-- Refuse rollback while private-format publications exist: cancel/archive and review separately.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if md5(pg_get_functiondef('public.neo_campaign_test_admin_v1(text,jsonb)'::regprocedure))<>'b94fdf0915fca57bb44f354eca68a7f1' then raise exception 'campaign_contract_changed';end if;
 if md5(pg_get_functiondef('public.neo_campaign_product_publication_check_v1(uuid,integer)'::regprocedure))<>'801691c457c37fae11f242b856e01405' then raise exception 'campaign_contract_changed';end if;
 if md5(pg_get_functiondef('public.neo_campaign_test_visit_v1(text,uuid)'::regprocedure))<>'ca8a16551024fb58e14b08fc1e376d87' then raise exception 'campaign_contract_changed';end if;
 if exists(select 1 from neo_private.campaign_test_batches b where exists(select 1 from jsonb_array_elements(coalesce(b.rich_blocks,'[]')) x where x->>'type'='product_draft')) then raise exception 'campaign_private_batches_require_review';end if;
end
$guard$;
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
 version neo_private.campaign_editor_versions%rowtype;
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
  return jsonb_build_object('enabled',allowed,'destinations',(select count(*) from neo_private.campaign_test_accounts where enabled),
   'rich_popup',true,'audience_key',(select md5(coalesce(string_agg(user_id::text,',' order by user_id),'')) from neo_private.campaign_test_accounts where enabled));
 end if;

 if p_action='status' then
  return coalesce((select jsonb_agg(to_jsonb(entry) order by entry.starts_at desc) from (
   select b.id,b.title,b.starts_at,b.cancelled_at,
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
    or (p_data-ARRAY['request_id','editor_id','revision','local_time','confirmed','destination_count','audience_key'])<>'{}'::jsonb then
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
 select * into version from neo_private.campaign_editor_versions v where v.editor_id=editor and v.owner_id=actor
  order by v.revision desc limit 1;
 if not found or version.revision<>revision_number or version.channel<>'app' then
  raise exception 'campaign_test_revision_unavailable' using errcode='40001';
 end if;
 rendered_blocks:=neo_private.campaign_popup_blocks(actor,version.draft->'blocks');
 select left(coalesce(string_agg(x->>'text',E'\n\n'),''),2000) into body_text from jsonb_array_elements(rendered_blocks) x;
 if btrim(body_text)='' then body_text:='Conteúdo da campanha';end if;
 start_time:=coalesce(neo_private.campaign_wall_time(p_data->>'local_time','America/Sao_Paulo'),now());
 if start_time<now()-interval '1 minute' or start_time>now()+interval '90 days' then
  raise exception 'campaign_test_invalid_schedule' using errcode='22023';
 end if;
 select array_agg(a.user_id order by a.user_id) into destinations from (
  select user_id from neo_private.campaign_test_accounts where enabled order by user_id limit 31 for share
 ) a;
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
end $function$;

CREATE OR REPLACE FUNCTION public.neo_campaign_product_publication_check_v1(p_editor uuid, p_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions;
 block jsonb;
 product jsonb;
 offer jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then
  raise exception 'campaign_editor_revision_changed' using errcode='40001';
 end if;
 for block in select value from jsonb_array_elements(saved.draft->'blocks') loop
  if block->>'type' is distinct from 'product_draft' then continue; end if;
  product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',block->>'ref'));
  if product is null or product->>'visibility' is distinct from 'public'
   or product->'hidden' is distinct from 'false'::jsonb or product->'active' is distinct from 'true'::jsonb
   or coalesce((product->>'stock')::int,0)<=0 or coalesce((product->>'price_cents')::int,0)<=0 then
   return jsonb_build_object('ready',false,'reason','product_unavailable');
  end if;
  offer:=product->'offer';
  if offer is not null and offer->>'valid_until' is not null
   and (offer->>'valid_until')::timestamptz<=statement_timestamp() then
   return jsonb_build_object('ready',false,'reason','offer_expired');
  end if;
  if exists(select 1 from jsonb_array_elements(block->'product_media') photo
   where photo->>'source' is distinct from 'gallery' or not coalesce((product->'gallery') ? (photo->>'path'),false)) then
   return jsonb_build_object('ready',false,'reason','media_revalidation_required');
  end if;
 end loop;
 -- Availability does not establish authorization for publication or delivery.
 return jsonb_build_object('ready',false,'reason','publication_authorization_unavailable');
end;
$function$;

CREATE OR REPLACE FUNCTION public.neo_campaign_test_visit_v1(p_action text, p_batch uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 batch neo_private.campaign_test_batches%rowtype;
begin
 if not neo_private.campaign_test_session() or not public.neo_has_consent('terms') then return null;end if;
 perform 1 from neo_private.campaign_test_config where enabled for share;
 if not found then return null;end if;
 perform 1 from neo_private.campaign_test_accounts where user_id=actor and enabled for share;
 if not found then return null;end if;
 if p_action='next' then
  select b.* into batch from neo_private.campaign_test_batches b
  join neo_private.campaign_test_recipients r on r.batch_id=b.id
  where r.user_id=actor and neo_private.campaign_test_popup_eligible(b,now())
   and r.display_count<coalesce((b.app_settings->>'max_views')::int,1)
   and (r.displayed_at is null or r.displayed_at<=now()-make_interval(hours=>coalesce((b.app_settings->>'frequency_hours')::int,24)))
   and (r.offered_at is null or r.offered_at<=now()-interval '60 seconds')
  order by coalesce((b.app_settings->>'priority')::int,0) desc,b.starts_at,b.id limit 1 for share of b for update of r skip locked;
  if not found then return null;end if;
  update neo_private.campaign_test_recipients set offered_at=now() where batch_id=batch.id and user_id=actor;
  return jsonb_build_object('id',batch.id,'title',batch.title,'body',batch.body,'blocks',batch.rich_blocks);
 elsif p_action='displayed' then
  select * into batch from neo_private.campaign_test_batches b where b.id=p_batch and neo_private.campaign_test_popup_eligible(b,now()) for share;
  if not found then return 'false'::jsonb;end if;
  update neo_private.campaign_test_recipients set displayed_at=now(),display_count=display_count+1
   where batch_id=p_batch and user_id=actor and offered_at is not null and offered_at>now()-interval '5 minutes'
    and (displayed_at is null or offered_at>displayed_at)
    and display_count<coalesce((batch.app_settings->>'max_views')::int,1);
  return to_jsonb(found);
 end if;
 return null;
end $function$;
drop function neo_private.campaign_product_app_delivery(uuid,jsonb);
drop function neo_private.campaign_product_app_blocks(uuid,jsonb);
notify pgrst,'reload schema';
commit;
