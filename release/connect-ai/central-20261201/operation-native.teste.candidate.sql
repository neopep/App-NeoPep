begin;
create table if not exists neo_private.connect_campaign_operation_gate (
 singleton boolean primary key check (singleton),
 owner_id uuid,
 enabled boolean not null default false,
 check (not enabled or owner_id is not null)
);
alter table neo_private.connect_campaign_operation_gate
 add column if not exists media_execution_verified boolean not null default false;
insert into neo_private.connect_campaign_operation_gate(singleton) values(true) on conflict(singleton) do nothing;
do $$ begin
 if exists(select 1 from neo_private.connect_campaign_operation_gate where enabled or media_execution_verified) then
  raise exception 'campaign_operation_gate_enabled';
 end if;
end $$;
create table if not exists neo_private.connect_campaign_operation_previews (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 intent jsonb not null,
 fingerprint text not null,
 expires_at timestamptz not null,
 result jsonb,
 browser_session uuid,
 armed_at timestamptz,
 confirmed_totp_at bigint,
 batch_members jsonb
);
create unique index if not exists connect_campaign_operation_totp_once
 on neo_private.connect_campaign_operation_previews(browser_session,confirmed_totp_at)
 where confirmed_totp_at is not null;
alter table neo_private.connect_campaign_operation_gate enable row level security;
alter table neo_private.connect_campaign_operation_previews enable row level security;
revoke all on neo_private.connect_campaign_operation_gate,neo_private.connect_campaign_operation_previews
 from public,anon,authenticated;

alter table neo_private.connect_campaign_operation_previews
 add column if not exists album_queue_expectation jsonb,
 add column if not exists native_commercial_fingerprint text,
 add column if not exists requires_media_integrity boolean not null default false;

create or replace function neo_private.connect_campaign_assert_album_queue(
 validation_batch uuid,native_ids jsonb,expected_albums jsonb
) returns void language plpgsql set search_path=pg_catalog as $$
declare validation_group text; actual_albums jsonb;
begin
   if exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=validation_batch and m.kind='album'
     and not (native_ids ? (m.connection_id::text||':'||m.group_jid))) then
    raise exception 'campaign_operation_album_queue_changed' using errcode='40001';end if;
   for validation_group in select value from jsonb_array_elements_text(native_ids) loop
    select jsonb_agg(items order by seq) into actual_albums from (
     select m.sequence seq,(select jsonb_agg(jsonb_build_object('path',item->>'media_path',
      'text',coalesce(item->>'text','')) order by n)
      from jsonb_array_elements(to_jsonb(m)->'album_items') with ordinality x(item,n)) items
     from neo_private.campaign_wa_rich_messages m where m.batch_id=validation_batch and m.kind='album'
      and m.connection_id::text||':'||m.group_jid=validation_group
    ) albums;
    if actual_albums is distinct from expected_albums then
     raise exception 'campaign_operation_album_queue_changed' using errcode='40001';end if;
   end loop;
