-- Production native album transport. Existing authentication and dispatch gates remain intact.
create table neo_private.campaign_album_gate_v1(singleton boolean primary key default true check(singleton),enabled boolean not null default false,approved_version text,check(not enabled or approved_version is not null));
revoke all on neo_private.campaign_album_gate_v1 from public,anon,authenticated,service_role;
insert into neo_private.campaign_album_gate_v1(singleton,enabled,approved_version) values(true,true,'0.2.33');
create function neo_private.campaign_album_device_ok_v1(p_version text) returns boolean language sql stable set search_path=pg_catalog as $fn$ select coalesce((select enabled and approved_version=p_version from neo_private.campaign_album_gate_v1 where singleton),false) $fn$;
revoke all on function neo_private.campaign_album_device_ok_v1(text) from public,anon,authenticated,service_role;
alter table neo_private.campaign_wa_rich_messages add column album_items jsonb,add column album_receipt jsonb,add column album_delivery_evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(album_delivery_evidence)='object');
alter table neo_private.campaign_wa_rich_messages drop constraint campaign_wa_rich_messages_kind_check,add constraint campaign_wa_rich_messages_kind_check check(kind in ('text','image','link','product','document','community','file','album'));
alter table neo_private.campaign_wa_rich_messages add constraint campaign_album_items_kind_01437 check(case when kind='album' then album_items is not null and jsonb_typeof(album_items)='array' and jsonb_array_length(album_items) between 2 and 4 and media_bucket is null and media_path is null else album_items is null and album_receipt is null end);
CREATE OR REPLACE FUNCTION neo_private.campaign_validate_album_draft()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare invalid boolean;
begin
 if not jsonb_path_exists(new.draft,'$.blocks[*].album_id') then return new; end if;
 if new.channel<>'whatsapp' then
  raise exception 'campaign_album_channel' using errcode='22023';
 end if;
 with images as (
  select b, n, b->>'album_id' as album, b->>'id' as image_id,
   case when o.metadata->>'size' ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::bigint end as bytes,
   o.metadata->>'mimetype' as mime
  from jsonb_array_elements(new.draft->'blocks') with ordinality as blocks(b,n)
  left join storage.objects o on o.bucket_id='neo-campaign-images'
   and o.name=b->>'media_path' and o.owner_id=new.owner_id::text
  where b ? 'album_id'
 )
 select exists(
  select 1 from images where b->>'type' is distinct from 'image'
   or coalesce(album,'') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or coalesce(image_id,'') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or (b->>'media_path') is distinct from (new.owner_id::text||'/'||image_id||'.jpg')
   or mime is distinct from 'image/jpeg' or bytes is null or bytes not between 5 and 1048576
   or (b ? 'text' and jsonb_typeof(b->'text')<>'string')
   or length(coalesce(b->>'text',''))>1000
  union all
  select 1 from images group by album having count(*) not between 2 and 4
   or count(*)<>max(n)-min(n)+1 or sum(bytes)>10485760
  union all
  select 1 from jsonb_array_elements(new.draft->'blocks') b
   where b->>'id' in (select image_id from images)
   group by b->>'id' having count(*)>1
 ) into invalid;
 if invalid then raise exception 'campaign_album_invalid' using errcode='22023'; end if;
 return new;
end $function$
;
revoke all on function neo_private.campaign_validate_album_draft() from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_validate_album_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare children jsonb; expected integer; parent_id text;
begin
 if tg_op='UPDATE' and new.album_items is distinct from old.album_items then
  raise exception 'rich_album_items_immutable' using errcode='22023';
 end if;
 if tg_op='UPDATE' and old.album_receipt is not null and new.album_receipt is distinct from old.album_receipt then
  raise exception 'rich_album_receipt_immutable' using errcode='22023';
 end if;
 if new.album_receipt is null then
  if new.album_items is not null and new.state='accepted' then
   raise exception 'rich_album_receipt_required' using errcode='22023';
  end if;
  return new;
 end if;
 if new.album_items is null or jsonb_typeof(new.album_items)<>'array'
  or jsonb_typeof(new.album_receipt)<>'object'
  or new.album_receipt - array['message_id','media'] <> '{}'::jsonb
  or new.state not in ('accepted','uncertain') then
  raise exception 'rich_album_receipt_invalid' using errcode='22023';
 end if;
 if tg_op='UPDATE' and new.album_receipt is not distinct from old.album_receipt and new.state=old.state then return new;end if;
 if tg_op<>'UPDATE' then raise exception 'rich_album_receipt_invalid' using errcode='22023';end if;
 if old.state<>'started' or old.album_receipt is not null or new.fence is distinct from old.fence then
  raise exception 'rich_album_receipt_invalid' using errcode='22023';
 end if;
 expected:=jsonb_array_length(new.album_items);
 children:=coalesce(new.album_receipt->'media','[]'::jsonb);
 parent_id:=new.album_receipt->>'message_id';
 if expected not between 2 and 4 or jsonb_typeof(children)<>'array'
  or coalesce(length(parent_id),0)>160
  or (new.album_receipt->'message_id' is not null and jsonb_typeof(new.album_receipt->'message_id') not in ('string','null')) then
  raise exception 'rich_album_receipt_invalid' using errcode='22023';
 end if;
 if jsonb_array_length(children)>expected
  or (jsonb_array_length(children)>0 and coalesce(length(parent_id),0)=0)
  or (new.state='accepted' and (jsonb_array_length(children)<>expected
     or coalesce(length(parent_id),0)=0 or parent_id is distinct from new.receipt_id))
  or exists(select 1 from jsonb_array_elements(children) with ordinality as x(item,n)
   where jsonb_typeof(item)<>'object' or item-array['index','messageId']<>'{}'::jsonb
    or item->'index' is distinct from to_jsonb(n-1)
    or jsonb_typeof(item->'messageId') is distinct from 'string'
    or length(item->>'messageId') not between 1 and 160
    or item->>'messageId'=parent_id)
  or (select count(distinct item->>'messageId') from jsonb_array_elements(children) as x(item))<>jsonb_array_length(children)
 then raise exception 'rich_album_receipt_invalid' using errcode='22023'; end if;
 return new;
