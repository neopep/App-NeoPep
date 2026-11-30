lock table neo_private.campaign_wa_rich_messages in share row exclusive mode;
do $install$ begin if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started')) or exists(select 1 from neo_private.campaign_product_wa_approvals) or exists(select 1 from neo_private.campaign_product_wa_control where enabled) then raise exception 'gallery_central_install_not_safe';end if;end $install$;

-- Central integration; only private WhatsApp galleries take the new actions.
do $patch$
declare old text; new text; anchor text;
begin
 old:=pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure);
 if md5(old)<>'b03821271e6582c57b0fa91247de3e06' then raise exception 'gallery_plan_changed';end if;
 anchor:='where editor_id=p_editor and owner_id=actor and channel=''whatsapp'' order by revision desc limit 1;';
 if (length(old)-length(replace(old,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_plan_anchor_changed';end if;
 new:=replace(old,anchor,'where editor_id=p_editor and owner_id=actor and channel=''whatsapp'' and (not p_recheck or revision=p_revision) order by revision desc limit 1;');
 execute new;
 old:=pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure);
 if md5(old)<>'7cdcc22e063098ac5973002e33ea0369' then raise exception 'gallery_central_changed';end if;
 anchor:=' latest neo_private.campaign_editor_versions;';
 new:=replace(old,anchor,anchor||E'\n private_latest neo_private.campaign_product_revisions;\n scheduled_product boolean;\n previous_approval neo_private.campaign_product_wa_approvals;');
 if new=old then raise exception 'gallery_central_declare_missing';end if;
 anchor:=$a$'revision',v.revision,'title',v.draft->>'title','planned_local',v.draft->>'planned_local',$a$;
 if (length(new)-length(replace(new,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_central_get_shape_missing';end if;
 new:=replace(new,anchor,$a$'revision',v.revision,'private_format',v.private_format,'title',v.draft->>'title','planned_local',v.draft->>'planned_local',$a$);
 anchor:=$a$       select ev.revision,ev.draft from neo_private.campaign_editor_versions ev where ev.editor_id=pub.editor_id
       and ev.owner_id=actor order by ev.revision desc limit 1$a$;
 if (length(new)-length(replace(new,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_central_get_missing';end if;
 new:=replace(new,anchor,$a$       select q.revision,q.draft,q.private_format from (
        select ev.revision,ev.draft,false as private_format from neo_private.campaign_editor_versions ev where ev.editor_id=pub.editor_id and ev.owner_id=actor
        union all
        select pr.revision,pr.draft,true as private_format from neo_private.campaign_product_revisions pr where pr.editor_id=pub.editor_id and pr.owner_id=actor and pr.channel='whatsapp'
       ) q order by q.private_format desc,q.revision desc limit 1$a$);
 anchor:=$a$   order by revision desc limit 1;
 end if;
 if p_action='delete_publication' then$a$;
 if (length(new)-length(replace(new,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_central_latest_missing';end if;
 new:=replace(new,anchor,$a$   order by revision desc limit 1;
  select * into private_latest from neo_private.campaign_product_revisions where editor_id=publication.editor_id and owner_id=actor and channel='whatsapp' order by revision desc limit 1;
 end if;
 if p_action='delete_publication' then$a$);
 anchor:=$a$ if p_action='load' then
  return case when latest.editor_id is not null then to_jsonb(latest)-'owner_id'-'request_id' end;
 end if;$a$;
 if (length(new)-length(replace(new,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_central_load_missing';end if;
 new:=replace(new,anchor,$a$ if p_action='load' then
  if private_latest.editor_id is not null then return (to_jsonb(private_latest)-'owner_id'-'request_id')||jsonb_build_object('productRemote',true);end if;
  return case when latest.editor_id is not null then to_jsonb(latest)-'owner_id'-'request_id' end;
 end if;$a$);
 anchor:=$a$ if p_action='save' or p_action='duplicate' then$a$;
 if (length(new)-length(replace(new,anchor,'')))/length(anchor)<>1 then raise exception 'gallery_central_save_missing';end if;
 new:=replace(new,anchor,$a$
 if p_action='product_save' then
  if request_key is null or publication_key is null or p_data->'draft' is null then raise exception 'gallery_central_invalid_save' using errcode='22023';end if;
  if publication.id is null then
   if exists(select 1 from neo_private.campaign_central_publications where id=publication_key or editor_id=publication_key)
   then raise exception 'gallery_central_publication_conflict' using errcode='42501';end if;
   insert into neo_private.campaign_central_publications(id,campaign_id,editor_id,source_id)
    values(publication_key,campaign_key,publication_key,campaign_key) returning * into publication;
  end if;
  if exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=publication.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series s where s.source_publication=publication.id and s.state<>'cancelled')
   or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.cancelled_at is null
      and (b.due_at<=now() or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and (m.state<>'waiting' or m.attempts<>0))
       or not exists(select 1 from neo_private.campaign_product_wa_approvals a where a.batch_id=b.id)))
   then raise exception 'gallery_central_revision_locked' using errcode='55000';end if;
  result:=public.neo_campaign_product_revision_v1('save',jsonb_build_object('channel','whatsapp','editor_id',publication.editor_id,'request_id',request_key,'revision',p_data->'revision','draft',p_data->'draft'));
  if not exists(select 1 from neo_private.campaign_central_events e where e.publication_id=publication.id and e.revision=(result->>'revision')::int and e.event='save') then
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'save',(result->>'revision')::int);
  end if;
  return result||jsonb_build_object('productRemote',true);
 end if;
 if p_action in ('product_preview','product_publish','product_replace','product_cancel') then
  if publication.id is null or private_latest.editor_id is null then raise exception 'gallery_central_publication_unavailable' using errcode='42501';end if;
  if p_action='product_cancel' then
   if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'gallery_central_confirmation_required' using errcode='42501';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
   select b.id into previous_batch from neo_private.campaign_wa_rich_batches b join neo_private.campaign_product_wa_approvals a on a.batch_id=b.id
   where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor for update of b;
   if not found then raise exception 'gallery_central_batch_unavailable' using errcode='42501';end if;
   if exists(select 1 from neo_private.campaign_wa_rich_batches where id=previous_batch and cancelled_at is not null) then return jsonb_build_object('ok',true);end if;
   perform 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch order by sequence for update;
   if exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch and state in ('leased','started')) then raise exception 'gallery_central_dispatch_in_progress' using errcode='55000';end if;
   result:=public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'cancel',private_latest.revision);
   return result;
  end if;
  if jsonb_typeof(p_data->'scheduled') is distinct from 'boolean' or private_latest.revision is distinct from (p_data->>'revision')::int
  then raise exception 'gallery_central_revision_changed' using errcode='40001';end if;
  scheduled_product:=(p_data->>'scheduled')::boolean;
  if p_action='product_preview' then
   result:=public.neo_campaign_product_wa_preview_v1(publication.editor_id,private_latest.revision,scheduled_product);
   return result||jsonb_build_object('publish_enabled',coalesce((select enabled from neo_private.campaign_product_wa_control where singleton),false) and parent.paused_at is null);
  end if;
  if parent.paused_at is not null or request_key is null or p_data->'confirmed' is distinct from 'true'::jsonb
  then raise exception 'gallery_central_confirmation_required' using errcode='42501';end if;
  select * into previous_approval from neo_private.campaign_product_wa_approvals where batch_id=request_key;
  if found then
   return public.neo_campaign_product_wa_publish_v1(publication.editor_id,private_latest.revision,scheduled_product,request_key,p_data->>'fingerprint',true);
  end if;
  if exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=publication.editor_id)
   or exists(select 1 from neo_private.campaign_weekly_series s where s.source_publication=publication.id and s.state<>'cancelled')
  then raise exception 'gallery_central_legacy_occurrence' using errcode='55000';end if;
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  if p_action='product_replace' then
   if not scheduled_product then raise exception 'gallery_central_replacement_requires_schedule' using errcode='22023';end if;
   select b.id into previous_batch from neo_private.campaign_wa_rich_batches b join neo_private.campaign_product_wa_approvals a on a.batch_id=b.id
    where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor and a.scheduled
    and b.cancelled_at is null and b.due_at>now() and b.revision<private_latest.revision for update of b;
   if not found then raise exception 'gallery_central_edit_already_started' using errcode='55000';end if;
   perform 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch order by sequence for update;
   if not found or exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=previous_batch and (state<>'waiting' or attempts<>0))
   then raise exception 'gallery_central_edit_already_started' using errcode='55000';end if;
   if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.id<>previous_batch
       and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled')))
   then raise exception 'gallery_central_existing_occurrence' using errcode='55000';end if;
   perform public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
  elsif exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor
       and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled')))
  then raise exception 'gallery_central_existing_occurrence' using errcode='55000';end if;
  result:=public.neo_campaign_product_wa_publish_v1(publication.editor_id,private_latest.revision,scheduled_product,request_key,p_data->>'fingerprint',true);
  if p_action='product_replace' then
   insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision) values(campaign_key,publication.id,actor,'edit_scheduled',private_latest.revision);
  end if;
  insert into neo_private.campaign_central_events(campaign_id,publication_id,actor_id,event,revision)
   values(campaign_key,publication.id,actor,case when scheduled_product then 'schedule' else 'publish' end,private_latest.revision);
  return result;
 end if;
 if private_latest.editor_id is not null and p_action in ('save','duplicate','schedule','publish','edit_scheduled','cancel')
 then raise exception 'gallery_central_private_action_required' using errcode='55000';end if;
 if p_action='save' or p_action='duplicate' then$a$);
 execute new;
end $patch$;
-- Publication must go through the Central owner/occurrence checks.
revoke execute on function public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean) from authenticated;
