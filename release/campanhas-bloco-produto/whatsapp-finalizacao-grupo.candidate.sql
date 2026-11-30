-- Complete per-group isolation: the finish path must not cancel unrelated destinations.
-- No new delivery or reactivation. Existing queue must be idle.
begin;
set local lock_timeout='5s';
lock table neo_private.campaign_wa_rich_messages in share row exclusive mode;
do $migration$
declare d text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 old_sql text:=$old$update neo_private.campaign_wa_rich_messages set state='cancelled' where batch_id=m.batch_id and state='waiting';$old$;
 new_sql text:=$new$update neo_private.campaign_wa_rich_messages set state='cancelled'
   where batch_id=m.batch_id and owner_id=m.owner_id and connection_id=m.connection_id
    and group_jid=m.group_jid and sequence>m.sequence and state='waiting';$new$;
begin
 if md5(d) not in ('9e5a5a8971395d4c38c73d54bf583087','26b6ba4da804654e18436d02df683d3c')
 then raise exception 'rich_finish_contract_changed';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_messages where state in ('waiting','leased','started'))
 then raise exception 'rich_active_queue_requires_review';end if;
 if (length(d)-length(replace(d,old_sql,'')))/length(old_sql)<>1 then raise exception 'rich_finish_patch_mismatch';end if;
 execute replace(d,old_sql,new_sql);
end
$migration$;
notify pgrst,'reload schema';
commit;
