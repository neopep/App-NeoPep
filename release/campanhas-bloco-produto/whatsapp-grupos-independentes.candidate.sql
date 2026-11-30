-- Isolate rich WhatsApp sequence failures by group, keeping owner-wide serialization.
-- Never retry uncertain or refused deliveries automatically. Do not activate any send gate.
begin;
set local lock_timeout='5s';
do $migration$
declare
 a text:=pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure);
 d text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
begin
 if md5(a) not in ('36cf56f8b0685a4dab83029b464e73bb','0d6c2685e11cbedc0f2c6f0cad829e63')
 or md5(d) not in ('998e30f4e90d7600df916309dbabf440','e83c0c5b28e7d93098c7119738535bc1')
 then raise exception 'rich_contract_changed';end if;
 d:=replace(d,$old$where preceding.batch_id=job.batch_id and preceding.sequence<job.sequence and preceding.state<>'accepted')$old$,$new$where preceding.batch_id=job.batch_id and preceding.connection_id=job.connection_id
          and preceding.group_jid=job.group_jid and preceding.sequence<job.sequence
          and (preceding.state<>'accepted' or (preceding.send_error_at is not null and preceding.delivery_ack_at is null)))$new$);
 a:=replace(a,$old$select m.id,m.batch_id,m.sequence,m.kind,$old$,$new$select m.id,m.batch_id,m.sequence,m.kind,m.connection_id,m.group_jid,
     (select g.display_name from neo_private.connect_wa_selected_groups g
       where g.connection_id=m.connection_id and g.group_jid=m.group_jid limit 1) as group_name,
     (m.state='waiting' and exists(select 1 from neo_private.campaign_wa_rich_messages prior
       where prior.batch_id=m.batch_id and prior.connection_id=m.connection_id and prior.group_jid=m.group_jid
         and prior.sequence<m.sequence and (prior.state in ('refused','uncertain','cancelled')
          or (prior.state='accepted' and prior.send_error_at is not null and prior.delivery_ack_at is null)))) as blocked_by_previous,$new$);
 if strpos(d,'preceding.group_jid=job.group_jid')=0 or strpos(a,'as blocked_by_previous')=0 then raise exception 'rich_contract_patch_failed';end if;
 execute a;execute d;
end
$migration$;
notify pgrst,'reload schema';
commit;