end $function$
;
revoke all on function neo_private.campaign_validate_album_receipt() from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_album_items_valid_v1(p_owner uuid, p_items jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
declare item jsonb; n bigint; total bigint:=0; ids text[]:='{}';
begin
 if p_owner is null or jsonb_typeof(p_items) is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_items) not between 2 and 4 then return false;end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item) is distinct from 'object' or item-array['id','media_path','text']<>'{}'::jsonb
   or jsonb_typeof(item->'id') is distinct from 'string'
   or coalesce(item->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or item->>'id'=any(ids) or jsonb_typeof(item->'text') is distinct from 'string'
   or length(item->>'text')>1000 or item->>'media_path' is distinct from p_owner::text||'/'||(item->>'id')||'.jpg'
  then return false;end if;
  ids:=array_append(ids,item->>'id');
  select case when o.metadata->>'size' ~ '^[0-9]{1,8}$' then (o.metadata->>'size')::bigint end into n
   from storage.objects o where o.bucket_id='neo-campaign-images' and o.name=item->>'media_path' and o.owner_id=p_owner::text and o.metadata->>'mimetype'='image/jpeg';
  if n is null or n not between 5 and 1048576 then return false;end if;
  total:=total+n;
 end loop;
 return total<=10485760;
end $function$
;
revoke all on function neo_private.campaign_album_items_valid_v1(uuid,jsonb) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_block_album_dispatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
begin
 if exists(select 1 from neo_private.campaign_editor_versions v where v.editor_id=new.editor_id
  and v.revision=new.revision and jsonb_path_exists(v.draft,'$.blocks[*].album_id')) then
  if tg_table_name<>'campaign_wa_rich_batches' or not coalesce((select enabled from neo_private.campaign_album_gate_v1 where singleton),false) then
   raise exception 'campaign_album_dispatch_disabled' using errcode='55000';
  end if;
 end if;
 return new;
end $function$
;
revoke all on function neo_private.campaign_block_album_dispatch() from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_album_child_evidence_01433(p_evidence jsonb, p_index integer, p_status text, p_error text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
declare row_data jsonb; k text;
begin
 if p_index not between 0 and 3 or p_status not in ('server_ack','delivery_ack','send_error') or p_at is null then raise exception 'invalid album evidence' using errcode='22023';end if;
 k:=p_index::text;
 row_data:=coalesce(p_evidence->k,'{}'::jsonb);
 if p_status in ('server_ack','delivery_ack') and not row_data ? 'server_ack_at' then row_data:=row_data||jsonb_build_object('server_ack_at',p_at);end if;
 if p_status='delivery_ack' and not row_data ? 'delivery_ack_at' then row_data:=row_data||jsonb_build_object('delivery_ack_at',p_at);end if;
 if p_status='send_error' and not row_data ? 'delivery_ack_at' and not row_data ? 'send_error_at' then
  row_data:=row_data||jsonb_build_object('send_error_at',p_at,'send_error_code',case when coalesce(p_error,'') ~ '^[0-9]{1,5}$' then p_error else 'unknown' end);
 end if;
 return jsonb_set(coalesce(p_evidence,'{}'::jsonb),array[k],row_data,true);
end $function$
;
revoke all on function neo_private.campaign_album_child_evidence_01433(jsonb,integer,text,text,timestamp with time zone) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_album_evidence_complete_01433(p_evidence jsonb, p_count integer, p_key text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 select p_count between 2 and 4 and p_key in ('server_ack_at','delivery_ack_at') and
 not exists(select 1 from generate_series(0,p_count-1) i where nullif(p_evidence->i::text->>p_key,'') is null)
$function$
;
revoke all on function neo_private.campaign_album_evidence_complete_01433(jsonb,integer,text) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION neo_private.campaign_record_album_child_01433(p_owner uuid, p_device uuid, p_connection uuid, p_data jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare target neo_private.campaign_wa_rich_messages%rowtype; child_index integer; ev jsonb; child jsonb; ts timestamptz:=statement_timestamp(); expected integer; failed jsonb;
begin
 begin
  select m.* into strict target from neo_private.campaign_wa_rich_messages m
   where m.owner_id=p_owner and m.device_id=p_device and m.connection_id=p_connection
   and m.group_jid=p_data->>'group_jid' and m.kind='album' and m.state in ('accepted','uncertain')
   and m.sent_at>ts-interval '7 days' and m.album_receipt is not null
   and exists(select 1 from jsonb_array_elements(m.album_receipt->'media') a where a->>'messageId'=p_data->>'message_id')
   for update;
 exception when no_data_found then return false;end;
 select (a->>'index')::integer into strict child_index from jsonb_array_elements(target.album_receipt->'media') a where a->>'messageId'=p_data->>'message_id';
 ev:=neo_private.campaign_album_child_evidence_01433(target.album_delivery_evidence,child_index,p_data->>'status',p_data->>'error_code',ts);
 expected:=jsonb_array_length(target.album_items);
 select value into failed from jsonb_each(ev) where value ? 'send_error_at' and not value ? 'delivery_ack_at' order by key limit 1;
 update neo_private.campaign_wa_rich_messages set album_delivery_evidence=ev,
  server_ack_at=case when target.state='accepted' and neo_private.campaign_album_evidence_complete_01433(ev,expected,'server_ack_at') then coalesce(target.server_ack_at,ts) else target.server_ack_at end,
  delivery_ack_at=case when target.state='accepted' and neo_private.campaign_album_evidence_complete_01433(ev,expected,'delivery_ack_at') then coalesce(target.delivery_ack_at,ts) else target.delivery_ack_at end,
  send_error_at=case when failed is not null then coalesce(target.send_error_at,ts) else target.send_error_at end,
  send_error_code=case when failed is not null then failed->>'send_error_code' else target.send_error_code end
 where id=target.id;
 return true;
end $function$
;
revoke all on function neo_private.campaign_record_album_child_01433(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
create trigger campaign_validate_album_draft before insert or update on neo_private.campaign_editor_versions for each row execute function neo_private.campaign_validate_album_draft();
create trigger campaign_validate_album_receipt before insert or update of state,album_receipt,album_items on neo_private.campaign_wa_rich_messages for each row execute function neo_private.campaign_validate_album_receipt();
create trigger campaign_block_album_dispatch before insert on neo_private.campaign_dispatch_batch for each row execute function neo_private.campaign_block_album_dispatch();
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure) is distinct from '531b448ebd82b7ff8278d32d23464395' then raise exception 'baseline changed: connect_wa_reconnect_admin';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.connect_wa_reconnect_admin(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=auth.uid(); target uuid; request_key uuid; link uuid; command_kind text; job neo_private.connect_wa_reconnect_requests;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_admin_required' using errcode='42501';end if;
 if p_action='wa_reconnect_status' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'device_id',r.device_id,'connection_id',r.connection_id,'command',r.command,
    'state',case when r.state in ('queued','claimed') and r.expires_at<=clock_timestamp() then 'expired' else r.state end,
    'created_at',r.created_at,'expires_at',r.expires_at,'result',r.result))
   from (select distinct on (device_id) * from neo_private.connect_wa_reconnect_requests
    where owner_id=actor order by device_id,created_at desc,id desc) r),'[]'::jsonb);
 end if;
 if p_action is distinct from 'wa_reconnect_request' or jsonb_typeof(p_data) is distinct from 'object'
  or (p_data-array['id','request_id','command'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 command_kind:=coalesce(p_data->>'command','reconnect');
 if command_kind not in ('reconnect','sync_groups') then raise exception 'connect_command_invalid' using errcode='22023';end if;
 target:=(p_data->>'id')::uuid; request_key:=(p_data->>'request_id')::uuid;
 if target is null or request_key is null then raise exception 'connect_command_invalid' using errcode='22023';end if;
 perform 1 from neo_private.connect_devices where id=target and owner_id=actor and state='approved' and (command_kind='reconnect' or version in ('0.2.30','0.2.31','0.2.32','0.2.33')) for share;
 if not found then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target,0));
 select * into job from neo_private.connect_wa_reconnect_requests where id=request_key;
 if found then
  if job.owner_id<>actor or job.device_id<>target or job.command<>command_kind then raise exception 'connect_command_conflict' using errcode='23505';end if;
  return jsonb_build_object('id',job.id,'state',case when job.state in ('queued','claimed') and job.expires_at<=clock_timestamp() then 'expired' else job.state end);
 end if;
 -- Never guess which account to reconnect.
 select case when count(*)=1 then (array_agg(id))[1] end into link
  from neo_private.connect_wa_connections where owner_id=actor and device_id=target and status<>'revoked';
 if link is null then raise exception 'connect_single_binding_required' using errcode='55000';end if;
 select * into job from neo_private.connect_wa_reconnect_requests where owner_id=actor and device_id=target
  and connection_id=link and state in ('queued','claimed') and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then
  if job.command<>command_kind then raise exception 'connect_command_busy' using errcode='55000';end if;
  return jsonb_build_object('id',job.id,'state',job.state);
 end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests where device_id=target and created_at>clock_timestamp()-interval '15 seconds') then
  raise exception 'connect_command_rate_limit' using errcode='55000';
 end if;
 insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,command)
 values(request_key,actor,target,link,command_kind) returning * into job;
 return jsonb_build_object('id',job.id,'state',job.state);
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)'::regprocedure) is distinct from '66fe8da1f439e34407c61be3b5c36989' then raise exception 'baseline changed: connect_wa_reconnect_device';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.connect_wa_reconnect_device(p_action text, p_device uuid, p_secret text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare actor uuid:=neo_private.connect_wa_assert_device(p_device,p_secret); job neo_private.connect_wa_reconnect_requests; link uuid; outcome text; group_rows jsonb; actual_revision bigint;
begin
 if neo_private.campaign_admin_allowed() is distinct from true then raise exception 'connect_device_unavailable' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'connect_command_invalid' using errcode='22023';end if;
 link:=(p_data->>'connection_id')::uuid;
 if p_action='wa_reconnect_claim' then
  if (p_data-array['connection_id'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
  if link is null then return null;end if;
  select c.revision into actual_revision from neo_private.connect_wa_connections c where c.id=link and c.owner_id=actor and c.device_id=p_device and c.status<>'revoked' for share;
  if not found then return null;end if;
  select * into job from neo_private.connect_wa_reconnect_requests r where r.owner_id=actor and r.device_id=p_device
   and r.connection_id=link and (r.command='reconnect' or exists (
    select 1 from neo_private.connect_devices where id=p_device and version in ('0.2.30','0.2.31','0.2.32','0.2.33')))
   and r.state='queued' and r.expires_at>clock_timestamp() order by r.created_at limit 1 for update skip locked;
  if not found then return null;end if;
  update neo_private.connect_wa_reconnect_requests set state='claimed',claimed_at=clock_timestamp(),sync_revision=actual_revision,fence=gen_random_uuid() where id=job.id returning * into job;
  return jsonb_build_object('id',job.id,'connection_id',job.connection_id,'command',job.command,'fence',job.fence,'expires_at',job.expires_at);
 end if;
 if p_action is distinct from 'wa_reconnect_finish' or (p_data-array['id','fence','connection_id','result','groups'])<>'{}'::jsonb then raise exception 'connect_command_invalid' using errcode='22023';end if;
 outcome:=p_data->>'result';
 if outcome is null or outcome not in ('connected','groups_synced','no_saved_session','busy','connection_changed','local_error') then raise exception 'connect_command_invalid' using errcode='22023';end if;
 select * into job from neo_private.connect_wa_reconnect_requests r where r.id=(p_data->>'id')::uuid and r.owner_id=actor
  and r.device_id=p_device and r.connection_id=link and r.fence=(p_data->>'fence')::uuid for update;
 if not found then raise exception 'connect_command_unavailable' using errcode='42501';end if;
 if (job.command='reconnect' and outcome='groups_synced') or (job.command='sync_groups' and outcome='connected')
    or ((p_data?'groups')<>(outcome='groups_synced')) then raise exception 'connect_command_invalid' using errcode='22023';end if;
 if job.state in ('connected','failed') and job.result=outcome then
  return jsonb_build_object('ok',true,'revision',job.completed_revision);
 end if;
 if job.state<>'claimed' or job.expires_at<=clock_timestamp() then return jsonb_build_object('ok',false);end if;
 if outcome='connected' and not exists(select 1 from neo_private.connect_wa_connections c where c.id=link and c.device_id=p_device
   and c.owner_id=actor and c.status='connected' and c.last_seen_at>=job.claimed_at and c.last_seen_at>clock_timestamp()-interval '30 seconds')
 then return jsonb_build_object('ok',false);end if;
 if outcome='groups_synced' then
  group_rows:=p_data->'groups';
  if jsonb_typeof(group_rows) is distinct from 'array' or pg_column_size(group_rows)>131072 then
   raise exception 'connect_command_invalid' using errcode='22023';
  end if;
  if jsonb_array_length(group_rows)>500 or exists(
   select 1 from jsonb_array_elements(group_rows) r(item)
   where jsonb_typeof(item)<>'object' or (item-array['group_jid','display_name','participant_count'])<>'{}'::jsonb
     or coalesce(item->>'group_jid','') !~ '^[0-9-]{1,64}@g[.]us$'
     or jsonb_typeof(item->'display_name') is distinct from 'string'
     or char_length(btrim(item->>'display_name')) not between 1 and 120
     or case when item->>'participant_count' is null then false
       when jsonb_typeof(item->'participant_count')<>'number' or item->>'participant_count' !~ '^[0-9]{1,10}$' then true
       else (item->>'participant_count')::numeric>2147483647 end
  ) or exists(select 1 from jsonb_array_elements(group_rows) r(item) group by item->>'group_jid' having count(*)>1)
  then raise exception 'connect_command_invalid' using errcode='22023';end if;
  select c.revision into actual_revision from neo_private.connect_wa_connections c
   where c.id=link and c.device_id=p_device and c.owner_id=actor and c.status='connected' for update;
  if not found or actual_revision is distinct from job.sync_revision then
   update neo_private.connect_wa_reconnect_requests set state='failed',result='connection_changed',finished_at=clock_timestamp() where id=job.id;
   return jsonb_build_object('ok',true);
  end if;
  -- Remote refresh updates only the metadata of already authorized groups.
  -- An incomplete snapshot must leave the previous selection intact.
  if exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=link
    and not exists(select 1 from jsonb_array_elements(group_rows) r(item) where item->>'group_jid'=g.group_jid)) then
   update neo_private.connect_wa_reconnect_requests set state='failed',result='local_error',finished_at=clock_timestamp() where id=job.id;
   return jsonb_build_object('ok',true);
  end if;
  update neo_private.connect_wa_selected_groups g set display_name=btrim(r.item->>'display_name'),
   participant_count=(r.item->>'participant_count')::integer,updated_at=clock_timestamp()
   from jsonb_array_elements(group_rows) r(item) where g.connection_id=link and g.group_jid=r.item->>'group_jid';
  update neo_private.connect_wa_connections set revision=revision+1,last_synced_at=clock_timestamp()
   where id=link returning revision into actual_revision;
 end if;
 update neo_private.connect_wa_reconnect_requests set state=case when outcome in ('connected','groups_synced') then 'connected' else 'failed' end,
  completed_revision=case when outcome='groups_synced' then actual_revision end,
  result=outcome,finished_at=clock_timestamp() where id=job.id;
 return jsonb_build_object('ok',true,'revision',case when outcome='groups_synced' then actual_revision end);
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure) is distinct from '2c94e3614f606a486162fc684aa5ef8b' then raise exception 'baseline changed: neo_campaign_rich_device_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_rich_device_v1(p_action text, p_device uuid, p_secret text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 d neo_private.connect_devices%rowtype;
 t neo_private.campaign_wa_official_config%rowtype;
 m neo_private.campaign_wa_rich_messages%rowtype;
 v_fence uuid;
 outcome text;
 receipt text;
