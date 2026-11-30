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
 a constant text:=$s$if d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30') or coalesce(p_data->>'status','')$s$;
 b constant text:=$s$if (d.version not in ('0.2.18','0.2.19','0.2.20','0.2.21','0.2.22','0.2.23','0.2.24','0.2.25','0.2.26','0.2.27','0.2.28','0.2.29','0.2.30') and not neo_private.campaign_album_device_ok_v1(d.version)) or coalesce(p_data->>'status','')$s$;
 c constant text:=$s$update neo_private.campaign_wa_rich_messages as receipt_row set$s$;
 d constant text:=$s$if neo_private.campaign_record_album_child_01433(actor,p_device,t.connection_id,p_data) then return jsonb_build_object('ok',true);end if;
  update neo_private.campaign_wa_rich_messages as receipt_row set$s$;
 e constant text:=$s$and receipt_row.state='accepted' and receipt_row.receipt_id=p_data->>'message_id'$s$;
 f constant text:=$s$and receipt_row.state='accepted' and receipt_row.album_items is null and receipt_row.receipt_id=p_data->>'message_id'$s$;
begin
 select pg_get_functiondef(oid),md5(prosrc) into def,h from pg_proc where oid='public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure;
 if h<>'9e899fc29576bcd16e2a816ab3fbda41' or length(def)-length(replace(def,a,''))<>length(a) or length(def)-length(replace(def,c,''))<>length(c) or length(def)-length(replace(def,e,''))<>length(e) then raise exception 'staging receipt baseline changed';end if;
 execute replace(replace(replace(def,a,b),c,d),e,f);
end $patch$;
