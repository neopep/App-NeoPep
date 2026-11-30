-- Produção, candidato para revisão. Não execute durante o build.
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
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||publication_key,0));
  with stopped as (
   update neo_private.campaigns c set status='paused',updated_at=statement_timestamp()
   from neo_private.campaign_app_official_batches b
   where b.editor_id=publication_key and b.owner_id=p_owner and b.publication_campaign_id=c.id
     and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>statement_timestamp()
     and c.status='active'
   returning b.id
  ) update neo_private.campaign_dispatch_batch b
    set cancelled_at=statement_timestamp() from stopped s where b.id=s.id;
 end loop;
end
$fn$;
revoke all on function neo_private.campaign_app_stop_deliveries_014(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- App-only historical rows: ownership from immutable editor revisions, never from a title.
create function neo_private.campaign_app_legacy_action_014(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path to 'pg_catalog' as $legacy$
declare actor uuid:=auth.uid(); k uuid; ed uuid; row_state text; out_data jsonb:='[]'::jsonb; eligible boolean; linked boolean; batch_key uuid; parent_key uuid;
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false) or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1' then raise exception 'campaign_app_admin_required' using errcode='42501';end if;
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
  batch_key:=null;parent_key:=null;
  select b.id,g.campaign_id into batch_key,parent_key from neo_private.campaign_app_official_batches b join neo_private.campaign_app_publications p on p.id=b.editor_id join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id where b.publication_campaign_id=k and b.owner_id=actor and b.editor_id=ed and g.owner_id=actor;
  eligible:=eligible and (not linked or batch_key is not null) and not exists(select 1 from neo_private.campaign_app_official_batches b where b.publication_campaign_id=k and b.id is distinct from batch_key);
  if p_action='legacy_states' then
   out_data:=out_data||jsonb_build_array(jsonb_build_object('id',k,'status',row_state,'deleted',row_state='archived' and eligible,'can_delete',eligible and row_state<>'archived','linked_publication',linked));
  else
   if not eligible then raise exception 'legacy_app_owner_required' using errcode='42501';end if;
   if parent_key is not null then perform 1 from neo_private.campaign_app_groups where campaign_id=parent_key and owner_id=actor for update; if not found then raise exception 'legacy_parent_changed' using errcode='40001';end if;end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||ed,0));
   perform 1 from neo_private.campaigns c where c.id=k and not c.structured_review_only and not c.whatsapp_enabled and (c.popup_enabled or c.push_requested) and not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=k) and not exists(select 1 from neo_private.campaign_central_groups g where g.campaign_id=k) and not exists(select 1 from neo_private.campaign_manual_ownership m where m.campaign_id=k) for update;
   if not found or not exists(select 1 from neo_private.campaign_editor_versions v where v.campaign_id=k and v.owner_id=actor and v.editor_id=ed and v.channel='app') or exists(select 1 from neo_private.campaign_editor_versions v where (v.campaign_id=k or v.source_id=k) and (v.owner_id<>actor or v.channel<>'app' or v.editor_id<>ed)) then raise exception 'legacy_app_changed' using errcode='40001';end if;
   if batch_key is not null then
    update neo_private.campaign_dispatch_batch b set cancelled_at=coalesce(cancelled_at,statement_timestamp()) where b.id=batch_key and b.owner_id=actor and b.editor_id=ed and b.manifest->>'action'='publish_app';
    if not found then raise exception 'legacy_batch_changed' using errcode='40001';end if;
   elsif exists(select 1 from neo_private.campaign_app_publications p where p.id=ed) then raise exception 'legacy_link_changed' using errcode='40001';end if;
   update neo_private.campaigns set status='archived',updated_at=statement_timestamp() where id=k and status<>'archived';
   return jsonb_build_object('ok',true,'deleted',true);
  end if;
 end loop;
 return out_data;
end $legacy$;
revoke all on function neo_private.campaign_app_legacy_action_014(text,jsonb) from public,anon,authenticated,service_role;

do $patch$
declare central text:=pg_get_functiondef('neo_private.campaign_app_central(text,jsonb)'::regprocedure);
 editor text:=pg_get_functiondef('public.neo_campaign_editor_v1(text,jsonb)'::regprocedure);