begin
 if actor is null or p_device is null or p_secret is null or p_secret !~ '^[0-9a-f]{64}$'
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'rich_device_unauthorized' using errcode='42501';end if;
 select * into d from neo_private.connect_devices where id=p_device and owner_id=actor
 and state='approved' and version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and last_seen>now()-interval '90 seconds'
 and secret_hash=sha256(convert_to(p_secret,'UTF8'));
 if not found then raise exception 'rich_device_unauthorized' using errcode='42501';end if;
 select * into strict t from neo_private.campaign_wa_official_config where singleton;
 if not (select enabled from neo_private.campaign_wa_rich_control where singleton)
 or not neo_private.campaign_wa_official_ready(actor,t.connection_id,t.group_jid)
 or not exists(select 1 from neo_private.connect_wa_connections c where c.id=t.connection_id and c.device_id=p_device)
 then return null;end if;
 if p_action='delivery_receipt' then
  -- No recipient IDs, content or phone numbers persisted. Match only the authenticated device's own dispatch.
  if d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or coalesce(p_data->>'status','') not in ('server_ack','delivery_ack','send_error')
    or coalesce(length(p_data->>'message_id'),0) not between 1 and 160
    or coalesce(p_data->>'group_jid','') !~ '^[0-9-]{1,64}@g[.]us$' then
    raise exception 'campaign_delivery_receipt_invalid' using errcode='22023';end if;
  if neo_private.campaign_record_album_child_01433(actor,p_device,t.connection_id,p_data) then return jsonb_build_object('ok',true);end if;
  update neo_private.campaign_wa_rich_messages as receipt_row set
    server_ack_at=case when p_data->>'status' in ('server_ack','delivery_ack') then coalesce(receipt_row.server_ack_at,now()) else receipt_row.server_ack_at end,
    delivery_ack_at=case when p_data->>'status'='delivery_ack' then coalesce(receipt_row.delivery_ack_at,now()) else receipt_row.delivery_ack_at end,
    send_error_at=case when p_data->>'status'='send_error' then coalesce(receipt_row.send_error_at,now()) else receipt_row.send_error_at end,
    send_error_code=case when p_data->>'status'='send_error' then case when coalesce(p_data->>'error_code','') ~ '^[0-9]{1,5}$' then p_data->>'error_code' else 'unknown' end else receipt_row.send_error_code end
   where receipt_row.owner_id=actor and receipt_row.device_id=p_device and receipt_row.connection_id=t.connection_id
    and receipt_row.state='accepted' and receipt_row.album_items is null and receipt_row.receipt_id=p_data->>'message_id' and receipt_row.group_jid=p_data->>'group_jid'
    and receipt_row.sent_at>now()-interval '7 days';
  return jsonb_build_object('ok',found);
 end if;
  if p_action='claim' then
  perform pg_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0));
  perform pg_advisory_xact_lock(hashtextextended('campaign-rich-owner:'||actor::text,0));
  -- Não reexecutar entregas com desfecho incerto. Timeout vira estado terminal.
  update neo_private.campaign_wa_rich_messages set state='uncertain'
   where owner_id=actor and state in ('leased','started') and lease_until<now();
  select job.* into m from neo_private.campaign_wa_rich_messages job
   join neo_private.campaign_wa_rich_batches b on b.id=job.batch_id
   where job.owner_id=actor and job.connection_id=t.connection_id
    and neo_private.campaign_wa_official_allowed(actor,t.connection_id,job.group_jid)
    and b.cancelled_at is null and job.state='waiting' and job.due_at<=now() and not neo_private.campaign_wa_deadline_reached_01429(job.batch_id,job.due_at)
    and neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') and neo_private.campaign_wa_review_allows(job.batch_id)
    and (job.kind<>'file' or (d.version in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_v1'='true'::jsonb and coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)))
    
    and (job.kind<>'file' or job.original_mime not in ('video/mp4','video/quicktime') or (d.version in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'native_video_v1'='true'::jsonb))
    and (job.kind<>'file' or exists(select 1 from storage.objects o
      where o.bucket_id='neo-campaign-originals' and o.name=job.media_path
      and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then
         ((o.metadata->>'size')::int between 8 and 5242880 and job.original_mime in ('application/pdf','video/mp4'))
         or (d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_25mb'='true'::jsonb and (job.original_mime='video/mp4' or (job.original_mime='video/quicktime' and d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_mov'='true'::jsonb))
             and (o.metadata->>'size')::int between 8 and 26214400) or (d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_50mb'='true'::jsonb and job.original_mime in ('application/pdf','video/mp4','video/quicktime') and (o.metadata->>'size')::int between 8 and 52428800)
         else false end))
    and (job.kind<>'album' or (neo_private.campaign_album_device_ok_v1(d.version) and p_data->'album_v1'='true'::jsonb and neo_private.campaign_album_items_valid_v1(actor,job.album_items)))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages preceding
        where preceding.batch_id=job.batch_id and preceding.connection_id=job.connection_id
          and preceding.group_jid=job.group_jid and preceding.sequence<job.sequence
          and (preceding.state<>'accepted' or (preceding.send_error_at is not null and preceding.delivery_ack_at is null)))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages recent
        where recent.batch_id=job.batch_id and recent.state='accepted' and recent.sent_at>now()-interval '3 seconds')
    and not exists(select 1 from neo_private.campaign_wa_rich_messages active
        where active.owner_id=actor and active.state in ('leased','started'))
   order by job.due_at,b.created_at,job.sequence limit 1 for update of job skip locked;
  if not found then return null;end if;
  update neo_private.campaign_wa_rich_messages set state='leased',attempts=1,
   fence=gen_random_uuid(),lease_until=now()+case when m.kind='album' then interval '240 seconds' when m.kind='file' then interval '180 seconds' else interval '60 seconds' end,device_id=p_device where id=m.id returning * into m;
  insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'leased',p_device);
  return jsonb_build_object('id',m.id,'fence',m.fence,'connection_id',m.connection_id);
 end if;
 if p_action not in ('start','finish') then raise exception 'rich_action_invalid' using errcode='22023';end if;
 v_fence:=(p_data->>'fence')::uuid;
 select * into m from neo_private.campaign_wa_rich_messages
  where id=(p_data->>'id')::uuid and device_id=p_device and owner_id=actor
   and connection_id=t.connection_id and fence=v_fence and lease_until>now()
  for update;
 if not found then raise exception 'rich_lease_invalid' using errcode='42501';end if;
 if p_action='start' then
  perform pg_advisory_xact_lock_shared(hashtextextended('neo-campaign-group-pause-v1',0));
  if exists(select 1 from neo_private.campaign_wa_rich_batches b where b.id=m.batch_id and not neo_private.campaign_parent_enabled(b.editor_id,'whatsapp')) then return null;end if;
  if not neo_private.campaign_wa_review_allows(m.batch_id) then raise exception 'review_required' using errcode='42501';end if;
  if not neo_private.campaign_wa_official_allowed(actor,t.connection_id,m.group_jid)
     then raise exception 'rich_destination_revoked' using errcode='42501';end if;
  
 if m.kind='file' and m.original_mime in ('video/mp4','video/quicktime') and (d.version not in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or p_data->'native_video_v1' is distinct from 'true'::jsonb) then raise exception 'native_video_required' using errcode='42501';end if;
 if m.kind='file' and not exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=m.media_path
    and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then
      ((o.metadata->>'size')::int between 8 and 5242880 and m.original_mime in ('application/pdf','video/mp4'))
      or (d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_25mb'='true'::jsonb and (m.original_mime='video/mp4' or (m.original_mime='video/quicktime' and d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_mov'='true'::jsonb))
          and (o.metadata->>'size')::int between 8 and 26214400) or (d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->'originals_50mb'='true'::jsonb and m.original_mime in ('application/pdf','video/mp4','video/quicktime') and (o.metadata->>'size')::int between 8 and 52428800)
      else false end) then raise exception 'rich_original_capacity' using errcode='42501';end if;
 if m.state<>'leased' or (m.kind='file' and (d.version not in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') or p_data->'originals_v1' is distinct from 'true'::jsonb or not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false))) then raise exception 'rich_lease_not_available' using errcode='42501';end if;

  if m.kind='album' and (not neo_private.campaign_album_device_ok_v1(d.version) or p_data->'album_v1' is distinct from 'true'::jsonb or not neo_private.campaign_album_items_valid_v1(actor,m.album_items)) then raise exception 'rich_album_capacity' using errcode='42501';end if;
  if not neo_private.campaign_product_wa_recheck_v1(m.batch_id) then
   update neo_private.campaign_wa_rich_messages set state='cancelled',lease_until=null
   where batch_id=m.batch_id and owner_id=actor and connection_id=m.connection_id and group_jid=m.group_jid
    and (id=m.id or state='waiting');
   insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'cancelled',p_device);
   return null;
  end if;
  if neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at) then
   update neo_private.campaign_wa_rich_messages set state='waiting',lease_until=null,fence=null,device_id=null,attempts=greatest(attempts-1,0) where id=m.id;
   return null;
  end if;
  update neo_private.campaign_wa_rich_messages set state='started' where id=m.id;
  insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'started',p_device);
  return jsonb_build_object('id',m.id,'group_jid',m.group_jid,'kind',m.kind,'text',m.body,
   'media_bucket',m.media_bucket,'media_path',m.media_path,'original_mime',m.original_mime,'original_name',m.original_name,'album_items',m.album_items);
 end if;
 outcome:=p_data->>'outcome';receipt:=nullif(p_data->>'receipt_id','');
 if m.state<>'started' or outcome not in ('accepted','refused','uncertain')
 or (outcome='accepted' and (receipt is null or length(receipt)>200))
 then raise exception 'rich_receipt_invalid' using errcode='22023';end if;
 update neo_private.campaign_wa_rich_messages set state=outcome,receipt_id=case when outcome='accepted' then receipt end,
   album_receipt=case when m.album_items is not null and jsonb_typeof(p_data->'album_receipt')='object' then jsonb_build_object('message_id',p_data->'album_receipt'->'message_id','media',coalesce(p_data->'album_receipt'->'media','[]'::jsonb)) end,
   sent_at=now(),lease_until=null,
   blocked_reason=case when outcome='refused' and receipt is null and ((d.version in ('0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and p_data->>'blocked_reason'='previous_421') or (d.version in ('0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and m.kind='file' and m.original_mime in ('video/mp4','video/quicktime') and p_data->>'blocked_reason'='video_conversion')) then p_data->>'blocked_reason' else null end
   where id=m.id;
 insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id,receipt_present)
   values(m.id,outcome,p_device,receipt is not null and outcome='accepted');
 if outcome<>'accepted' then
  update neo_private.campaign_wa_rich_messages set state='cancelled'
   where batch_id=m.batch_id and owner_id=m.owner_id and connection_id=m.connection_id
    and group_jid=m.group_jid and sequence>m.sequence and state='waiting';
 end if;
 return jsonb_build_object('ok',true);
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure) is distinct from '901e7708d7dc2680b9acae84bf2073d7' then raise exception 'baseline changed: neo_campaign_rich_admin_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_rich_admin_v1(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 t neo_private.campaign_wa_official_config%rowtype;
 v neo_private.campaign_editor_versions%rowtype;
 batch neo_private.campaign_wa_rich_batches%rowtype;
 req uuid;
 current_revision integer;
 local_time text;
 due timestamptz;
 fingerprint text;
 bl jsonb;
 kind text;
 body text;
 image_path text;
 image_bucket text;
 product_row record;
 source_title text;
 n integer:=0; album jsonb; seen_albums text[]:='{}';
 media_size bigint;
 original_mime text;
 original_name text;
 target_key text;
 target_jid text;
