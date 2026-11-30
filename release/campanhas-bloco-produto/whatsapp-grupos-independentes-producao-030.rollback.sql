-- Restore only the group isolation changes, keeping 0.2.30 compatibility.
begin;
set local lock_timeout='5s';
lock table neo_private.campaign_wa_rich_messages in share row exclusive mode;
do $guard$
declare a text:=pg_get_functiondef('public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure);
 d text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 original_a text; original_d text;
begin
 if md5(a)<>'ee585170627e685c29a0d2293affffad' or md5(d)<>'9e5a5a8971395d4c38c73d54bf583087' then raise exception 'rich_contract_changed';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started')) then raise exception 'rich_active_queue_requires_review';end if;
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
 if md5(original_a)<>'6620d1a2e25f42ba4e12cdb949e4e4f6' or md5(original_d)<>'97e50223d2835def5d38cd1b56e75d49' then raise exception 'rich_rollback_mismatch';end if;
 execute original_a;execute original_d;
end
$guard$;
notify pgrst,'reload schema';
commit;
