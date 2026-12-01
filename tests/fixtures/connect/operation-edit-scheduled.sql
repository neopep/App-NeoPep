-- Isolated fixture for the native edit_scheduled branch of campaign_delivery_edit_candidate.sql.
do $patch$
declare d text; a text; b text;
begin
 d:=pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure);
 a:=$a$ elsif p_action='cancel' then$a$;
 assert cardinality(string_to_array(d,a))=2;
 b:=$b$ elsif p_action='edit_scheduled' then
  if p_data->'confirmed' is distinct from 'true'::jsonb or latest.revision is distinct from (p_data->>'revision')::int then
   raise exception 'campaign_edit_confirmation_or_revision' using errcode='40001';end if;
  -- Lock order: parent/publication already locked. Serialize with the owner's worker claim.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('campaign-rich-owner:'||actor::text,0));
  select b.id into previous_batch from neo_private.campaign_wa_rich_batches b
   where b.id=(p_data->>'batch_id')::uuid and b.editor_id=publication.editor_id and b.owner_id=actor and b.cancelled_at is null
     and b.revision=latest.revision and b.due_at>now() for update;
  if not found then raise exception 'campaign_edit_already_started' using errcode='55000';end if;
  if exists(select 1 from neo_private.campaign_weekly_occurrences o where o.batch_id=previous_batch)
     or not exists(select 1 from neo_private.campaign_central_events e where e.campaign_id=campaign_key and e.publication_id=publication.id and e.actor_id=actor and e.revision=latest.revision and e.event='schedule')
     or exists(select 1 from neo_private.campaign_dispatch_batch l where l.editor_id=publication.editor_id and l.owner_id=actor)
     or exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=publication.editor_id and b.owner_id=actor and b.id<>previous_batch and (b.cancelled_at is null or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.state<>'cancelled'))) then
   raise exception 'campaign_edit_not_single_pending_schedule' using errcode='55000';end if;
  perform 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=previous_batch and m.owner_id=actor order by m.sequence for update;
  if not found or exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=previous_batch and (m.state<>'waiting' or m.attempts<>0)) then
   raise exception 'campaign_edit_already_started' using errcode='55000';end if;
  result:=public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',previous_batch));
  event_name:='edit_scheduled';
 $b$;
 d:=replace(d,a,b||a);
 execute d;
end;
$patch$;
