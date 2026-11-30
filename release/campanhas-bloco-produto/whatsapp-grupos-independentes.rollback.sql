-- Restore original function definitions only. Preserve queue and audit rows.
begin;
set local lock_timeout='5s';
do $guard$
declare a text:=pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure);
 d text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 original_a text;original_d text;
begin
 if not ((md5(a)='a66ba159bbafce52800743319297fad5' and md5(d)='7ec9f6e8ed276af0603bc48a0ad8dcfc') or (md5(a)='d6197105a0aa2d0468c8132a351d18c1' and md5(d)='10d0224e96b54c0a431af8146b57b5e5'))
 then raise exception 'rich_contract_changed';end if;
 original_d:=replace(d,$new$where preceding.batch_id=job.batch_id and preceding.connection_id=job.connection_id
          and preceding.group_jid=job.group_jid and preceding.sequence<job.sequence
          and (preceding.state<>'accepted' or (preceding.send_error_at is not null and preceding.delivery_ack_at is null)))$new$,$old$where preceding.batch_id=job.batch_id and preceding.sequence<job.sequence and preceding.state<>'accepted')$old$);
 original_a:=replace(a,$new$select m.id,m.batch_id,m.sequence,m.kind,m.connection_id,m.group_jid,
     (select g.display_name from neo_private.connect_wa_selected_groups g
       where g.connection_id=m.connection_id and g.group_jid=m.group_jid limit 1) as group_name,
     (m.state='waiting' and exists(select 1 from neo_private.campaign_wa_rich_messages prior
       where prior.batch_id=m.batch_id and prior.connection_id=m.connection_id and prior.group_jid=m.group_jid
         and prior.sequence<m.sequence and (prior.state in ('refused','uncertain','cancelled')
          or (prior.state='accepted' and prior.send_error_at is not null and prior.delivery_ack_at is null)))) as blocked_by_previous,$new$,$old$select m.id,m.batch_id,m.sequence,m.kind,$old$);
 if not ((md5(original_a)='0d6c2685e11cbedc0f2c6f0cad829e63' and md5(original_d)='e83c0c5b28e7d93098c7119738535bc1') or (md5(original_a)='36cf56f8b0685a4dab83029b464e73bb' and md5(original_d)='998e30f4e90d7600df916309dbabf440'))
 then raise exception 'rich_rollback_mismatch';end if;
 execute original_a;execute original_d;
end
$guard$;
notify pgrst,'reload schema';
commit;