begin
 if md5(central)<>'9f98333f2e20d9e8bce6a2a0a76ba369'
 or md5(editor)<>'89ec580bc73862526a1c38cf1f3841e0' then raise exception 'campaign_app_contract_changed';end if;
 central:=replace(central,$old$ if p_action='pause_capabilities' then$old$,$new$ if p_action in ('legacy_states','delete_legacy') then return neo_private.campaign_app_legacy_action_014(p_action,p_data);end if;
 if p_action='pause_capabilities' then$new$);
 central:=replace(central,$old$title_text text; result jsonb; draft_data jsonb;$old$,$new$title_text text; result jsonb; draft_data jsonb; old_batch uuid; old_campaign uuid; replaced_revision integer;$new$);
 central:=replace(central,$old$ if p_action='pause_capabilities' then$old$,$new$ if p_action='schedule_edit_capabilities' then return jsonb_build_object('enabled',true);end if;
 if p_action='pause_capabilities' then$new$);
 central:=replace(central,$old$ if not found or parent.deleted_at is not null then$old$,$new$ if found and parent.deleted_at is not null and p_action='delete' and p_data->'confirmed'='true'::jsonb then return '{}'::jsonb;end if;
 if not found or parent.deleted_at is not null then$new$);
 central:=replace(central,$old$  if exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_official_batches b on b.editor_id=p.id where p.campaign_id=campaign_key and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now())$old$,$new$  if p_action='delete' then perform neo_private.campaign_app_stop_deliveries_014(campaign_key,null,actor);end if;
  if p_action='archive' and exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_official_batches b on b.editor_id=p.id where p.campaign_id=campaign_key and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now())$new$);
 central:=replace(central,$old$ if parent.archived_at is not null or pub.deleted_at is not null then$old$,$new$ if p_action='delete_publication' and pub.deleted_at is not null and p_data->'confirmed'='true'::jsonb then return '{}'::jsonb;end if;
 if parent.archived_at is not null or pub.deleted_at is not null then$new$);
 central:=replace(central,$old$  if exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=pub.id and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>now()) then raise exception 'campaign_app_pending_batches' using errcode='55000';end if;$old$,$new$  perform neo_private.campaign_app_stop_deliveries_014(campaign_key,pub.id,actor);$new$);
 central:=replace(central,$old$'id',b.id,'due_at',b.starts_at,'cancelled_at',b.cancelled_at,$old$,$new$'id',b.id,'due_at',b.starts_at,'cancelled_at',b.cancelled_at,
     'origin',(select case when d.manifest->>'local_time' is null then 'publish' else 'schedule' end from neo_private.campaign_dispatch_batch d where d.id=b.id),$new$);
 central:=replace(central,$old$ if p_action in ('save','duplicate') then$old$,$new$ if p_action='replace_schedule' then
  old_batch:=(p_data->>'batch_id')::uuid;
  if pub.id is null or parent.paused_at is not null or old_batch is null or request_key is null
    or p_data->'confirmed' is distinct from 'true'::jsonb or jsonb_typeof(p_data->'draft') is distinct from 'object'
    or neo_private.campaign_wall_time(p_data->'draft'->>'planned_local','America/Sao_Paulo') is null
  then raise exception 'campaign_app_confirmation_required' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||pub.id,0));
  -- Same request ID and immutable payload allow recovery after a lost response.
  select e.revision into replaced_revision from neo_private.campaign_editor_versions e
   join neo_private.campaign_dispatch_batch b on b.id=request_key and b.editor_id=e.editor_id and b.revision=e.revision and b.owner_id=actor
   where e.request_id=request_key and e.owner_id=actor and e.editor_id=pub.id and e.draft=p_data->'draft'
    and b.manifest->>'replaces_batch'=old_batch::text;
  if found then return jsonb_build_object('batch_id',request_key,'revision',replaced_revision);end if;
  if neo_private.campaign_wall_time(p_data->'draft'->>'planned_local','America/Sao_Paulo')<=clock_timestamp()
  then raise exception 'campaign_schedule_invalid' using errcode='22023';end if;
  select b.publication_campaign_id into old_campaign from neo_private.campaign_app_official_batches b
   where b.id=old_batch and b.editor_id=pub.id and b.owner_id=actor and b.revision=latest.revision
     and b.cancelled_at is null and b.starts_at>clock_timestamp();
  if not found or latest.revision is distinct from (p_data->>'revision')::int
    or exists(select 1 from neo_private.campaign_impressions i where i.campaign_id=old_campaign and i.displayed_at is not null)
    or exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=pub.id and b.id<>old_batch
        and b.cancelled_at is null and coalesce(b.ends_at,'infinity'::timestamptz)>statement_timestamp())
  then raise exception 'campaign_app_schedule_changed' using errcode='40001';end if;
  perform public.neo_campaign_dispatch_admin_v1('cancel_app',jsonb_build_object('batch_id',old_batch));
  result:=public.neo_campaign_editor_v1('save',jsonb_build_object('channel','app','editor_id',pub.id,'request_id',request_key,
    'revision',latest.revision,'source_id',campaign_key,'draft',p_data->'draft'));
  replaced_revision:=(result->>'revision')::int;
  perform public.neo_campaign_dispatch_admin_v1('publish_app',jsonb_build_object('editor_id',pub.id,'revision',replaced_revision,'request_id',request_key,
    'confirmed',true,'local_time',p_data->'draft'->>'planned_local','weekly_count',1,'replaces_batch',old_batch,
    'push',coalesce((p_data->'draft'->'app_settings'->>'push_requested')::boolean,false)));
  return jsonb_build_object('batch_id',request_key,'revision',replaced_revision);
 end if;
 if p_action in ('save','duplicate') then$new$);
 editor:=replace(editor,$old$  if previous.campaign_id is not null then
    perform 1 from neo_private.campaigns where id=previous.campaign_id and status='draft' for update;
    if not found then raise exception 'campaign_editor_existing_campaign_changed' using errcode='40001'; end if;
  end if;$old$,$new$  if previous.campaign_id is not null then
    perform 1 from neo_private.campaigns where id=previous.campaign_id and status='draft' for update;
    if not found then
      if channel_name<>'app' or not exists(select 1 from neo_private.campaign_app_official_batches b
         join neo_private.campaign_app_publications p on p.id=b.editor_id
         join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
         where b.editor_id=target and b.revision=previous.revision and b.owner_id=actor and g.owner_id=actor
           and p.deleted_at is null and g.deleted_at is null and g.archived_at is null
           and b.cancelled_at is not null and b.starts_at>clock_timestamp()
           and not exists(select 1 from neo_private.campaign_impressions i where i.campaign_id=b.publication_campaign_id and i.displayed_at is not null))
      then raise exception 'campaign_editor_existing_campaign_changed' using errcode='40001';end if;
      previous.campaign_id:=null;
    end if;
  end if;$new$);
 if strpos(central,'schedule_edit_capabilities')=0 or strpos(central,'campaign_app_schedule_changed')=0
 or strpos(central,'stop_deliveries_014(campaign_key,pub.id,actor)')=0 or strpos(editor,'previous.campaign_id:=null')=0
 then raise exception 'campaign_app_patch_failed';end if;
 execute central;execute editor;
