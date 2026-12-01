-- Candidate for staging only. Keep the native album gate disabled.
-- Existing non-album receipt processing is preserved.
alter table neo_private.campaign_wa_rich_messages add column album_delivery_evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(album_delivery_evidence)='object');
create function neo_private.campaign_album_child_evidence_01433(p_evidence jsonb,p_index integer,p_status text,p_error text,p_at timestamptz)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $fn$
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
end $fn$;
revoke all on function neo_private.campaign_album_child_evidence_01433(jsonb,integer,text,text,timestamptz) from public,anon,authenticated,service_role;
create function neo_private.campaign_album_evidence_complete_01433(p_evidence jsonb,p_count integer,p_key text)
returns boolean language sql immutable set search_path=pg_catalog as $fn$
 select p_count between 2 and 4 and p_key in ('server_ack_at','delivery_ack_at') and
 not exists(select 1 from generate_series(0,p_count-1) i where nullif(p_evidence->i::text->>p_key,'') is null)
$fn$;
revoke all on function neo_private.campaign_album_evidence_complete_01433(jsonb,integer,text) from public,anon,authenticated,service_role;
-- Called only after existing device credentials, issuer, group and ownership checks.
create function neo_private.campaign_record_album_child_01433(p_owner uuid,p_device uuid,p_connection uuid,p_data jsonb)
returns boolean language plpgsql set search_path=pg_catalog as $fn$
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
end $fn$;
revoke all on function neo_private.campaign_record_album_child_01433(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
do $patch$
declare def text; h text;
 a constant text:=$s$if d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32') or coalesce(p_data->>'status','')$s$;
 b constant text:=$s$if (d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30','0.2.31','0.2.32') and not neo_private.campaign_album_device_ok_v1(d.version)) or coalesce(p_data->>'status','')$s$;
 c constant text:=$s$update neo_private.campaign_wa_rich_messages as receipt_row set$s$;
 d constant text:=$s$if neo_private.campaign_record_album_child_01433(actor,p_device,t.connection_id,p_data) then return jsonb_build_object('ok',true);end if;
  update neo_private.campaign_wa_rich_messages as receipt_row set$s$;
 e constant text:=$s$and receipt_row.state='accepted' and receipt_row.receipt_id=p_data->>'message_id'$s$;
 f constant text:=$s$and receipt_row.state='accepted' and receipt_row.album_items is null and receipt_row.receipt_id=p_data->>'message_id'$s$;
begin
 select pg_get_functiondef(oid),md5(prosrc) into def,h from pg_proc where oid='public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure;
 if h<>'8b2c69b32bdf1ae2db139ba9bc05e476' or length(def)-length(replace(def,a,''))<>length(a) or length(def)-length(replace(def,c,''))<>length(c) or length(def)-length(replace(def,e,''))<>length(e) then raise exception 'staging receipt baseline changed';end if;
 execute replace(replace(replace(def,a,b),c,d),e,f);
end $patch$;

-- Explicit allow only the reviewed 0.2.32 release; still requires administrator approval.
CREATE OR REPLACE FUNCTION neo_private.campaign_album_device_ok_v1(p_version text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 select coalesce((select g.enabled and g.approved_version=p_version and exists(
   select 1 from neo_private.connect_releases r join neo_private.connect_release_evidence e using(version)
   where r.version=p_version and r.profile='staging' and r.channel='stable'
     and r.distribution_state='approved' and r.approved_at is not null and r.release_signature is not null
     and e.commit_sha='1633d5967600d7a90e5565b6f69ea93be2da7fcf' and e.run_id='46544694412'
     and e.sha256=r.sha256 and e.bytes=r.bytes and e.artifact=r.artifact)
  from neo_private.campaign_album_gate_v1 g where singleton),false)
$fn$;
DO $patch$
DECLARE d text; h text; a constant text:=$a$'destination',t.connection_id::text||':'||t.group_jid,'max_blocks',6,'max_image_bytes',1048576,$a$;
BEGIN
 SELECT pg_get_functiondef(oid),md5(prosrc) INTO d,h FROM pg_proc WHERE oid='public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure;
 IF h<>'5b8304a56a2852a9ca84af66a97739af' OR length(d)-length(replace(d,a,''))<>length(a) THEN RAISE EXCEPTION 'album diagnostic baseline changed';END IF;
 EXECUTE replace(d,a,a||$a$
 'album_ready',neo_private.campaign_wa_test_ready(actor,t.connection_id,t.group_jid)
  and coalesce((select enabled from neo_private.campaign_wa_rich_control where singleton),false)
  and exists(select 1 from neo_private.connect_wa_connections c join neo_private.connect_devices dev on dev.id=c.device_id
   where c.id=t.connection_id and dev.owner_id=actor and dev.state='approved' and dev.last_seen>now()-interval '90 seconds'
    and neo_private.campaign_album_device_ok_v1(dev.version)),
 $a$);
END $patch$;
DO $gate$
BEGIN
 IF NOT EXISTS(select 1 from neo_private.campaign_album_gate_v1 where singleton and not enabled and approved_version is null) THEN RAISE EXCEPTION 'album gate changed';END IF;
 IF EXISTS(select 1 from neo_private.campaign_wa_rich_messages where kind='album') THEN RAISE EXCEPTION 'existing albums need review';END IF;
 UPDATE neo_private.campaign_album_gate_v1 SET enabled=true,approved_version='0.2.32' WHERE singleton;
END $gate$;