begin
 if actor is null or not neo_private.campaign_admin_allowed()
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'rich_admin_not_allowed' using errcode='42501';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'rich_payload_invalid' using errcode='22023';end if;
 select * into strict t from neo_private.campaign_wa_official_config where singleton for share;
 if p_action='diagnostics' then
  return jsonb_build_object('enabled',(select enabled from neo_private.campaign_wa_rich_control where singleton),
   'ready',coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
     and neo_private.campaign_wa_official_ready(actor,t.connection_id,t.group_jid)
     and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
       where c.id=t.connection_id and d.owner_id=actor and d.version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.state='approved'),
   'destination',case when t.group_jid is not null then t.connection_id::text||':'||t.group_jid end,
   'destinations',(select coalesce(jsonb_agg(t.connection_id::text||':'||g.group_jid order by g.display_name,g.group_jid),'[]'::jsonb)
     from neo_private.connect_wa_selected_groups g where g.connection_id=t.connection_id),
   'album_ready',neo_private.campaign_wa_official_ready(actor,t.connection_id,t.group_jid) and coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false) and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices dev on dev.id=c.device_id where c.id=t.connection_id and dev.owner_id=actor and dev.state='approved' and dev.last_seen>now()-interval '90 seconds' and neo_private.campaign_album_device_ok_v1(dev.version)),
   'max_blocks',6,'max_image_bytes',1048576,'originals_enabled',
   coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)
   and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
    where c.id=t.connection_id and d.owner_id=actor and d.version in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.state='approved'));
 end if;
 if p_action='status' then
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc,s.sequence) from (
   select m.id,m.batch_id,m.sequence,m.kind,m.connection_id,m.group_jid,
     (select g.display_name from neo_private.connect_wa_selected_groups g
       where g.connection_id=m.connection_id and g.group_jid=m.group_jid limit 1) as group_name,
     (m.state='waiting' and exists(select 1 from neo_private.campaign_wa_rich_messages prior
       where prior.batch_id=m.batch_id and prior.connection_id=m.connection_id and prior.group_jid=m.group_jid
         and prior.sequence<m.sequence and (prior.state in ('refused','uncertain','cancelled')
          or (prior.state='accepted' and prior.send_error_at is not null and prior.delivery_ack_at is null)))) as blocked_by_previous,
     case when m.state='accepted' and m.send_error_at is not null and m.delivery_ack_at is null then 'failed' else m.state end as dispatch_state,
     m.state as transport_state,
     case when m.state='refused' and m.blocked_reason='previous_421' then 'paused_previous_421'
     when m.state='refused' and m.blocked_reason='video_conversion' then 'video_conversion_failed'
     when m.state='accepted' then
       case when m.delivery_ack_at is not null then 'delivered'
            when m.send_error_at is not null then 'rejected'
            when m.server_ack_at is not null then 'server_ack'
            else 'awaiting_confirmation' end
       else m.state end as delivery_state,
     m.attempts as dispatch_attempts,
     m.due_at as scheduled_at,m.sent_at,m.receipt_id is not null as has_receipt,
     m.receipt_id is not null as has_local_receipt,
     m.server_ack_at,m.delivery_ack_at,m.send_error_at,m.send_error_code,m.blocked_reason,
     case when m.kind='album' then jsonb_array_length(m.album_items) end as album_image_count,
     m.album_delivery_evidence,
     m.created_at,b.created_at as batch_created_at
   from neo_private.campaign_wa_rich_messages m join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
   where b.owner_id=actor and (p_data->>'editor_id' is null or b.editor_id=(p_data->>'editor_id')::uuid)
   order by b.created_at desc,m.sequence limit 180
  ) s),'[]'::jsonb);
 end if;
 if p_action='cancel' then
  update neo_private.campaign_wa_rich_batches b set cancelled_at=now()
   where b.id=(p_data->>'batch_id')::uuid and b.owner_id=actor and b.cancelled_at is null;
  if not found then raise exception 'rich_batch_not_found' using errcode='42501'; end if;
  update neo_private.campaign_wa_rich_messages m set state='cancelled'
    where m.batch_id=(p_data->>'batch_id')::uuid and m.state='waiting';
  return jsonb_build_object('ok',true);
 end if;
 if p_action<>'publish' or p_data->>'confirmed' is distinct from 'true' then
   raise exception 'rich_publish_requires_confirmation' using errcode='42501';
 end if;
 if not (select enabled from neo_private.campaign_wa_rich_control where singleton)
   or not neo_private.campaign_wa_official_ready(actor,t.connection_id,t.group_jid)
   or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
      where c.id=t.connection_id and d.owner_id=actor and d.version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.state='approved') then
  raise exception 'rich_dispatch_not_ready' using errcode='42501';
 end if;
 req:=(p_data->>'request_id')::uuid;
 current_revision:=(p_data->>'revision')::int;
 if req is null or current_revision is null then raise exception 'rich_request_invalid' using errcode='22023';end if;
 select * into strict v from neo_private.campaign_editor_versions ev
 where ev.editor_id=(p_data->>'editor_id')::uuid and ev.revision=current_revision and ev.owner_id=actor and ev.channel='whatsapp'
   and not exists(select 1 from neo_private.campaign_editor_versions newer
       where newer.editor_id=ev.editor_id and newer.revision>ev.revision)
 for share;
 if jsonb_typeof(v.draft->'groups') is distinct from 'array'
 or jsonb_array_length(v.draft->'groups') not between 1 and 30
 or (select count(distinct item.value) from jsonb_array_elements_text(v.draft->'groups') item)<>jsonb_array_length(v.draft->'groups')
 or exists(select 1 from jsonb_array_elements_text(v.draft->'groups') item
    where not exists(select 1 from neo_private.connect_wa_selected_groups g
       where g.connection_id=t.connection_id and t.connection_id::text||':'||g.group_jid=item.value)
      or not neo_private.campaign_wa_official_allowed(actor,t.connection_id,split_part(item.value,':',2)))
 or jsonb_typeof(v.draft->'blocks')<>'array'
 or jsonb_array_length(v.draft->'blocks') not between 1 and 6
 then raise exception 'rich_blocks_or_destination_invalid' using errcode='42501';end if;
 local_time:=nullif(p_data->>'local_time','');
 due:=coalesce(neo_private.campaign_wall_time(local_time,'America/Sao_Paulo'),now());
 if due<now()-interval '1 minute' or due>now()+interval '90 days' then raise exception 'rich_schedule_invalid' using errcode='22023';end if;
 fingerprint:=md5(v.draft::text||coalesce(local_time,'')||current_revision::text);
 perform pg_advisory_xact_lock(hashtextextended('rich-batch:'||req::text,0));
 select * into batch from neo_private.campaign_wa_rich_batches where id=req;
 if found then
  if batch.owner_id<>actor or batch.editor_id<>v.editor_id or batch.revision<>current_revision or batch.fingerprint<>fingerprint then
   raise exception 'rich_idempotency_conflict' using errcode='23505';
  end if;
  return jsonb_build_object('batch_id',batch.id,'reused',true);
 end if;
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint)
 values(req,actor,v.editor_id,current_revision,due,fingerprint);
 for target_key in select value from jsonb_array_elements_text(v.draft->'groups') order by value loop
  target_jid:=split_part(target_key,':',2);seen_albums:='{}';
  for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) loop
   if bl ? 'album_id' then
    if bl->>'album_id'=any(seen_albums) then continue;end if;
    seen_albums:=array_append(seen_albums,bl->>'album_id');
    if not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices dev on dev.id=c.device_id
     where c.id=t.connection_id and dev.owner_id=actor and dev.state='approved' and dev.last_seen>now()-interval '90 seconds' and neo_private.campaign_album_device_ok_v1(dev.version)) then
     raise exception 'rich_album_unavailable' using errcode='42501';end if;
    select jsonb_agg(jsonb_build_object('id',x->>'id','media_path',x->>'media_path','text',coalesce(x->>'text','')) order by ord) into album
     from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id';
    if not neo_private.campaign_album_items_valid_v1(actor,album) then raise exception 'rich_album_invalid' using errcode='22023';end if;
    n:=n+1;
    insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,album_items)
     values(req,actor,n,t.connection_id,target_jid,due,'album','',album);
    continue;
   end if;
  n:=n+1;kind:=bl->>'type';body:=coalesce(bl->>'text','');image_bucket:=null;image_path:=null;original_mime:=null;original_name:=null;
  if kind='text' then
    if length(trim(body)) not between 1 and 2000 then raise exception 'rich_text_invalid' using errcode='22023';end if;
  elsif kind='link' then
    if length(coalesce(bl->>'url','')) not between 9 and 1800
       or bl->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
       or bl->>'url' ~* '/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
       or length(body)>160 then raise exception 'rich_public_link_invalid' using errcode='22023';end if;
    body:=concat_ws(E'\n',nullif(body,''),bl->>'url');
  elsif kind='image' then
    if length(body)>1000 or coalesce(bl->>'media_path','') !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
       or split_part(bl->>'media_path','/',1)<>actor::text
       then raise exception 'rich_image_invalid' using errcode='22023';end if;
    image_bucket:='neo-campaign-images';image_path:=bl->>'media_path';
  elsif kind='file' then
    if not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)
      or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
        where c.id=t.connection_id and d.owner_id=actor and d.version in ('0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.state='approved')
      or length(body)>1000 or not neo_private.campaign_original_valid(actor,bl)
      or (exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=bl->>'media_path'
          and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then (o.metadata->>'size')::bigint>(case when bl->>'media_path' like '%.pdf' then 5242880 else 26214400 end) else true end)
        and not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
          where c.id=t.connection_id and d.owner_id=actor and d.state='approved' and d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and d.last_seen>now()-interval '90 seconds'))
      or (exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-originals' and o.name=bl->>'media_path'
           and case when coalesce(o.metadata->>'size','')~'^[0-9]{1,9}$' then ((o.metadata->>'size')::int>5242880 or bl->>'media_path' like '%.mov') else true end)
       and not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id
         where c.id=t.connection_id and d.owner_id=actor and d.state='approved' and d.version in ('0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33') and (bl->>'media_path' not like '%.mov' or d.version in ('0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33')) and d.last_seen>now()-interval '90 seconds'))

    then raise exception 'rich_original_unavailable' using errcode='22023';end if;
    image_bucket:='neo-campaign-originals';image_path:=bl->>'media_path';original_name:=bl->>'name';
    original_mime:=case when image_path like '%.pdf' then 'application/pdf' when image_path like '%.mov' then 'video/quicktime' else 'video/mp4' end;
  elsif kind='product' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' then raise exception 'rich_product_invalid' using errcode='22023';end if;
    select p.name,p.price_cents,p.photo_path into product_row
      from neo_private.shop_products p left join neo_private.shop_product_visibility vis on vis.product_id=p.id
     where p.id=(bl->>'ref')::uuid and p.active and p.deleted_at is null and p.stock>0
       and coalesce(vis.mode,'public')='public';
    if not found then raise exception 'rich_product_unavailable' using errcode='42501';end if;
    if length(btrim(body))>1000 then raise exception 'rich_product_caption_too_long' using errcode='22023';end if;
    -- Nome, preco e URL sempre sao derivados da Loja; texto adicional e editavel.
    -- O preco permanece em negrito no WhatsApp.
    body:=left(product_row.name,150)||E'\n*R$ '||
      (product_row.price_cents/100)::text||','||lpad((product_row.price_cents%100)::text,2,'0')||'*'||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://app.neopep.com.br/?produto='||(bl->>'ref')||'#loja';
    if product_row.photo_path is not null and exists(select 1 from storage.objects o
      where o.bucket_id='neo-shop-products' and o.name=product_row.photo_path
      and coalesce((o.metadata->>'size')::bigint,0) between 4 and 1048576
      and o.metadata->>'mimetype'='image/jpeg') then
      image_bucket:='neo-shop-products';image_path:=product_row.photo_path;
    end if;
  elsif kind='document' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' or length(btrim(body))>1000
       then raise exception 'rich_library_reference_invalid' using errcode='22023';end if;
    select m.title into source_title from neo_private.community_materials m
      where m.id=(bl->>'ref')::uuid;
    if not found then raise exception 'rich_library_material_unavailable' using errcode='42501';end if;
    -- Link interno: o material continua sujeito ao login e permissões da Biblioteca.
    body:=left(source_title,150)||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://app.neopep.com.br/?material='||(bl->>'ref')||'#comunidade';
  elsif kind='community' then
    if coalesce(bl->>'ref','') !~ '^[0-9a-f-]{36}$' or length(btrim(body))>1000
       then raise exception 'rich_community_reference_invalid' using errcode='22023';end if;
    perform 1 from neo_private.community_posts cp
      where cp.id=(bl->>'ref')::uuid and cp.status='published';
    if not found then raise exception 'rich_community_post_unavailable' using errcode='42501';end if;
    -- O aplicativo nao oferece rota direta para uma publicacao: envia referencia
    -- a Comunidade, sem URL inventada para o post nem exposicao de midia privada.
    body:='Publicação da Comunidade'||
      case when length(btrim(body))>0 then E'\n\n'||btrim(body) else '' end||
      E'\n\nhttps://app.neopep.com.br/#comunidade';
  else
    raise exception 'rich_block_unsupported' using errcode='22023';
  end if;
  if image_path is not null and kind<>'file' then
   select (o.metadata->>'size')::bigint into media_size from storage.objects o
     where o.bucket_id=image_bucket and o.name=image_path and o.metadata->>'mimetype'='image/jpeg';
   if media_size is null or media_size not between 4 and 1048576 then
     raise exception 'rich_media_unavailable' using errcode='22023';
   end if;
  end if;

  -- The document branch above still resolves authorization and the canonical
  -- material URL. Deliver only the owner's JPEG through the image protocol.
  if kind='document' and bl->>'media_path' is not null then
   if not exists(select 1 from jsonb_array_elements(coalesce(
      public.neo_library('get',jsonb_build_object('id',bl->>'ref'))->'material'->'attachments','[]'::jsonb)) a
      where a->>'mime'='application/pdf' or a->>'mime' like 'video/%')
   then raise exception 'rich_reference_source_forbidden' using errcode='42501'; end if;
   image_path:=bl->>'media_path';
   if image_path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
      or split_part(image_path,'/',1)<>actor::text
      or not exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-images'
       and o.name=image_path and o.metadata->>'mimetype'='image/jpeg'
       and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,9}$'
        then (o.metadata->>'size')::integer between 1 and 1048576 else false end)
   then raise exception 'rich_reference_jpeg_invalid' using errcode='22023'; end if;
   image_bucket:='neo-campaign-images';
   kind:='image';
  end if;
  if length(body)>2000 then raise exception 'rich_caption_exceeds_limit' using errcode='22023';end if;
  insert into neo_private.campaign_wa_rich_messages(batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,media_bucket,media_path,original_mime,original_name)
  values(req,actor,n,t.connection_id,target_jid,due,kind,body,image_bucket,image_path,original_mime,original_name);
  end loop;
 end loop;
 return jsonb_build_object('batch_id',req,'message_count',n,'scheduled_for',due);