end;
$$;
revoke all on function neo_private.connect_campaign_assert_album_queue(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

-- Browser confirmation only. Never register this endpoint as an MCP tool.
create or replace function public.neo_campaign_operation_browser_v1(p_phase text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
<<operation>>
declare
 actor uuid:=auth.uid();
 proposed neo_private.connect_campaign_operation_previews;
 intent jsonb;
 campaign uuid;
 publication uuid;
 batch uuid;
 batch_due timestamptz;
 new_local text;
 retry_plan jsonb;
 retry_args jsonb;
 native_destination text;
 desired_enabled boolean;
 pending_count integer;
 op text;
 native_ids jsonb;
 catalog jsonb;
 destinations jsonb;
 snapshot jsonb;
 media_snapshot jsonb:='[]'::jsonb;
 effective_blocks jsonb;
 commercial_preview jsonb;
 replacement_preview jsonb;
 replacement_saved jsonb;
 is_commercial boolean:=false;
 block_ordinal bigint;
 album_diagnostics jsonb;
 expected_albums jsonb;
 album_expectation jsonb;
 media_execution_verified boolean;
 requires_media_integrity boolean;
 validation_batch uuid;
 reviewed_blocks jsonb:='[]'::jsonb;
 block jsonb;
 receipt jsonb;
 saved jsonb;
 parent jsonb;
 draft jsonb;
 digest text;
 revision integer;
 issued timestamptz;
 response jsonb;
 session_id uuid;
 totp_at bigint;
 batch_snapshot jsonb;
 item_id uuid;
 members jsonb:='[]'::jsonb;
 member jsonb;
 item_preview jsonb;
 item_previews jsonb:='[]'::jsonb;
 outcomes jsonb:='[]'::jsonb;
 item_fingerprint text;
 item_commercial_fingerprint text;
 weekly_rule jsonb;
 weekday_times jsonb;
 recurrence_times jsonb;
 weekly_dates jsonb;
 weekly_start date;
 weekly_end date;
 weekly_today date;

begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
  or rtrim(coalesce(auth.jwt()->>'iss',''),'/')<>'https://qnuluspqfazdppciermw.supabase.co/auth/v1'
 then
  raise exception 'campaign_operation_unavailable' using errcode='42501';
 end if;
 select g.media_execution_verified into media_execution_verified
 from neo_private.connect_campaign_operation_gate g
 where g.singleton and g.enabled and g.owner_id=actor for share;
 if not found then raise exception 'campaign_operation_unavailable' using errcode='42501';end if;
 if p_phase in ('confirm','review','status','arm') then
  if jsonb_typeof(p_data) is distinct from 'object' or (p_data-'id')<>'{}'::jsonb then
   raise exception 'campaign_operation_invalid' using errcode='22023'; end if;
  select * into proposed from neo_private.connect_campaign_operation_previews
   where id=(p_data->>'id')::uuid and owner_id=actor for update;
  if not found then raise exception 'campaign_operation_unavailable' using errcode='42501';end if;
  if p_phase='status' then
   return coalesce(proposed.result,jsonb_build_object('state',case when proposed.expires_at<=clock_timestamp() then 'expired' else 'pending' end));
  end if;
  if p_phase in ('arm','confirm') then
   session_id:=nullif(auth.jwt()->>'session_id','')::uuid;
   perform 1 from auth.sessions s where s.id=session_id and s.user_id=actor
    and (s.not_after is null or s.not_after>clock_timestamp()) for share;
   if not found then raise exception 'campaign_operation_browser_session_required' using errcode='42501';end if;
   if p_phase='confirm' then
    if auth.jwt()->>'aal' is distinct from 'aal2' or proposed.browser_session is distinct from session_id
     or proposed.armed_at is null then
     raise exception 'campaign_operation_totp_required' using errcode='42501';end if;
    select max((entry->>'timestamp')::bigint) into totp_at
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr')='array' then auth.jwt()->'amr' else '[]'::jsonb end) entry
    where entry->>'method' in ('totp','mfa/totp') and entry->>'timestamp'~'^[0-9]{1,12}$';
    if totp_at is null or totp_at<=floor(extract(epoch from proposed.armed_at))
     or totp_at>floor(extract(epoch from clock_timestamp())) or
     totp_at<floor(extract(epoch from clock_timestamp()))-120 then
     raise exception 'campaign_operation_totp_required' using errcode='42501';end if;
   end if;
  end if;
  if proposed.result is not null then
   if p_phase='confirm' then return proposed.result;end if;
   raise exception 'campaign_operation_already_recorded' using errcode='55000';
  end if;
  if proposed.expires_at<=clock_timestamp() then
   raise exception 'campaign_operation_expired' using errcode='55000';end if;
  if p_phase='arm' then
   update neo_private.connect_campaign_operation_previews set browser_session=session_id,armed_at=clock_timestamp()
    where id=proposed.id;
   return jsonb_build_object('state','armed');
  end if;
  intent:=proposed.intent;
 elsif p_phase='preview' then
  intent:=p_data;
 else raise exception 'campaign_operation_invalid' using errcode='22023';
 end if;
 op:=intent->>'action';
 if op='schedule_batch' then
  if jsonb_typeof(intent) is distinct from 'object'
   or (intent-array['action','campaign_id','publication_ids'])<>'{}'::jsonb
   or jsonb_typeof(intent->'publication_ids') is distinct from 'array' then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  campaign:=(intent->>'campaign_id')::uuid;
  if campaign is null or jsonb_array_length(intent->'publication_ids') not between 2 and 30
   or (select count(distinct id::uuid) from jsonb_array_elements_text(intent->'publication_ids') as ids(id))
    <>jsonb_array_length(intent->'publication_ids') then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  if p_phase='preview' then
   -- Use a stable lock order for overlapping cronograms of the same campaign.
   for item_id in select id::uuid from jsonb_array_elements_text(intent->'publication_ids') as ids(id) order by 1 loop
    item_preview:=public.neo_campaign_operation_browser_v1('preview',jsonb_build_object(
     'action','schedule','campaign_id',campaign,'publication_id',item_id));
    select fingerprint into strict item_fingerprint from neo_private.connect_campaign_operation_previews
     where id=(item_preview->>'id')::uuid and owner_id=actor;
    members:=members||jsonb_build_array(jsonb_build_object('id',item_preview->>'id','fingerprint',item_fingerprint));
    item_previews:=item_previews||jsonb_build_array(item_preview-'id');
   end loop;
  else
   members:=proposed.batch_members;
   if jsonb_typeof(members) is distinct from 'array' or jsonb_array_length(members)<>jsonb_array_length(intent->'publication_ids') then
    raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
   for member in select value from jsonb_array_elements(members) loop
    item_preview:=public.neo_campaign_operation_browser_v1('review',jsonb_build_object('id',member->'id'));
    item_previews:=item_previews||jsonb_build_array(item_preview-'id');
   end loop;
  end if;
  -- Hash the ordered native snapshots, independent of randomly allocated preview IDs.
  snapshot:=jsonb_build_object('owner',actor,'environment','test','campaign',campaign,
   'snapshots',(select jsonb_agg(m->'fingerprint' order by n) from jsonb_array_elements(members) with ordinality as items(m,n)));
  digest:=encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
  if p_phase='preview' then
   insert into neo_private.connect_campaign_operation_previews(owner_id,intent,fingerprint,expires_at,batch_members)
    values(actor,intent,digest,(select min(child.expires_at)
    from jsonb_array_elements(members) m join neo_private.connect_campaign_operation_previews child
      on child.id=(m->>'id')::uuid),members) returning * into proposed;
  elsif digest is distinct from proposed.fingerprint then
   raise exception 'campaign_operation_preview_changed' using errcode='40001';
  end if;
  if p_phase in ('preview','review') then
   return jsonb_build_object('id',proposed.id,'action',op,'campaign_id',campaign,'publications',item_previews);
  end if;
  if not media_execution_verified and exists(
   select 1 from jsonb_array_elements(members) member_item
   join neo_private.connect_campaign_operation_previews child on child.id=(member_item->>'id')::uuid
   where child.owner_id=actor and child.requires_media_integrity
  ) then raise exception 'campaign_operation_media_execution_unverified' using errcode='55000';end if;
  issued:=clock_timestamp();
  if proposed.expires_at<=issued then raise exception 'campaign_operation_expired' using errcode='55000';end if;
  update neo_private.connect_campaign_operation_previews set confirmed_totp_at=totp_at where id=proposed.id;
  insert into neo_private.connect_campaign_operation_confirmations
   (id,owner_id,environment,campaign_id,publication_id,revision,action,fingerprint,confirmed_at,expires_at)
   values(proposed.id,actor,'test',campaign,(item_previews->0->>'publication_id')::uuid,
    (item_previews->0->>'revision')::integer,'schedule',digest,issued,proposed.expires_at);
  if not neo_private.connect_campaign_consume_confirmation(proposed.id,actor,'test',campaign,
   (item_previews->0->>'publication_id')::uuid,(item_previews->0->>'revision')::integer,'schedule',digest) then
   raise exception 'campaign_operation_confirmation_required' using errcode='55000';end if;
  -- All members were verified under native locks before the first mutation.
  for item_preview,member in select a.value,b.value
   from jsonb_array_elements(item_previews) with ordinality a
   join jsonb_array_elements(members) with ordinality b using(ordinality) order by a.ordinality loop
   select p.album_queue_expectation,p.native_commercial_fingerprint into strict album_expectation,item_commercial_fingerprint
   from neo_private.connect_campaign_operation_previews p where p.id=(member->>'id')::uuid and p.owner_id=actor;
   if item_preview->'commercial'='true'::jsonb then
    if item_preview->'commercial_publish_enabled' is distinct from 'true'::jsonb then
     raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
    if coalesce(item_commercial_fingerprint,'') !~ '^[a-f0-9]{64}$' then
     raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
    response:=public.neo_campaign_central_v1('product_publish',jsonb_build_object(
     'campaign_id',campaign,'publication_id',item_preview->'publication_id','request_id',member->'id',
     'revision',item_preview->'revision','confirmed',true,'scheduled',true,'fingerprint',item_commercial_fingerprint));
   else
    response:=public.neo_campaign_central_v1('schedule',jsonb_build_object(
     'campaign_id',campaign,'publication_id',item_preview->'publication_id','request_id',member->'id',
     'revision',item_preview->'revision','confirmed',true,'local_time',item_preview->'planned_local'));
   end if;
   if nullif(response->>'batch_id','') is null then
    raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
   if album_expectation is not null then
    perform neo_private.connect_campaign_assert_album_queue((response->>'batch_id')::uuid,
     album_expectation->'destinations',album_expectation->'albums');
   end if;
   outcomes:=outcomes||jsonb_build_array(jsonb_build_object('publication_id',item_preview->'publication_id',
    'batch_id',(response->>'batch_id')::uuid,'state','registered'));
  end loop;
  response:=jsonb_build_object('state','registered','publications',outcomes);
  update neo_private.connect_campaign_operation_previews set result=response where id=proposed.id;
  return response;
 end if;
 if jsonb_typeof(intent) is distinct from 'object' or (intent-array['action','campaign_id','publication_id','batch_id','weekly_rule','new_local','destination_selector','expected_enabled'])<>'{}'::jsonb
  or op is null or op not in ('schedule','publish','cancel','recurrence','replace_schedule','pause','resume','retry')
  or (intent ? 'weekly_rule') is distinct from (op='recurrence')
  or (intent ? 'batch_id') is distinct from (op in ('cancel','replace_schedule','retry'))
  or (intent ? 'new_local') is distinct from (op='replace_schedule')
  or (intent ? 'destination_selector') is distinct from (op='retry')
  or (intent ? 'expected_enabled') is distinct from (op in ('pause','resume')) then
  raise exception 'campaign_operation_invalid' using errcode='22023'; end if;
 campaign:=(intent->>'campaign_id')::uuid;
 publication:=(intent->>'publication_id')::uuid;
 parent:=public.neo_campaign_central_v1('get',jsonb_build_object('campaign_id',campaign));
 if (parent->>'campaign_id')::uuid is distinct from campaign
  or parent->>'deleted_at' is not null
  or (op<>'cancel' and parent->>'archived_at' is not null)
  or (op not in ('cancel','resume') and parent->>'paused_at' is not null) then
  raise exception 'campaign_operation_draft_unavailable' using errcode='55000'; end if;
 -- Native load takes the campaign/publication locks used by save and dispatch.
 saved:=public.neo_campaign_central_v1('load',jsonb_build_object('campaign_id',campaign,'publication_id',publication));
 draft:=saved->'draft';
 revision:=(saved->>'revision')::int;
 native_ids:=draft->'groups';
 if saved->>'channel' is distinct from 'whatsapp' or revision is null or revision<1
  or (op in ('schedule','publish','recurrence','replace_schedule') and (jsonb_typeof(draft->'blocks') is distinct from 'array'
  or jsonb_typeof(native_ids) is distinct from 'array')) then
  raise exception 'campaign_operation_draft_unavailable' using errcode='55000'; end if;
 if op in ('schedule','publish','recurrence','replace_schedule') then
  is_commercial:=exists(select 1 from jsonb_array_elements(draft->'blocks') b where b->>'type'='product_draft')
   or (op='replace_schedule' and coalesce(saved->'productRemote'='true'::jsonb,false));
  if is_commercial and op not in ('schedule','publish','replace_schedule') then
   raise exception 'campaign_operation_commercial_action_unavailable' using errcode='55000';end if;
 end if;
 if op in ('schedule','publish','recurrence','replace_schedule') and (jsonb_array_length(draft->'blocks') not between 1 and 6
  or jsonb_array_length(native_ids) not between 1 and 30
  or (select count(distinct id) from jsonb_array_elements_text(native_ids) as ids(id))<>jsonb_array_length(native_ids)
  or exists(select 1 from jsonb_array_elements(draft->'blocks') b
   where coalesce(b->>'type','') not in ('text','link','image','file')
    and not (is_commercial and coalesce(b->>'type','') in ('product_draft','product','document'))
    or (is_commercial and b ? 'album_id')
    or jsonb_typeof(b->'text') is distinct from 'string'
    or (b->>'type'='text' and nullif(btrim(b->>'text'),'') is null)
    or (b->>'type'='link' and coalesce(b->>'url','') !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$')
    or (b ? 'album_id' and (b->>'type'<>'image' or
     coalesce(b->>'album_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')))
  or (op='schedule' and (coalesce(draft->>'planned_local','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
   or (draft->>'planned_local')::timestamp at time zone 'America/Sao_Paulo'<=clock_timestamp()))) then
  raise exception 'campaign_operation_content_unavailable' using errcode='55000'; end if;
 if op='replace_schedule' then
  new_local:=intent->>'new_local';
  if coalesce(new_local,'') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
   or new_local::timestamp at time zone 'America/Sao_Paulo'<=clock_timestamp() then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  if is_commercial then
   if saved->'productRemote' is distinct from 'true'::jsonb then
    raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  end if;
 end if;
 -- The existing native publisher remains responsible for rendering and dispatch.
 -- The receipt binds the approved hash to the exact Storage version created by upload.
 if op in ('schedule','publish','recurrence','replace_schedule') then
  effective_blocks:=draft->'blocks';
  if is_commercial then
   if op='replace_schedule' then
    -- Native preview hashes the saved revision and its date. Roll back the
    -- provisional save: a preview cannot persist an edit or cancel a batch.
    begin
     replacement_saved:=public.neo_campaign_central_v1('product_save',jsonb_build_object(
      'campaign_id',campaign,'publication_id',publication,'request_id',gen_random_uuid(),
      'revision',revision,'draft',draft||jsonb_build_object('planned_local',new_local)));
     if (replacement_saved->>'revision')::integer is distinct from revision+1 then
      raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
     commercial_preview:=public.neo_campaign_central_v1('product_preview',jsonb_build_object(
      'campaign_id',campaign,'publication_id',publication,'revision',revision+1,'scheduled',true));
     raise exception 'connect_ai_preview_rollback' using errcode='ZX041';
    exception when sqlstate 'ZX041' then
     if sqlerrm<>'connect_ai_preview_rollback' then raise;end if;
    end;
    if commercial_preview#>>'{preview,local_time}' is distinct from new_local then
     raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
   else
    commercial_preview:=public.neo_campaign_central_v1('product_preview',jsonb_build_object(
     'campaign_id',campaign,'publication_id',publication,'revision',revision,'scheduled',op='schedule'));
   end if;
   if commercial_preview->'preview_valid' is distinct from 'true'::jsonb
    or coalesce(commercial_preview->>'confirmation_fingerprint','') !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(commercial_preview#>'{preview,messages}') is distinct from 'array' then
    raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
   select coalesce(jsonb_agg(concat_ws(' · ',m->>'kind',nullif(m->>'body',''),
    (select string_agg(a->>'text',chr(10) order by idx)
     from jsonb_array_elements(case when jsonb_typeof(m->'album_items')='array' then m->'album_items'
      else '[]'::jsonb end) with ordinality as photo(a,idx))) order by n),'[]'::jsonb)
    into reviewed_blocks from jsonb_array_elements(commercial_preview#>'{preview,messages}') with ordinality as msg(m,n);
   if jsonb_array_length(reviewed_blocks) not between 1 and 12 then
    raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
  elsif exists(select 1 from jsonb_array_elements(effective_blocks) b where b->>'type'='text' and b->>'id' ~ '^(01432001|01432002)-') then
   if to_regprocedure('neo_private.campaign_caption_attach_01432(jsonb)') is null then
    raise exception 'campaign_operation_caption_unavailable' using errcode='55000';end if;
   effective_blocks:=neo_private.campaign_caption_attach_01432(effective_blocks);
  end if;
  if exists(select 1 from jsonb_array_elements(effective_blocks) b where b ? 'album_id') then
   if not exists(select 1 from pg_attribute where attrelid='neo_private.campaign_wa_rich_messages'::regclass
    and attname='album_items' and not attisdropped) then
    raise exception 'campaign_operation_album_unavailable' using errcode='55000';end if;
   if exists(select 1 from jsonb_array_elements(effective_blocks) with ordinality as x(b,n)
    where b ? 'album_id' group by b->>'album_id'
    having count(*) not between 2 and 4 or count(*)<>max(n)-min(n)+1 or
     count(distinct b->>'id')<>count(*) or count(distinct b->>'media_path')<>count(*)) then
    raise exception 'campaign_operation_album_invalid' using errcode='22023';end if;
   select jsonb_agg(items order by first_position) into expected_albums from (
    select min(n) first_position,jsonb_agg(jsonb_build_object('path',b->>'media_path','text',b->>'text') order by n) items
    from jsonb_array_elements(effective_blocks) with ordinality as x(b,n)
    where b ? 'album_id' group by b->>'album_id'
   ) albums;
   album_diagnostics:=public.neo_campaign_rich_admin_v1('diagnostics','{}'::jsonb);
   if album_diagnostics->'album_ready' is distinct from 'true'::jsonb then
    raise exception 'campaign_operation_album_unavailable' using errcode='55000';end if;
  end if;
  for block,block_ordinal in select value,ordinality from jsonb_array_elements(effective_blocks) with ordinality where not is_commercial or value->>'type' in ('image','file') loop
   if block->>'type' in ('image','file') then
    if to_regclass('neo_private.connect_ai_media_tickets') is null then
     raise exception 'campaign_operation_media_unavailable' using errcode='55000';end if;
    if block->>'type'='file' and not exists(select 1 from neo_private.campaign_wa_rich_control c
     where c.singleton and to_jsonb(c)->'originals_enabled'='true'::jsonb) then
     raise exception 'campaign_operation_originals_unavailable' using errcode='55000';end if;
    if block->>'type'='file' and (to_regprocedure('neo_private.campaign_original_valid(uuid,jsonb)') is null) then
     raise exception 'campaign_operation_originals_unavailable' using errcode='55000';end if;
    if block->>'type'='file' then
     if not neo_private.campaign_original_valid(actor,block) then
      raise exception 'campaign_operation_media_unavailable' using errcode='55000';end if;
    end if;
    select jsonb_build_object('ticket',t.id,'sha256',t.sha256,'version',o.version,'mime',t.mime,'size',t.size_bytes)
     into receipt from neo_private.connect_ai_media_tickets t
     join storage.objects o on o.bucket_id=case when t.mime='image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end
      and o.name=t.owner_id::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
     where t.owner_id=actor and t.channel='whatsapp' and t.campaign_id=campaign and t.publication_id=publication
      and t.block_id::text=block->>'id' and t.revision<operation.revision and t.state='stored' and t.sha256~'^[a-f0-9]{64}$'
      and t.storage_version=o.version::text and o.name=block->>'media_path'
      and o.metadata->>'size'=t.size_bytes::text and o.metadata->>'mimetype'=t.mime
      and (
       (block->>'type'='image' and t.mime='image/jpeg' and t.size_bytes between 1 and 1048576) or
       (block->>'type'='file' and t.mime in ('application/pdf','video/mp4') and t.size_bytes between 1 and 5242880
        and nullif(btrim(block->>'name'),'') is not null)
      )
     for share of t,o;
    if not found then raise exception 'campaign_operation_media_unavailable' using errcode='55000';end if;
    media_snapshot:=media_snapshot||jsonb_build_array(receipt||jsonb_build_object('block',block->>'id','ordinal',block_ordinal,'album',block->>'album_id'));
    if not is_commercial then
     reviewed_blocks:=reviewed_blocks||jsonb_build_array(
      '['||(receipt->>'mime')||case when block ? 'album_id' then ' · Álbum · foto '||block_ordinal::text else '' end||' · SHA-256 '||(receipt->>'sha256')||'] '||
           concat_ws(' ',case when block->>'type'='file' then block->>'name' end,block->>'text'));
    end if;
   elsif block->>'type'='link' then
    reviewed_blocks:=reviewed_blocks||jsonb_build_array((block->>'text')||' '||(block->>'url'));
   else
    reviewed_blocks:=reviewed_blocks||jsonb_build_array(block->>'text');
   end if;
  end loop;
 end if;
 if op in ('pause','resume') then
  desired_enabled:=op='resume';
  if jsonb_typeof(intent->'expected_enabled') is distinct from 'boolean'
   or (intent->>'expected_enabled')::boolean is distinct from (parent->>'paused_at' is null)
   or desired_enabled=(parent->>'paused_at' is null) then
   raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
  destinations:='[]'::jsonb;
 elsif op='retry' then
  if coalesce(intent->>'destination_selector','') !~ '^[a-f0-9]{64}$' then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  catalog:=public.neo_campaign_wa_sync('catalog',null,'{}'::jsonb);
  select entry->>'id',jsonb_build_array(jsonb_build_object('name',entry->>'name'))
   into native_destination,destinations from jsonb_array_elements(catalog) entry
   where entry->>'state'='eligible' and encode(sha256(convert_to(
    '["test","'||actor::text||'",'||to_json(entry->>'id')::text||']','UTF8')),'hex')=intent->>'destination_selector';
  if native_destination is null then raise exception 'campaign_operation_destination_unavailable' using errcode='42501';end if;
  retry_args:=jsonb_build_object('campaign_id',campaign,'publication_id',publication,'batch_id',(intent->>'batch_id')::uuid,
   'destination',native_destination);
  retry_plan:=public.neo_campaign_central_v1('retry_preview',retry_args);
  if retry_plan->'eligible' is distinct from 'true'::jsonb or retry_plan->'dispatch_allowed' is distinct from 'true'::jsonb
   or coalesce(retry_plan->>'fingerprint','') !~ '^[a-f0-9]{64}$' then
   raise exception 'campaign_operation_content_unavailable' using errcode='55000';end if;
  pending_count:=(retry_plan->>'retry_count')::integer;
 elsif op in ('cancel','replace_schedule') then
  if op='replace_schedule' then
   perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  end if;
  batch:=(intent->>'batch_id')::uuid;
  select b.due_at,b.revision into batch_due,revision from neo_private.campaign_wa_rich_batches b
   where b.id=batch and b.owner_id=actor and b.editor_id=(saved->>'editor_id')::uuid and b.cancelled_at is null for update;
  if not found or (op='replace_schedule' and (batch_due<=clock_timestamp()
   or revision is distinct from (saved->>'revision')::integer
   or batch_due=new_local::timestamp at time zone 'America/Sao_Paulo')) then raise exception 'campaign_operation_batch_unavailable' using errcode='42501';end if;
  perform 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=batch order by m.id for update;
  select count(*) into pending_count from neo_private.campaign_wa_rich_messages m
   where m.batch_id=batch and m.state='waiting' and m.attempts=0;
  if pending_count=0 or exists(select 1 from neo_private.campaign_wa_rich_messages m
   where m.batch_id=batch and (m.state<>'waiting' or m.attempts<>0)) then
   raise exception 'campaign_operation_batch_not_pending' using errcode='55000';end if;
  select jsonb_agg(jsonb_build_object('id',m.id,'text',m.body,'kind',m.kind,'sequence',m.sequence,
    'connection',m.connection_id,'group',m.group_jid,'due_at',m.due_at,'bucket',m.media_bucket,'path',m.media_path) order by m.sequence,m.id)
   into batch_snapshot from neo_private.campaign_wa_rich_messages m where m.batch_id=batch;
  select jsonb_agg(jsonb_build_object('name',name) order by name)
   into destinations from (select distinct coalesce(g.display_name,'Grupo do lote') as name
     from neo_private.campaign_wa_rich_messages m
     left join neo_private.connect_wa_selected_groups g on g.connection_id=m.connection_id and g.group_jid=m.group_jid
     where m.batch_id=batch) names;
 else
 catalog:=public.neo_campaign_wa_sync('catalog',null,'{}'::jsonb);
 select jsonb_agg(jsonb_build_object('selector',chosen.id,'name',entry.value->>'name') order by chosen.position)
  into destinations
  from jsonb_array_elements_text(native_ids) with ordinality as chosen(id,position)
  join jsonb_array_elements(catalog) as entry(value) on entry.value->>'id'=chosen.id
  where entry.value->>'state'='eligible' and nullif(entry.value->>'name','') is not null;
 if destinations is null or jsonb_array_length(destinations)<>jsonb_array_length(native_ids) then
  raise exception 'campaign_operation_destination_unavailable' using errcode='42501';end if;
 end if;
 if op='replace_schedule' then
  catalog:=public.neo_campaign_wa_sync('catalog',null,'{}'::jsonb);
  if exists(select 1 from jsonb_array_elements_text(native_ids) id
   where not exists(select 1 from jsonb_array_elements(catalog) entry
    where entry->>'id'=id and entry->>'state'='eligible'))
   or (select array_agg(distinct id order by id) from jsonb_array_elements_text(native_ids) id)
    is distinct from (select array_agg(distinct selector order by selector) from
     (select (m->>'connection')||':'||(m->>'group') as selector from jsonb_array_elements(batch_snapshot) m) old_destinations)
  then raise exception 'campaign_operation_destination_unavailable' using errcode='42501';end if;
 end if;
 if op='recurrence' then
  weekly_rule:=intent->'weekly_rule';
  weekday_times:=weekly_rule->'day_times';
  recurrence_times:=coalesce(weekly_rule->'times',jsonb_build_array(weekly_rule->>'time'));
  if jsonb_typeof(weekly_rule) is distinct from 'object' or
   (weekly_rule-array['start','end','time','times','day_times','days','count','frequency'])<>'{}'::jsonb or
   coalesce(weekly_rule->>'start','') !~ '^\d{4}-\d{2}-\d{2}$' or
   coalesce(weekly_rule->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' or
   ((weekly_rule ? 'time')::int+(weekly_rule ? 'times')::int+(weekly_rule ? 'day_times')::int)<>1 or
   coalesce(weekly_rule->>'frequency','weekly') not in ('weekly','daily') or
   jsonb_typeof(recurrence_times) is distinct from 'array' or
   coalesce(weekly_rule->>'count','') !~ '^[1-9][0-9]?$' or
   (coalesce(weekly_rule->>'frequency','weekly')='weekly' and jsonb_typeof(weekly_rule->'days') is distinct from 'array') then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  if weekday_times is null and (jsonb_array_length(recurrence_times) not between 1 and 8 or
   exists(select 1 from jsonb_array_elements(recurrence_times) t where jsonb_typeof(t)<>'string' or t#>>'{}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') or
   (select count(distinct t) from jsonb_array_elements(recurrence_times) t)<>jsonb_array_length(recurrence_times)) then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  weekly_start:=(weekly_rule->>'start')::date;
  weekly_end:=(weekly_rule->>'end')::date;
  weekly_today:=(now() at time zone 'America/Sao_Paulo')::date;
  if weekly_start<weekly_today or weekly_end<weekly_start or weekly_end>weekly_today+89 or
   (weekly_rule->>'count')::int>24 or (coalesce(weekly_rule->>'frequency','weekly')='weekly' and (
   jsonb_array_length(weekly_rule->'days') not between 1 and 7 or
   exists(select 1 from jsonb_array_elements(weekly_rule->'days') d where jsonb_typeof(d)<>'number' or d::text!~'^[0-6]$') or
   (select count(distinct d) from jsonb_array_elements(weekly_rule->'days') d)<>jsonb_array_length(weekly_rule->'days'))) then
   raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  if weekday_times is not null then
   if jsonb_typeof(weekday_times) is distinct from 'object' or coalesce(weekly_rule->>'frequency','weekly')<>'weekly' then
    raise exception 'campaign_operation_invalid' using errcode='22023';end if;
   if (select count(*) from jsonb_object_keys(weekday_times))<>jsonb_array_length(weekly_rule->'days')
    or exists(select 1 from jsonb_each(weekday_times) e where not (weekly_rule->'days' @> jsonb_build_array(case when e.key ~ '^[0-6]$' then e.key::integer end))
     or jsonb_typeof(e.value)<>'string' or e.value#>>'{}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
    raise exception 'campaign_operation_invalid' using errcode='22023';end if;
  end if;
  select jsonb_agg(at order by at) into weekly_dates from (
   select to_char(weekly_start+i,'YYYY-MM-DD')||'T'||t as at
   from generate_series(0,weekly_end-weekly_start) i
   cross join lateral jsonb_array_elements_text(case when weekday_times is null then recurrence_times
    else jsonb_build_array(weekday_times->>extract(dow from weekly_start+i)::integer::text) end) t
   where (weekly_rule->>'frequency'='daily' or weekly_rule->'days' @> jsonb_build_array(extract(dow from weekly_start+i)::integer))
    and ((weekly_start+i)+t::time) at time zone 'America/Sao_Paulo'>now()
   order by at limit (weekly_rule->>'count')::int
  ) dates;
  if weekly_dates is null then raise exception 'campaign_operation_invalid' using errcode='22023';end if;
 end if;
 snapshot:=jsonb_build_object('environment','test','owner',actor,'intent',intent,
  'editor_id',saved->'editor_id','revision',revision,'draft',case when op<>'cancel' then draft end,'destinations',destinations,'batch_due',batch_due,'pending_count',pending_count,'batch_messages',batch_snapshot,'weekly_dates',weekly_dates,'retry_fingerprint',retry_plan->>'fingerprint','paused_at',parent->>'paused_at');
 if op='cancel' then
  snapshot:=snapshot||jsonb_build_object('native_product_remote',coalesce(saved->'productRemote','false'::jsonb));
 end if;
 if media_snapshot<>'[]'::jsonb then
  snapshot:=snapshot||jsonb_build_object('media',media_snapshot,'effective_blocks',effective_blocks);
 end if;
 if is_commercial then
  snapshot:=snapshot||jsonb_build_object('native_commercial_fingerprint',commercial_preview->'confirmation_fingerprint',
   'native_commercial_messages',commercial_preview#>'{preview,messages}');
 end if;
 digest:=encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
 requires_media_integrity:=is_commercial or media_snapshot<>'[]'::jsonb or (op='retry' and (
  jsonb_typeof(retry_plan->'messages') is distinct from 'array' or exists(
   select 1 from jsonb_array_elements(case when jsonb_typeof(retry_plan->'messages')='array'
    then retry_plan->'messages' else '[]'::jsonb end) r
   where coalesce(r->>'kind','') not in ('text','link') or nullif(r->>'media_path','') is not null)));
 if p_phase='review' and (proposed.fingerprint is distinct from digest or
  (requires_media_integrity and not proposed.requires_media_integrity) or
  (expected_albums is not null and proposed.album_queue_expectation is null)) then
  raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
 if p_phase in ('preview','review') then
  if p_phase='preview' then
  insert into neo_private.connect_campaign_operation_previews(owner_id,intent,fingerprint,expires_at,album_queue_expectation,requires_media_integrity,native_commercial_fingerprint)
   values(actor,intent,digest,clock_timestamp()+interval '5 minutes',
    case when expected_albums is not null then jsonb_build_object('destinations',native_ids,'albums',expected_albums) end,requires_media_integrity,commercial_preview->>'confirmation_fingerprint')
   returning * into proposed;
  end if;
  return jsonb_build_object('id',proposed.id,'campaign_id',campaign,'publication_id',publication,'revision',revision,'action',op,'title',draft->>'title',
   'planned_local',case when op='schedule' then draft->>'planned_local'
    when op in ('cancel','replace_schedule') then to_char(batch_due at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI') end,
   'commercial',is_commercial,'commercial_publish_enabled',commercial_preview->'publish_enabled','pending_count',pending_count,'weekly_dates',weekly_dates,'new_local',new_local,
   'destinations',(select jsonb_agg(d->'name') from jsonb_array_elements(destinations) d),
   'messages',case when op in ('pause','resume') then '[]'::jsonb
    when op='retry' then coalesce((select jsonb_agg(b->'body') from jsonb_array_elements(retry_plan->'messages') b),'[]'::jsonb)
    when op='replace_schedule' and is_commercial then reviewed_blocks
    when op in ('cancel','replace_schedule') then (select jsonb_agg(b->'text') from jsonb_array_elements(batch_snapshot) b)
    else reviewed_blocks end);
 end if;
 if requires_media_integrity and not media_execution_verified then
  raise exception 'campaign_operation_media_execution_unverified' using errcode='55000';end if;
 if proposed.fingerprint is distinct from digest then
  raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
 issued:=clock_timestamp();
 if proposed.expires_at<=issued then
  raise exception 'campaign_operation_expired' using errcode='55000';end if;
 update neo_private.connect_campaign_operation_previews set confirmed_totp_at=totp_at where id=proposed.id;
 insert into neo_private.connect_campaign_operation_confirmations
  (id,owner_id,environment,campaign_id,publication_id,revision,action,fingerprint,confirmed_at,expires_at)
  values(proposed.id,actor,'test',campaign,publication,revision,op,digest,issued,proposed.expires_at);
 if not neo_private.connect_campaign_consume_confirmation(proposed.id,actor,'test',campaign,publication,revision,op,digest) then
  raise exception 'campaign_operation_confirmation_required' using errcode='55000';end if;
 if op='recurrence' then
  response:=public.neo_campaign_weekly_v1('schedule',weekly_rule||
   case when weekday_times is null then '{}'::jsonb else jsonb_build_object('times',
    (select jsonb_agg(distinct value order by value) from jsonb_each_text(weekday_times))) end||jsonb_build_object(
   'campaign_id',campaign,'publication_id',publication,'request_id',proposed.id,'source_revision',revision,
   'dates',weekly_dates,'confirmed',true));
  if (response->>'id')::uuid is distinct from proposed.id or response->'dates' is distinct from weekly_dates then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  select jsonb_agg(jsonb_build_object('publication_id',o.publication_id,'batch_id',o.batch_id,'state','registered')
   order by o.local_time) into outcomes from neo_private.campaign_weekly_occurrences o where o.series_id=proposed.id;
  if jsonb_array_length(outcomes) is distinct from jsonb_array_length(weekly_dates) then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('state','registered','publications',outcomes,'series_id',proposed.id);
 elsif op='replace_schedule' and is_commercial then
  if commercial_preview->'publish_enabled' is distinct from 'true'::jsonb then
   raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
  response:=public.neo_campaign_central_v1('product_save',jsonb_build_object(
   'campaign_id',campaign,'publication_id',publication,'request_id',proposed.id,
   'revision',revision,'draft',draft||jsonb_build_object('planned_local',new_local)));
  if (response->>'revision')::integer is distinct from revision+1 then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  replacement_preview:=public.neo_campaign_central_v1('product_preview',jsonb_build_object(
   'campaign_id',campaign,'publication_id',publication,'revision',revision+1,'scheduled',true));
  if replacement_preview->'preview_valid' is distinct from 'true'::jsonb
   or replacement_preview->'publish_enabled' is distinct from 'true'::jsonb
   or replacement_preview->>'confirmation_fingerprint' is distinct from commercial_preview->>'confirmation_fingerprint'
   or replacement_preview->'preview' is distinct from commercial_preview->'preview' then
   raise exception 'campaign_operation_preview_changed' using errcode='40001';end if;
  response:=public.neo_campaign_central_v1('product_replace',jsonb_build_object(
   'campaign_id',campaign,'publication_id',publication,'batch_id',batch,'request_id',proposed.id,
   'revision',revision+1,'confirmed',true,'scheduled',true,'fingerprint',commercial_preview->>'confirmation_fingerprint'));
  if (response->>'batch_id')::uuid is distinct from proposed.id
   or not exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=batch and b.cancelled_at is not null)
   or not exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=proposed.id and b.owner_id=actor
    and b.editor_id=(saved->>'editor_id')::uuid and b.revision=operation.revision+1 and b.cancelled_at is null
    and b.due_at=new_local::timestamp at time zone 'America/Sao_Paulo') then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('state','registered','batch_id',proposed.id);
 elsif op='replace_schedule' then
  perform public.neo_campaign_central_v1('edit_scheduled',jsonb_build_object('campaign_id',campaign,'publication_id',publication,
   'batch_id',batch,'revision',revision,'confirmed',true));
  if not exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=batch and b.cancelled_at is not null) then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=public.neo_campaign_central_v1('save',jsonb_build_object('campaign_id',campaign,'publication_id',publication,
   'request_id',proposed.id,'revision',revision,'draft',draft||jsonb_build_object('planned_local',new_local)));
  if (response->>'revision')::integer is distinct from revision+1 then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=public.neo_campaign_central_v1('schedule',jsonb_build_object('campaign_id',campaign,'publication_id',publication,
   'request_id',proposed.id,'revision',revision+1,'confirmed',true,'local_time',new_local));
  if (response->>'batch_id')::uuid is distinct from proposed.id then raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('state','registered','batch_id',proposed.id);
 elsif op in ('pause','resume') then
  response:=public.neo_campaign_central_v1('set_enabled',jsonb_build_object('campaign_id',campaign,
   'expected_enabled',intent->'expected_enabled','enabled',desired_enabled,'confirmed',true));
  if response->'enabled' is distinct from to_jsonb(desired_enabled) then raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('state',case when desired_enabled then 'resumed' else 'paused' end);
 elsif op='retry' then
  response:=public.neo_campaign_central_v1('retry_commit',retry_args||jsonb_build_object(
   'request_id',proposed.id,'fingerprint',retry_plan->>'fingerprint','confirmed',true));
  if (response->>'batch_id')::uuid is distinct from proposed.id then raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('state','registered','batch_id',proposed.id);
 elsif op='cancel' then
  -- Private product revisions require the native commercial cancellation.
  -- Cancellation does not dispatch media and remains available with the media gate closed.
  if saved->'productRemote'='true'::jsonb then
   perform public.neo_campaign_central_v1('product_cancel',jsonb_build_object('campaign_id',campaign,
    'publication_id',publication,'batch_id',batch,'confirmed',true));
  else
   perform public.neo_campaign_central_v1('cancel',jsonb_build_object('campaign_id',campaign,'publication_id',publication,'batch_id',batch));
  end if;
  if not exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=batch and b.cancelled_at is not null)
   then raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('batch_id',batch,'state','cancelled');
 elsif is_commercial then
  if commercial_preview->'publish_enabled' is distinct from 'true'::jsonb then
   raise exception 'campaign_operation_commercial_unavailable' using errcode='55000';end if;
  response:=public.neo_campaign_central_v1('product_publish',jsonb_build_object(
   'campaign_id',campaign,'publication_id',publication,'request_id',proposed.id,
   'revision',revision,'confirmed',true,'scheduled',op='schedule','fingerprint',commercial_preview->'confirmation_fingerprint'));
  if nullif(response->>'batch_id','') is null then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('batch_id',(response->>'batch_id')::uuid,'state','registered');
 else
  response:=public.neo_campaign_central_v1(op,jsonb_build_object('campaign_id',campaign,'publication_id',publication,
   'request_id',proposed.id,'revision',revision,'confirmed',true,'local_time',case when op='schedule' then draft->>'planned_local' end));
  if nullif(response->>'batch_id','') is null then
   raise exception 'campaign_operation_result_unavailable' using errcode='55000';end if;
  response:=jsonb_build_object('batch_id',(response->>'batch_id')::uuid,'state','registered');
 end if;
 if expected_albums is not null then
  for validation_batch in
   select (response->>'batch_id')::uuid where response ? 'batch_id'
   union all select (item->>'batch_id')::uuid from jsonb_array_elements(coalesce(response->'publications','[]'::jsonb)) item
  loop
   perform neo_private.connect_campaign_assert_album_queue(validation_batch,native_ids,expected_albums);
  end loop;
 end if;
 update neo_private.connect_campaign_operation_previews set result=response where id=proposed.id;
 return response;
end;
$$;
revoke all on function public.neo_campaign_operation_browser_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.neo_campaign_operation_browser_v1(text,jsonb) to authenticated;
commit;
