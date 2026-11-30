-- Run with gallery gate disabled and no gallery approvals/history.
do $rollback$
declare current_def text; restored text; injected text:=$injected$
  if not neo_private.campaign_product_wa_recheck_v1(m.batch_id) then
   update neo_private.campaign_wa_rich_messages set state='cancelled',lease_until=null
   where batch_id=m.batch_id and owner_id=actor and connection_id=m.connection_id and group_jid=m.group_jid
    and (id=m.id or state='waiting');
   insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id) values(m.id,'cancelled',p_device);
   return null;
  end if;
$injected$;
begin
 if exists(select 1 from neo_private.campaign_product_wa_approvals) then raise exception 'gallery_history_exists';end if;
 if exists(select 1 from neo_private.campaign_product_wa_control where enabled) then raise exception 'disable_gallery_first';end if;
 current_def:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 if (length(current_def)-length(replace(current_def,injected,'')))/length(injected)<>1 then raise exception 'gallery_patch_not_found';end if;
 restored:=replace(current_def,injected,'');
 if md5(restored)<>'66f8b05fc391e69da9b2090a1fe25001' then raise exception 'gallery_device_restore_mismatch';end if;
 execute restored;
end $rollback$;
drop function public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean);
drop function public.neo_campaign_product_wa_preview_v1(uuid,integer,boolean);
drop function neo_private.campaign_product_wa_recheck_v1(uuid);
drop function neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean);
drop table neo_private.campaign_product_wa_approvals;
drop table neo_private.campaign_product_wa_control;