end $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure) is distinct from 'b750a4080e99d226416f428d460d574e' then raise exception 'baseline changed: campaign_product_wa_plan_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_product_wa_plan_v1(p_editor uuid, p_revision integer, p_scheduled boolean, p_recheck boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions%rowtype;
 cfg neo_private.campaign_wa_official_config%rowtype;
 bl jsonb; photo jsonb; product jsonb; offer jsonb; target text;
 local_time text; due timestamptz;
 price integer; original integer; expiry timestamptz; caption text; media_identity jsonb; source_identity jsonb; media_bucket text; media_path text; media_mime text;
 plan jsonb:='[]'::jsonb; snapshot jsonb; group_count integer; first_photo boolean;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'wa_gallery_admin_required' using errcode='42501';end if;
 if p_editor is null or p_revision is null or p_scheduled is null then raise exception 'wa_gallery_invalid_request' using errcode='22023';end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor and channel='whatsapp' and (not p_recheck or revision=p_revision) order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then raise exception 'wa_gallery_revision_changed' using errcode='40001';end if;
 select * into strict cfg from neo_private.campaign_wa_official_config where singleton;
 group_count:=jsonb_array_length(saved.draft->'groups');
 if group_count not between 1 and 30
 or (select count(distinct value) from jsonb_array_elements_text(saved.draft->'groups'))<>group_count
 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_destinations');end if;
 for target in select value from jsonb_array_elements_text(saved.draft->'groups') loop
  if split_part(target,':',1) is distinct from cfg.connection_id::text
  or not exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=cfg.connection_id and cfg.connection_id::text||':'||g.group_jid=target)
  or neo_private.campaign_wa_official_allowed(actor,cfg.connection_id,split_part(target,':',2)) is distinct from true
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','destination_not_authorized');end if;
 end loop;
 if p_scheduled then
  local_time:=nullif(saved.draft->>'planned_local','');
  due:=neo_private.campaign_wall_time(local_time,'America/Sao_Paulo');
  if due is null or (not p_recheck and due<=statement_timestamp()) or due>statement_timestamp()+interval '90 days'
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','invalid_schedule');end if;
 end if;
 if not exists(select 1 from jsonb_array_elements(saved.draft->'blocks') b where b->>'type'='product_draft') then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','empty_gallery');end if;
 for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(saved.draft->'blocks')) loop
  if bl ? 'album_id' then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','native_album_unavailable');end if;
  if bl->>'type' in ('text','link','image','file') then
   caption:=coalesce(bl->>'text','');media_identity:=null;media_bucket:=null;media_path:=null;media_mime:=null;
   if bl->>'type'='text' then
    if length(btrim(caption)) not between 1 and 2000 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','text_invalid');end if;
   elsif bl->>'type'='link' then
    if length(coalesce(bl->>'url','')) not between 9 and 1800
       or bl->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
       or bl->>'url' ~* '/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)='
       or length(caption)>160 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','link_invalid');end if;
    caption:=concat_ws(E'\n',nullif(caption,''),bl->>'url');
   elsif bl->>'type'='image' then
    media_bucket:='neo-campaign-images';media_path:=bl->>'media_path';
    if length(caption)>1000 or coalesce(media_path,'') !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$' or split_part(media_path,'/',1)<>actor::text
     then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,'image/jpeg',1048576);
   else
    if length(caption)>1000 or not coalesce((select originals_enabled from neo_private.campaign_wa_rich_control where singleton),false)
     or not neo_private.campaign_original_valid(actor,bl)
     or not exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices d on d.id=c.device_id where c.id=cfg.connection_id and c.owner_id=actor and d.owner_id=actor and d.state='approved' and d.version in ('0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33'))
     then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','original_unavailable');end if;
    media_bucket:='neo-campaign-originals';media_path:=bl->>'media_path';
    media_mime:=case when media_path like '%.pdf' then 'application/pdf' when media_path like '%.mov' then 'video/quicktime' else 'video/mp4' end;
    media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,media_mime,52428800);
   end if;
   if media_bucket is not null and media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind',bl->>'type','body',caption,'media_bucket',media_bucket,'media_path',media_path,'media_identity',media_identity,'original_mime',media_mime,'original_name',case when bl->>'type'='file' then bl->>'name' end));
   continue;
  end if;
  if bl->>'type' is distinct from 'product_draft' or bl->'product_version' is distinct from '1'::jsonb
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','mixed_blocks_not_supported_yet');end if;
  product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',bl->>'ref'));
  if product is null or product->>'visibility' is distinct from 'public' or product->'hidden' is distinct from 'false'::jsonb
  or product->'active' is distinct from 'true'::jsonb or coalesce((product->>'stock')::int,0)<=0
  or coalesce((product->>'price_cents')::int,0)<=0
  then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','product_unavailable');end if;
  price:=(product->>'price_cents')::int; original:=null; expiry:=null; offer:=product->'offer';
  if jsonb_typeof(offer)='object' then
   price:=(offer->>'price_cents')::int; original:=(offer->>'original_price_cents')::int;
   expiry:=(offer->>'valid_until')::timestamptz;
   if price is null or price<=0 or original is null or original<=price or (expiry is not null and expiry<=greatest(coalesce(due,statement_timestamp()),statement_timestamp()))
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_revalidation_required');end if;
  end if;
  caption:=left(product->>'label',150)||E'\n*R$ '||(price/100)::text||','||lpad((price%100)::text,2,'0')||'*';
  if original is not null then caption:=caption||E'\nDe R$ '||(original/100)::text||','||lpad((original%100)::text,2,'0');end if;
  if length(btrim(coalesce(bl->>'text','')))>0 then caption:=caption||E'\n\n'||btrim(bl->>'text');end if;
  caption:=caption||E'\n\nhttps://app.neopep.com.br/?produto='||(product->>'id')||'#loja';
  if length(caption)>1000 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','caption_too_long');end if;
  first_photo:=true;
  for photo in select value from jsonb_array_elements(bl->'product_media') loop
   media_path:=photo->>'path';source_identity:=null;
   if photo->>'source'='gallery' then
    if not coalesce((product->'gallery') ? media_path,false) then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    media_bucket:='neo-shop-products';
   elsif photo->>'source'='custom' then
    if coalesce(photo->>'id','') !~ '^[a-f0-9-]{36}$' or media_path is distinct from actor::text||'/'||(photo->>'id')||'.jpg'
    then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
    source_identity:=neo_private.campaign_product_wa_media_identity_v1('neo-campaign-draft-art',media_path,'image/jpeg',1048576);
    if source_identity is null or nullif(source_identity->>'etag','') is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','custom_art_copy_required');end if;
    media_bucket:='neo-campaign-images';
   else return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   media_identity:=neo_private.campaign_product_wa_media_identity_v1(media_bucket,media_path,'image/jpeg',1048576);
   if media_identity is null then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','media_revalidation_required');end if;
   if source_identity is not null and (source_identity->>'etag' is distinct from media_identity->>'etag' or source_identity->>'size' is distinct from media_identity->>'size') then
    return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','custom_art_copy_required');end if;
   if photo ? 'offer_snapshot' and (photo->'offer_snapshot'->'price_cents' is distinct from to_jsonb(price)
    or photo->'offer_snapshot'->'original_price_cents' is distinct from to_jsonb(original)
    or not (photo->'offer_snapshot' ? 'valid_until')
    or (photo->'offer_snapshot'->>'valid_until')::timestamptz is distinct from expiry)
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','offer_art_changed');end if;
   if first_photo and neo_private.campaign_product_photo_caption_014(photo)<>'' and length(caption)+2+length(neo_private.campaign_product_photo_caption_014(photo))>1000
   then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','caption_too_long');end if;
   plan:=plan||jsonb_build_array(jsonb_build_object('kind','image','product_id',product->>'id','price_cents',price,'original_price_cents',original,
    'offer_valid_until',expiry,'media_bucket',media_bucket,'media_path',media_path,'media_identity',media_identity,'source_identity',source_identity,'body',case when first_photo then caption||case when neo_private.campaign_product_photo_caption_014(photo)<>'' then E'\n\n'||neo_private.campaign_product_photo_caption_014(photo) else '' end else neo_private.campaign_product_photo_caption_014(photo) end));
   first_photo:=false;
  end loop;
  if first_photo then plan:=plan||jsonb_build_array(jsonb_build_object('kind','text','product_id',product->>'id','price_cents',price,
    'original_price_cents',original,'offer_valid_until',expiry,'body',caption));end if;
 end loop;
 if jsonb_array_length(plan)>12 or jsonb_array_length(plan)*group_count>180 then return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','transport_limit','message_count_per_group',jsonb_array_length(plan));end if;
 snapshot:=jsonb_build_object('owner',actor,'editor_id',p_editor,'revision',p_revision,'groups',saved.draft->'groups',
  'local_time',local_time,'messages',plan);
 return jsonb_build_object('ready',false,'dispatch_allowed',false,'reason','explicit_publication_authorization_pending',
  'preview_valid',true,'destination_count',group_count,'message_count_per_group',jsonb_array_length(plan),
  'preview',snapshot-'owner','confirmation_fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'));
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)'::regprocedure) is distinct from 'd0ee37e22fce83936bbae06a511e4a2b' then raise exception 'baseline changed: neo_campaign_dispatch_device_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_dispatch_device_v1(p_action text, p_device uuid, p_secret text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 actor uuid:=auth.uid();
 c neo_private.connect_wa_connections;
 p neo_private.campaign_wa_publications;
 presence neo_private.campaign_dispatch_presence;
 selected uuid;
 connection uuid;
 payload text;
 outcome text;
 receipt text;
 ready boolean;
 fence uuid;
begin
 if actor is null or not coalesce(neo_private.campaign_admin_allowed(),false)
    or p_secret is null or p_secret !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_data) is distinct from 'object' then
  raise exception 'campaign_device_unauthorized' using errcode='42501';
 end if;
 -- Serialize start/rhythm per device, including concurrent pollers.
 perform 1 from neo_private.connect_devices d where d.id=p_device and d.owner_id=actor
  and d.state='approved' and d.secret_hash=sha256(convert_to(p_secret,'UTF8')) for update;
 if not found then raise exception 'campaign_device_unauthorized' using errcode='42501'; end if;
 if p_action='heartbeat' then
  connection:=(p_data->>'connection_id')::uuid;
  select * into c from neo_private.connect_wa_connections where id=connection and device_id=p_device and owner_id=actor;
  if not found then raise exception 'campaign_connection_unauthorized' using errcode='42501'; end if;
  if coalesce(p_data->>'bridge_version','')<>'wa-text-v1' then
   raise exception 'campaign_bridge_unsupported' using errcode='22023';
  end if;
  insert into neo_private.campaign_dispatch_presence(device_id,connection_id,bridge_version,session_ready)
    values(p_device,connection,'wa-text-v1',coalesce((p_data->>'session_ready')::boolean,false))
  on conflict(device_id) do update set connection_id=excluded.connection_id,bridge_version=excluded.bridge_version,
    session_ready=excluded.session_ready,seen_at=now();
  perform neo_private.campaign_wa_auto_rebind(actor,p_device,connection);
  -- A fila legado permanece permanentemente desativada.
  -- Desbloqueia apenas a sondagem da fila rica, sob opt-in no Windows, JWT,
  -- versao oficial, presenca e allowlist validados no servidor.
  return jsonb_build_object('capabilities',jsonb_build_array('text','rich'),
    'enabled',not coalesce((select paused from neo_private.connect_config),true)
      and (coalesce((select whatsapp_enabled from neo_private.campaign_dispatch_config),false)
        or (coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
          and neo_private.campaign_wa_official_ready(actor,connection,null)
          and exists(select 1 from neo_private.connect_devices d
            where d.id=p_device and d.version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33')))));
 end if;
 if p_action is null or p_action not in ('claim','start','finish') then
  raise exception 'campaign_device_action_unavailable' using errcode='22023';
 end if;

 -- A lost lease before start is retryable. Once started, expiry is uncertain.
 -- Limit reaping per poll and skip locked rows to avoid blocking active workers.
 if p_action='claim' then
  with stale as (
   select j.id from neo_private.campaign_wa_publications j
   where dispatch_batch is not null and dispatch_state in ('leased','started') and dispatch_lease<=now()
   order by dispatch_lease limit 50 for update skip locked
  ), updated as (
   update neo_private.campaign_wa_publications j set dispatch_state=case when j.dispatch_state='started' then 'uncertain'
      when j.dispatch_cancel_requested then 'cancelled' else 'waiting' end
   from stale where j.id=stale.id returning j.id,j.dispatch_fence,j.dispatch_device,j.dispatch_state
  )
  insert into neo_private.campaign_dispatch_audit(publication_id,device_id,fence,event)
  select id,dispatch_device,dispatch_fence,case dispatch_state when 'waiting' then 'lease_expired' else dispatch_state end from updated;
 end if;

 select * into presence from neo_private.campaign_dispatch_presence where device_id=p_device;
 select * into c from neo_private.connect_wa_connections where id=presence.connection_id and device_id=p_device and owner_id=actor;
 ready:=(presence.seen_at>now()-interval '90 seconds' and presence.bridge_version='wa-text-v1'
  and presence.session_ready and c.status='connected' and c.last_seen_at>now()-interval '90 seconds'
  and c.last_synced_at>now()-interval '24 hours'
  and exists(select 1 from neo_private.connect_devices d where d.id=p_device and d.last_seen>now()-interval '90 seconds')
  and (select whatsapp_enabled from neo_private.campaign_dispatch_config)
  and not (select paused from neo_private.connect_config)) is true;

 if p_action='claim' then
  if not ready or exists(select 1 from neo_private.campaign_dispatch_audit a where a.device_id=p_device
       and a.event='started' and a.recorded_at>now()-interval '10 seconds')
      or exists(select 1 from neo_private.campaign_wa_publications j
    where j.dispatch_device=p_device and j.dispatch_state in ('leased','started') and j.dispatch_lease>now()) then return null; end if;
  select j.id into selected from neo_private.campaign_wa_publications j
    join neo_private.campaign_dispatch_batch b on b.id=j.dispatch_batch and b.owner_id=actor
    where j.dispatch_connection=presence.connection_id and j.dispatch_state='waiting'
      and not j.dispatch_cancel_requested and j.dispatch_due<=now()
    order by j.dispatch_due,j.id limit 1 for update of j skip locked;
  if not found then return null; end if;
  update neo_private.campaign_wa_publications set dispatch_state='leased',dispatch_device=p_device,
    dispatch_fence=gen_random_uuid(),dispatch_lease=now()+interval '30 seconds'
    where id=selected returning * into p;
  insert into neo_private.campaign_dispatch_audit(publication_id,device_id,fence,event,actor_id)
    values(p.id,p_device,p.dispatch_fence,'leased',actor);
  return jsonb_build_object('id',p.id,'fence',p.dispatch_fence);
 end if;

 selected:=(p_data->>'id')::uuid;
 fence:=(p_data->>'fence')::uuid;
 select * into p from neo_private.campaign_wa_publications j
 where j.id=selected and j.dispatch_device=p_device and j.dispatch_fence=fence and j.dispatch_batch is not null
 for update;
 if not found then raise exception 'campaign_lease_unauthorized' using errcode='42501'; end if;

 if p_action='start' then
  if p.dispatch_state<>'leased' or p.dispatch_lease<=now() or p.dispatch_cancel_requested then return null; end if;
  if not ready or p.dispatch_connection<>presence.connection_id
     or exists(select 1 from neo_private.campaign_dispatch_audit a where a.device_id=p_device
       and a.event='started' and a.recorded_at>now()-interval '10 seconds') then return null; end if;
  if not exists(select 1 from neo_private.connect_wa_selected_groups g
   where g.connection_id=p.dispatch_connection and g.group_jid=p.dispatch_jid) then
   update neo_private.campaign_wa_publications set dispatch_state='failed' where id=p.id;
   insert into neo_private.campaign_dispatch_audit(publication_id,device_id,fence,event,actor_id)
    values(p.id,p_device,p.dispatch_fence,'destination_revoked',actor);
   return null;
  end if;
  -- A synchronized group may appear on more than one authorized device.
  perform pg_advisory_xact_lock(hashtextextended('campaign-group:'||p.dispatch_jid,0));
  if exists(select 1 from neo_private.campaign_dispatch_audit a
    join neo_private.campaign_wa_publications prior on prior.id=a.publication_id
    where prior.dispatch_jid=p.dispatch_jid and a.event='started' and a.recorded_at>now()-interval '30 seconds') then
   return null;
  end if;
  select btrim(string_agg(x.block->>'text',E'\n\n' order by x.pos)) into payload
   from neo_private.campaign_dispatch_batch b join neo_private.campaign_editor_versions v
    on v.editor_id=b.editor_id and v.revision=b.revision
   cross join lateral jsonb_array_elements(v.draft->'blocks') with ordinality x(block,pos)
   where b.id=p.dispatch_batch;
  update neo_private.campaign_wa_publications set dispatch_state='started',dispatch_attempts=dispatch_attempts+1,
    dispatch_lease=now()+interval '60 seconds' where id=p.id;
  insert into neo_private.campaign_dispatch_audit(publication_id,device_id,fence,event,actor_id)
   values(p.id,p_device,p.dispatch_fence,'started',actor);
  return jsonb_build_object('id',p.id,'fence',p.dispatch_fence,'group_jid',p.dispatch_jid,'text',payload);
 end if;

 outcome:=p_data->>'outcome';
 if outcome is null or outcome not in ('accepted','uncertain','refused') then
  raise exception 'campaign_invalid_outcome' using errcode='22023';
 end if;
 if p.dispatch_state<>'started' or p.dispatch_lease<=now() then return null; end if;
 receipt:=nullif(btrim(p_data->>'receipt_id'),'');
 if outcome='accepted' and (receipt is null or length(receipt)>160) then outcome:='uncertain'; end if;
 update neo_private.campaign_wa_publications set dispatch_state=case
   when outcome='refused' and p.dispatch_cancel_requested then 'cancelled'
   when outcome='refused' and p.dispatch_attempts<3 then 'waiting'
   when outcome='refused' then 'failed' else outcome end,
   dispatch_due=case when outcome='refused' then now()+p.dispatch_attempts*interval '2 minutes' else dispatch_due end
 where id=p.id returning * into p;
 insert into neo_private.campaign_dispatch_audit(publication_id,device_id,fence,event,actor_id,receipt_id)
   values(p.id,p_device,p.dispatch_fence,outcome,actor,case when outcome='accepted' then receipt end);
 return jsonb_build_object('state',p.dispatch_state);
end
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'::regprocedure) is distinct from '8983a36b76d2f8fd7c01cd3c09cc4be6' then raise exception 'baseline changed: campaign_wa_auto_rebind';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_wa_auto_rebind(p_actor uuid, p_device uuid, p_connection uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare cfg neo_private.campaign_wa_official_config%rowtype;
begin
 if p_actor is null or auth.uid() is distinct from p_actor
 or not coalesce(neo_private.campaign_admin_allowed(),false)
 or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'iss','') <> 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then return false;end if;
 -- Fast path for ordinary heartbeat: no write or lock when the binding has not changed.
 if not exists(select 1 from neo_private.campaign_wa_official_config f where singleton and enabled and owner_id=p_actor and connection_id<>p_connection) then return false;end if;
 select * into cfg from neo_private.campaign_wa_official_config where singleton and enabled and owner_id=p_actor and connection_id<>p_connection for update skip locked;
 if not found or coalesce((select paused from neo_private.connect_config where singleton),true) then return false;end if;
 -- Explicit revocation only. A transient outage is not authority to change the sender.
 if not exists(select 1 from neo_private.connect_wa_connections old
  join neo_private.connect_wa_connections fresh on fresh.id=p_connection and fresh.created_at>old.created_at
  where old.id=cfg.connection_id and old.owner_id=p_actor and old.device_id=p_device and old.status='revoked'
   and fresh.owner_id=p_actor and fresh.device_id=p_device and fresh.status='connected') then return false;end if;
 if (select count(*) from neo_private.connect_wa_connections where owner_id=p_actor and status='connected')<>1 then return false;end if;
 if not exists(select 1 from neo_private.connect_wa_connections c
  join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
  join neo_private.campaign_dispatch_presence h on h.device_id=d.id and h.connection_id=c.id
  where c.id=p_connection and c.owner_id=p_actor and c.device_id=p_device and c.status='connected'
   and c.last_seen_at>now()-interval '90 seconds' and c.last_synced_at>now()-interval '24 hours'
   and c.revision>0 and d.state='approved' and d.version in ('0.2.13','0.2.14','0.2.15','0.2.16','0.2.17','0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32','0.2.33')
   and d.last_seen>now()-interval '90 seconds' and h.session_ready and h.bridge_version='wa-text-v1'
   and h.seen_at>now()-interval '90 seconds'
   and exists(select 1 from neo_private.connect_wa_selected_groups g where g.connection_id=c.id
    and (cfg.group_jid is null or g.group_jid=cfg.group_jid))) then return false;end if;
 -- No reassignment of destinations, reservations or batches. Fail closed while work is unresolved.
 if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started','uncertain'))
 or exists(select 1 from neo_private.campaign_wa_publications where dispatch_state in ('waiting','leased','started','uncertain'))
 or exists(select 1 from neo_private.campaign_manual_claims where state='reserved') then return false;end if;
 update neo_private.campaign_wa_official_config set connection_id=p_connection
 where singleton and enabled and owner_id=p_actor and connection_id=cfg.connection_id;
 if found then raise log 'NeoPep WhatsApp binding automatically updated (official)';return true;end if;
 return false;
end;$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='neo_private.campaign_wa_prepare_01429()'::regprocedure) is distinct from '3f65e575c7cb55e02327328be6716c05' then raise exception 'baseline changed: campaign_wa_prepare_01429';end if;end $guard$;
CREATE OR REPLACE FUNCTION neo_private.campaign_wa_prepare_01429()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
 target record;
 ts timestamptz:=statement_timestamp();
 inserted integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('campaign-wa-prepare-01429',0)) then return 0; end if;
 for target in
  select distinct c.owner_id,c.device_id,c.id as connection_id
  from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id and b.owner_id=m.owner_id
  join neo_private.campaign_wa_official_config cfg on cfg.singleton and cfg.enabled
    and cfg.owner_id=m.owner_id and cfg.connection_id=m.connection_id and (cfg.group_jid is null or cfg.group_jid=m.group_jid)
  join neo_private.connect_wa_selected_groups g on g.connection_id=m.connection_id and g.group_jid=m.group_jid
  join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=m.owner_id
  join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=c.owner_id
  where b.cancelled_at is null and m.state='waiting' and m.attempts=0
    and m.due_at<=ts+interval '5 minutes'
    and (b.wait_minutes is not null or m.due_at>=ts-interval '15 minutes')
    and not neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at)
    and (cfg.schedule_enabled or b.due_at<=b.created_at)
    and c.status in ('connected','disconnected') and d.state='approved' and d.version in ('0.2.30','0.2.31','0.2.32','0.2.33')
    and d.last_seen between ts-interval '60 seconds' and ts
    and (select enabled from neo_private.campaign_wa_rich_control where singleton)
    and not coalesce((select paused from neo_private.connect_config),true)
    and neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') and neo_private.campaign_wa_review_allows(b.id)
    and (m.kind<>'album' or neo_private.campaign_album_device_ok_v1(d.version))
    and not exists(select 1 from neo_private.campaign_wa_rich_messages x
      where x.connection_id=c.id and x.state in ('leased','started'))
  order by c.device_id
 loop
  perform pg_advisory_xact_lock(hashtextextended('wa-reconnect:'||target.device_id,0));
  if (select count(*) from neo_private.connect_wa_connections c where c.device_id=target.device_id
      and c.owner_id=target.owner_id and c.status<>'revoked')<>1 then continue; end if;
  if exists(select 1 from neo_private.campaign_dispatch_presence p where p.device_id=target.device_id
    and p.connection_id=target.connection_id and p.session_ready and p.bridge_version='wa-text-v1' and p.seen_at between ts-interval '90 seconds' and ts)
   or exists(select 1 from neo_private.connect_wa_reconnect_requests r where r.device_id=target.device_id
    and (
     (r.state in ('queued','claimed') and r.expires_at>ts)
     or r.created_at>ts-interval '5 minutes'
     or (r.connection_id=target.connection_id and r.result='no_saved_session'
      and r.finished_at>ts-interval '15 minutes'
      and not exists(select 1 from neo_private.campaign_dispatch_presence p
       where p.connection_id=target.connection_id and p.device_id=target.device_id
        and p.session_ready and p.seen_at>=r.finished_at and p.seen_at<=ts))
    ))
   then continue; end if;
  insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,command)
   values(gen_random_uuid(),target.owner_id,target.device_id,target.connection_id,'reconnect');
  inserted:=inserted+1;
 end loop;
 return inserted;
