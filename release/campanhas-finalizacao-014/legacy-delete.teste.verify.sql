-- Teste, candidato para revisão. Não execute durante o build.
begin;
set local lock_timeout='5s';

-- Receipts and revisions stay intact. The parent is locked by the existing Central RPC.
create function neo_private.campaign_app_stop_deliveries_014(p_campaign uuid,p_publication uuid,p_owner uuid)
returns void language plpgsql set search_path='' as $fn$
declare publication_key uuid;
begin
 for publication_key in
  select p.id from neo_private.campaign_app_publications p
   where p.campaign_id=p_campaign and (p_publication is null or p.id=p_publication)
   order by p.id
 loop
  perform pg_advisory_xact_lock(hashtextextended('neo-campaign-test:'||publication_key,0));
  update neo_private.campaign_test_batches b set cancelled_at=statement_timestamp()
   where b.editor_id=publication_key and b.owner_id=p_owner and b.cancelled_at is null
     and neo_private.campaign_test_end(b)>statement_timestamp();
 end loop;
end
$fn$;
revoke all on function neo_private.campaign_app_stop_deliveries_014(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- App-only historical rows: ownership from immutable editor revisions, never from a title.
create function neo_private.campaign_app_legacy_action_014(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path to 'pg_catalog' as $legacy$
declare actor uuid:=auth.uid(); k uuid; ed uuid; row_state text; out_data jsonb:='[]'::jsonb; eligible boolean; linked boolean; 
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false) or coalesce(auth.jwt()->>'iss','')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1' then raise exception 'campaign_app_admin_required' using errcode='42501';end if;
 if p_action='legacy_states' then
  if jsonb_typeof(p_data->'ids') is distinct from 'array' or jsonb_array_length(p_data->'ids')>50 then raise exception 'legacy_ids_invalid' using errcode='22023';end if;
 elsif p_action='delete_legacy' then
  if p_data->'confirmed' is distinct from 'true'::jsonb or p_data->>'campaign_id' is null then raise exception 'legacy_confirmation_required' using errcode='22023';end if;
 else raise exception 'legacy_action_invalid' using errcode='22023';end if;
 for k in select value::uuid from jsonb_array_elements_text(case when p_action='legacy_states' then p_data->'ids' else jsonb_build_array(p_data->>'campaign_id') end) loop
  select c.status into row_state from neo_private.campaigns c where c.id=k and not c.structured_review_only and not c.whatsapp_enabled and (c.popup_enabled or c.push_requested)
   and not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=k)
   and not exists(select 1 from neo_private.campaign_central_groups g where g.campaign_id=k)
   and not exists(select 1 from neo_private.campaign_manual_ownership m where m.campaign_id=k);
  if not found then if p_action='delete_legacy' then raise exception 'legacy_app_unavailable' using errcode='42501';end if;continue;end if;
  ed:=null;
  select v.editor_id into ed from neo_private.campaign_editor_versions v where v.campaign_id=k and v.owner_id=actor and v.channel='app' order by v.revision desc limit 1;
  eligible:=ed is not null and not exists(select 1 from neo_private.campaign_editor_versions v where (v.campaign_id=k or v.source_id=k) and (v.owner_id<>actor or v.channel<>'app' or v.editor_id<>ed));
  linked:=exists(select 1 from neo_private.campaign_app_publications p where p.id=ed);
  eligible:=eligible and not linked;
  if p_action='legacy_states' then
   out_data:=out_data||jsonb_build_array(jsonb_build_object('id',k,'status',row_state,'deleted',row_state='archived' and eligible,'can_delete',eligible and row_state<>'archived','linked_publication',linked));
  else
   if not eligible then raise exception 'legacy_app_owner_required' using errcode='42501';end if;
   
   perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||ed,0));
   perform 1 from neo_private.campaigns c where c.id=k and not c.structured_review_only and not c.whatsapp_enabled and (c.popup_enabled or c.push_requested) and not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=k) and not exists(select 1 from neo_private.campaign_central_groups g where g.campaign_id=k) and not exists(select 1 from neo_private.campaign_manual_ownership m where m.campaign_id=k) for update;
   if not found or not exists(select 1 from neo_private.campaign_editor_versions v where v.campaign_id=k and v.owner_id=actor and v.editor_id=ed and v.channel='app') or exists(select 1 from neo_private.campaign_editor_versions v where (v.campaign_id=k or v.source_id=k) and (v.owner_id<>actor or v.channel<>'app' or v.editor_id<>ed)) then raise exception 'legacy_app_changed' using errcode='40001';end if;
   if exists(select 1 from neo_private.campaign_app_publications p where p.id=ed) then raise exception 'legacy_link_changed' using errcode='40001';end if;
   update neo_private.campaigns set status='archived',updated_at=statement_timestamp() where id=k and status<>'archived';
   return jsonb_build_object('ok',true,'deleted',true);
  end if;
 end loop;
 return out_data;