end
$patch$;
notify pgrst,'reload schema';

do $verify$
declare actor uuid; parent uuid; ed uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); planned text; d jsonb; r jsonb; k uuid; 
begin
 select owner_id into strict actor from neo_private.campaign_wa_official_config where singleton;
 perform set_config('request.jwt.claim.sub',actor::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 parent:=(public.neo_campaign_central_v1('app_create',jsonb_build_object('title','Fixture legacy 014','request_id',gen_random_uuid()))->>'campaign_id')::uuid;
 planned:=to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 d:=jsonb_build_object('title','Fixture legacy 014','groups','[]'::jsonb,'timezone','America/Sao_Paulo','audience','all','planned_local',planned,'app_settings',jsonb_build_object('audience','all','targets','[]'::jsonb,'popup_enabled',true,'push_requested',false,'frequency_hours',24,'max_views',1,'priority',0,'weekdays','[0,1,2,3,4,5,6]'::jsonb,'opens_at','00:00','closes_at','24:00','ends_local',''),'blocks',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type','text','text','Fixture isolated')));
 perform public.neo_campaign_central_v1('app_save',jsonb_build_object('campaign_id',parent,'publication_id',ed,'request_id',gen_random_uuid(),'revision',0,'draft',d));
 perform public.neo_campaign_central_v1('app_schedule',jsonb_build_object('campaign_id',parent,'publication_id',ed,'revision',1,'request_id',req,'confirmed',true,'local_time',planned));
 select publication_campaign_id into strict k from neo_private.campaign_app_official_batches where id=req;
 r:=public.neo_campaign_central_v1('app_legacy_states',jsonb_build_object('ids',jsonb_build_array(k)));
 if r->0->'can_delete' is distinct from 'true'::jsonb then raise exception 'legacy_not_eligible';end if;
 begin perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',false));raise exception 'confirmation_bypassed';exception when sqlstate '22023' then null;end;
 perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',true));
 if not exists(select 1 from neo_private.campaigns where id=k and status='archived') then raise exception 'legacy_not_archived';end if;
 if not exists(select 1 from neo_private.campaign_app_official_batches where id=req and cancelled_at is not null) or not exists(select 1 from neo_private.campaign_app_groups where campaign_id=parent and deleted_at is null) then raise exception 'legacy_batch_or_parent_wrong';end if;
 if public.neo_campaign_central_v1('app_legacy_states',jsonb_build_object('ids',jsonb_build_array(k)))->0->'deleted' is distinct from 'true'::jsonb then raise exception 'legacy_still_visible';end if;
 perform public.neo_campaign_central_v1('app_delete_legacy',jsonb_build_object('campaign_id',k,'confirmed',true));
end $verify$;
select true as legacy_delete_passed; rollback;