end;
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where oid='public.neo_campaign_editor_v1(text,jsonb)'::regprocedure) is distinct from '8d09f734527d65edfc9e9a5c709a67ee' then raise exception 'baseline changed: neo_campaign_editor_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.neo_campaign_editor_v1(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  actor uuid:=auth.uid();
  target uuid;
  source_campaign uuid;
  request_key uuid;
  channel_name text;
  payload jsonb;
  previous neo_private.campaign_editor_versions;
  saved neo_private.campaign_editor_versions;
  new_campaign jsonb;
  result jsonb;
  title text;
begin
  if not coalesce(neo_private.campaign_admin_allowed(),false) or actor is null then
    raise exception 'campaign_editor_admin_required' using errcode='42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'campaign_editor_invalid_payload' using errcode='22023';
  end if;

  if p_action='public_offer' then
    if coalesce(p_data->>'id','')!~'^[0-9a-f-]{36}$' then raise exception 'invalid_product' using errcode='22023';end if;
    select neo_private.campaign_public_offer_v1(actor,jsonb_build_object('id',p.id,'label',p.name,'price_cents',p.price_cents,'photo_path',p.photo_path))
    into result from neo_private.shop_products p left join neo_private.shop_product_visibility v on v.product_id=p.id
    where p.id=(p_data->>'id')::uuid and p.active and p.deleted_at is null and p.stock>0 and coalesce(v.mode,'public')='public';
    return result;
  end if;

  if p_action='album_draft_capabilities' then return jsonb_build_object('album_drafts',true,'max_image_bytes',1048576);end if;
  if p_action='catalog' then
    select coalesce(jsonb_agg(to_jsonb(chosen) order by label,id),'[]') into result from (
      select p.id,p.name as label,p.price_cents
      from neo_private.shop_products p left join neo_private.shop_product_visibility v on v.product_id=p.id
      where p_data->>'kind'='product' and p.active and p.deleted_at is null and p.stock>0
        and coalesce(v.mode,'public')='public'
        and strpos(lower(p.name),lower(left(coalesce(p_data->>'search',''),100)))>0
      union all
      select m.id,m.title,null::int from neo_private.community_materials m
      where p_data->>'kind'='document' and strpos(lower(m.title),lower(left(coalesce(p_data->>'search',''),100)))>0
      union all
      select p.id,'Publicação · '||to_char(p.created_at at time zone 'America/Sao_Paulo','DD/MM/YYYY')||' · '||left(p.id::text,8),null::int
      from neo_private.community_posts p
      where p_data->>'kind'='community' and p.status='published'
        and strpos(p.id::text,lower(left(coalesce(p_data->>'search',''),36)))>0
      order by 2,1 limit 30
    ) chosen;
    return result;
  end if;

  if p_action='review' then
    select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc),'[]') into result from (
      select e.campaign_id,e.source_id,e.channel,e.revision,e.created_at,c.title,
        jsonb_array_length(e.draft->'groups') as destinations,'blocked'::text as state,
        e.draft->>'planned_local' as planned_local, e.draft->>'timezone' as timezone
      from neo_private.campaign_editor_versions e join neo_private.campaigns c on c.id=e.campaign_id
      where e.owner_id=actor and c.status='draft'
        and not exists(select 1 from neo_private.campaign_editor_versions newer
          where newer.editor_id=e.editor_id and newer.revision>e.revision)
      order by e.created_at desc limit 30
    ) v;
    return result;
  end if;

  if p_action='load' then
    select * into saved from neo_private.campaign_editor_versions
      where campaign_id=(p_data->>'campaign_id')::uuid and owner_id=actor
      order by revision desc limit 1;
    return case when found then to_jsonb(saved)-'owner_id'-'request_id' end;
  end if;
  if p_action is distinct from 'save' then
    raise exception 'campaign_editor_action_unavailable' using errcode='22023';
  end if;

  target:=(p_data->>'editor_id')::uuid;
  request_key:=(p_data->>'request_id')::uuid;
  source_campaign:=nullif(p_data->>'source_id','')::uuid;
  channel_name:=p_data->>'channel';
  payload:=p_data->'draft';
  title:=btrim(payload->>'title');
  if target is null or request_key is null or channel_name is null or channel_name not in ('app','whatsapp')
      or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>60000
      or coalesce(length(title),0) not between 1 and 120
      or jsonb_typeof(payload->'blocks') is distinct from 'array'
      or jsonb_typeof(payload->'groups') is distinct from 'array' then
    raise exception 'campaign_editor_invalid_draft' using errcode='22023';
  end if;
  if jsonb_array_length(payload->'blocks')>32 or jsonb_array_length(payload->'groups')>30
    or exists(select 1 from jsonb_array_elements(payload->'groups') g
      where jsonb_typeof(g)<>'string' or length(g#>>'{}')>200)
    or exists(select 1 from jsonb_array_elements(payload->'blocks') b
      where jsonb_typeof(b)<>'object' or (coalesce(b->>'type','') not in ('text','image','file','link','product','document','community') and not (channel_name='app' and b->>'type'='product_draft'))
        or (case when b->>'type'='product_draft' then b-array['id','type','text','ref','product_version','product_media']
            else b-array['id','type','text','label','ref','name','url','layout','media_path','album_id'] end) <> '{}'
        or (b->>'media_path' is not null and (
          split_part(b->>'media_path','/',1)<>actor::text or
          not (case when b->>'type'='file' then neo_private.campaign_original_valid(actor,b)
           when b->>'type' in ('image','document') then b->>'media_path' ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]jpg$'
           else false end)))
        or coalesce(length(b->>'text'),0)>4000
        or (b->>'url' is not null and (b->>'type'<>'link'
          or b->>'url' !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
          or b->>'url' ~* '/storage/v1/object/(sign|authenticated)/|[?&](token|signature|apikey|x-amz-[^=]*)='
          or length(b->>'url')>2000))) then
    raise exception 'campaign_editor_invalid_blocks' using errcode='22023';
  end if;
  if channel_name='app' and (jsonb_array_length(payload->'groups')<>0
     or coalesce(payload->>'audience','') not in ('all','free','premium')) then
    raise exception 'campaign_editor_invalid_app_audience' using errcode='22023';
  end if;
  if payload ? 'app_settings' and not neo_private.campaign_app_settings_valid(payload->'app_settings') then
    raise exception 'campaign_editor_invalid_app_settings' using errcode='22023';end if;
  if (payload - array['title','blocks','groups','planned_local','timezone','audience','app_settings'])<>'{}'
     or coalesce(payload->>'timezone','')<>'America/Sao_Paulo'
     or (nullif(payload->>'planned_local','') is not null
         and (payload->>'planned_local') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$') then
    raise exception 'campaign_editor_invalid_review' using errcode='22023';
  end if;
  if nullif(payload->>'planned_local','') is not null then
    perform neo_private.campaign_wall_time(payload->>'planned_local',payload->>'timezone');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||target,0));
  select * into saved from neo_private.campaign_editor_versions where request_id=request_key;
  if found then
    if row(saved.owner_id,saved.editor_id,saved.channel,saved.source_id,saved.draft)
       is distinct from row(actor,target,channel_name,source_campaign,payload) then
      raise exception 'campaign_editor_request_conflict' using errcode='23505';
    end if;
    return to_jsonb(saved)-'owner_id'-'request_id';
  end if;
  select * into previous from neo_private.campaign_editor_versions where editor_id=target
    order by revision desc limit 1;
  if found and row(previous.owner_id,previous.channel,previous.source_id)
    is distinct from row(actor,channel_name,source_campaign) then
    raise exception 'campaign_editor_owner_required' using errcode='42501';
  end if;
  if coalesce(previous.revision,0) is distinct from (p_data->>'revision')::int then
    raise exception 'campaign_editor_revision_changed' using errcode='40001';
  end if;
  if previous.campaign_id is not null then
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
  end if;
  if source_campaign is not null and not exists(select 1 from neo_private.campaigns where id=source_campaign) then
    raise exception 'campaign_editor_source_missing' using errcode='22023';
  end if;

  if exists(select 1 from jsonb_array_elements(payload->'blocks') b where
    (b->>'type'='product' and not exists(select 1 from neo_private.shop_products p
       left join neo_private.shop_product_visibility v on v.product_id=p.id
       where p.id::text=b->>'ref' and p.active and p.deleted_at is null and p.stock>0 and coalesce(v.mode,'public')='public'))
    or (b->>'type'='document' and not exists(select 1 from neo_private.community_materials m where m.id::text=b->>'ref'))
    or (b->>'type'='community' and not exists(select 1 from neo_private.community_posts p where p.id::text=b->>'ref' and p.status='published'))) then
    raise exception 'campaign_editor_reference_unavailable' using errcode='22023';
  end if;

  if exists(select 1 from jsonb_array_elements(payload->'blocks') b where b->>'type'='product_draft') then
    if channel_name<>'app' or not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
     where p.id=target and p.campaign_id=source_campaign and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null and g.archived_at is null)
    then raise exception 'official_app_product_owner_required' using errcode='42501';end if;
    perform neo_private.campaign_product_app_blocks(actor,payload->'blocks');
  end if;
  -- A title-only shadow in the existing list. Do not set popup/push/activation,
  -- publication rows, Connect tasks, or reminders from this review endpoint.
  new_campaign:=public.neo_campaign_admin('save',previous.campaign_id,jsonb_build_object(
    'title',title,'body','','structured_review_only',true,'whatsapp_enabled',false,'popup_enabled',false,'push_requested',false));
  insert into neo_private.campaign_editor_versions(editor_id,revision,request_id,campaign_id,source_id,owner_id,channel,draft)
    values(target,coalesce(previous.revision,0)+1,request_key,(new_campaign->>'id')::uuid,source_campaign,actor,channel_name,payload)
    returning * into saved;
  return to_jsonb(saved)-'owner_id'-'request_id';
end
$function$
;