end $legacy$;
revoke all on function neo_private.campaign_app_legacy_action_014(text,jsonb) from public,anon,authenticated,service_role;

do $patch$
declare central text:=pg_get_functiondef('neo_private.campaign_app_central(text,jsonb)'::regprocedure);
 test_admin text:=pg_get_functiondef('public.neo_campaign_test_admin_v1(text,jsonb)'::regprocedure);
begin
 if md5(central)<>'8a06e01ba900571424e953f8c8921864'
 or md5(test_admin)<>'b94fdf0915fca57bb44f354eca68a7f1' then raise exception 'campaign_app_contract_changed';end if;
 central:=replace(central,$old$ if p_action='pause_capabilities' then$old$,$new$ if p_action in ('legacy_states','delete_legacy') then return neo_private.campaign_app_legacy_action_014(p_action,p_data);end if;
 if p_action='pause_capabilities' then$new$);
 central:=replace(central,$old$title_text text; result jsonb; draft_data jsonb;$old$,$new$title_text text; result jsonb; draft_data jsonb; old_batch uuid;  replaced_revision integer;$new$);
 central:=replace(central,$old$ if p_action='pause_capabilities' then$old$,$new$ if p_action='schedule_edit_capabilities' then return jsonb_build_object('enabled',true);end if;
 if p_action='pause_capabilities' then$new$);
 central:=replace(central,$old$ if not found or parent.deleted_at is not null then$old$,$new$ if found and parent.deleted_at is not null and p_action='delete' and p_data->'confirmed'='true'::jsonb then return '{}'::jsonb;end if;
 if not found or parent.deleted_at is not null then$new$);
 central:=replace(central,$old$  if exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_test_batches b on b.editor_id=p.id where p.campaign_id=campaign_key and b.cancelled_at is null and neo_private.campaign_test_end(b)>now())$old$,$new$  if p_action='delete' then perform neo_private.campaign_app_stop_deliveries_014(campaign_key,null,actor);end if;
  if p_action='archive' and exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_test_batches b on b.editor_id=p.id where p.campaign_id=campaign_key and b.cancelled_at is null and neo_private.campaign_test_end(b)>now())$new$);
 central:=replace(central,$old$ if parent.archived_at is not null or pub.deleted_at is not null then$old$,$new$ if p_action='delete_publication' and pub.deleted_at is not null and p_data->'confirmed'='true'::jsonb then return '{}'::jsonb;end if;
 if parent.archived_at is not null or pub.deleted_at is not null then$new$);
 central:=replace(central,$old$  if exists(select 1 from neo_private.campaign_test_batches b where b.editor_id=pub.id and b.cancelled_at is null and neo_private.campaign_test_end(b)>now()) then raise exception 'campaign_app_pending_batches' using errcode='55000';end if;$old$,$new$  perform neo_private.campaign_app_stop_deliveries_014(campaign_key,pub.id,actor);$new$);
 central:=replace(central,$old$'id',b.id,'due_at',b.starts_at,'cancelled_at',b.cancelled_at,$old$,$new$'id',b.id,'due_at',b.starts_at,'cancelled_at',b.cancelled_at,
     'origin',case when b.intent->>'local_time' is null then 'publish' else 'schedule' end,$new$);
 central:=replace(central,$old$ if p_action in ('save','duplicate') then$old$,$new$ if p_action='replace_schedule' then
  old_batch:=(p_data->>'batch_id')::uuid;
  if pub.id is null or parent.paused_at is not null or old_batch is null or request_key is null
    or p_data->'confirmed' is distinct from 'true'::jsonb or jsonb_typeof(p_data->'draft') is distinct from 'object'
    or neo_private.campaign_wall_time(p_data->'draft'->>'planned_local','America/Sao_Paulo') is null
  then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('neo-campaign-test:'||pub.id,0));
  -- Same request ID and immutable payload allow recovery after a lost response.
  select e.revision into replaced_revision from neo_private.campaign_editor_versions e
   join neo_private.campaign_test_batches b on b.id=request_key and b.editor_id=e.editor_id and b.revision=e.revision and b.owner_id=actor
   where e.request_id=request_key and e.owner_id=actor and e.editor_id=pub.id and e.draft=p_data->'draft'
    and b.intent->>'local_time'=p_data->'draft'->>'planned_local' and b.intent->'destination_count'=p_data->'destination_count' and b.intent->'audience_key'=p_data->'audience_key'
    and exists(select 1 from neo_private.campaign_test_batches prior where prior.id=old_batch and prior.editor_id=pub.id
     and prior.owner_id=actor and prior.revision=(p_data->>'revision')::int and prior.cancelled_at is not null);
  if found then return jsonb_build_object('batch_id',request_key,'revision',replaced_revision);end if;
  if neo_private.campaign_wall_time(p_data->'draft'->>'planned_local','America/Sao_Paulo')<=clock_timestamp()
  then raise exception 'campaign_schedule_invalid' using errcode='22023';end if;
  perform 1 from neo_private.campaign_test_batches b
   where b.id=old_batch and b.editor_id=pub.id and b.owner_id=actor and b.revision=latest.revision
     and b.cancelled_at is null and b.starts_at>clock_timestamp();
  if not found or latest.revision is distinct from (p_data->>'revision')::int
    or exists(select 1 from neo_private.campaign_test_recipients i where i.batch_id=old_batch and i.displayed_at is not null)
    or exists(select 1 from neo_private.campaign_test_batches b where b.editor_id=pub.id and b.id<>old_batch
        and b.cancelled_at is null and neo_private.campaign_test_end(b)>statement_timestamp())
  then raise exception 'campaign_app_schedule_changed' using errcode='40001';end if;
  perform public.neo_campaign_test_admin_v1('cancel',jsonb_build_object('batch_id',old_batch));
  result:=public.neo_campaign_editor_v1('save',jsonb_build_object('channel','app','editor_id',pub.id,'request_id',request_key,
    'revision',latest.revision,'source_id',campaign_key,'draft',p_data->'draft'));
  replaced_revision:=(result->>'revision')::int;
  perform public.neo_campaign_test_admin_v1('publish',jsonb_build_object('editor_id',pub.id,'revision',replaced_revision,'request_id',request_key,
    'confirmed',true,'local_time',p_data->'draft'->>'planned_local',
    'destination_count',p_data->'destination_count','audience_key',p_data->'audience_key'));
  return jsonb_build_object('batch_id',request_key,'revision',replaced_revision);
 end if;
 if p_action in ('save','duplicate') then$new$);
 if strpos(central,'schedule_edit_capabilities')=0 or strpos(central,'campaign_app_schedule_changed')=0
 or strpos(central,'stop_deliveries_014(campaign_key,pub.id,actor)')=0
 then raise exception 'campaign_app_patch_failed';end if;
 execute central;
