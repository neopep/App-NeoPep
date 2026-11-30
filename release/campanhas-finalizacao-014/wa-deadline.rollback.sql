begin;
-- Revert preparation before this file. Keep saved policies for audit.
lock table neo_private.campaign_wa_rich_batches in share row exclusive mode;
lock table neo_private.campaign_wa_rich_messages in share row exclusive mode;
do $$
declare
 definition text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 claim_delta text:=' and not neo_private.campaign_wa_deadline_reached_01429(job.batch_id,job.due_at)';
 start_delta text:=$patch$if neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at) then
   update neo_private.campaign_wa_rich_messages set state='waiting',lease_until=null,fence=null,device_id=null,attempts=greatest(attempts-1,0) where id=m.id;
   return null;
  end if;
  $patch$;
begin
 if exists(select 1 from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id
  where b.wait_minutes>0 and b.cancelled_at is null and m.state in ('waiting','leased'))
 then raise exception 'campaign_deadline_pending_batches_require_review'; end if;
 definition:=replace(replace(definition,claim_delta,''),start_delta,'');
 if md5(definition) not in ('6f1d6241d58f9b51a02038176998dc3e','3fdadb39549f153bc019733182624b20')
 then raise exception 'campaign_deadline_rollback_fingerprint_changed'; end if;
 execute definition;
end;
$$;
revoke execute on function public.neo_campaign_wa_schedule_with_deadline_v1(text,jsonb,integer) from authenticated;
revoke execute on function public.neo_campaign_wa_deadline_status_v1(uuid[]) from authenticated;
notify pgrst,'reload schema';
commit;