end
$patch$;
notify pgrst,'reload schema';

do $verify$
declare actor uuid; parent uuid; ed uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); planned text; d jsonb; r jsonb; k uuid; 
begin
 select owner_id into strict actor from neo_private.campaign_wa_test_config where singleton;
 perform set_config('request.jwt.claim.sub',actor::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1')::text,true);
 k:=(public.neo_campaign_admin('save',null,jsonb_build_object('title','Fixture legacy 014','body','Fixture','popup_enabled',true,'whatsapp_enabled',false,'push_requested',false,'structured_review_only',false))->>'id')::uuid;
 insert into neo_private.campaign_editor_versions(editor_id,revision,request_id,campaign_id,owner_id,channel,draft) values(ed,1,req,k,actor,'app','{}');
 r:=public.neo_campaign_central_v1('app_legacy_states',jsonb_build_object('ids',jsonb_build_array(k)));
 if r->0->'can_delete' is distinct from 'true'::jsonb then raise exception 'legacy_not_eligible';end if;
 begin perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',false));raise exception 'confirmation_bypassed';exception when sqlstate '22023' then null;end;
 perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',true));
 if not exists(select 1 from neo_private.campaigns where id=k and status='archived') then raise exception 'legacy_not_archived';end if;
 
 if public.neo_campaign_central_v1('app_legacy_states',jsonb_build_object('ids',jsonb_build_array(k)))->0->'deleted' is distinct from 'true'::jsonb then raise exception 'legacy_still_visible';end if;
 perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',true));
end $verify$;
select true as legacy_delete_passed; rollback;