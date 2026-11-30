begin;
alter table neo_private.campaign_wa_rich_batches add column wait_minutes integer
 check (wait_minutes in (0,15,30,60,360,1440));

-- NULL preserves the policy of batches created before this feature.
create function neo_private.campaign_wa_deadline_reached_01429(p_batch uuid,p_due timestamptz)
returns boolean language sql stable set search_path=pg_catalog as $$
 select coalesce((select wait_minutes>0 and p_due+make_interval(mins=>wait_minutes)<=statement_timestamp()
  from neo_private.campaign_wa_rich_batches where id=p_batch),false);
$$;
revoke all on function neo_private.campaign_wa_deadline_reached_01429(uuid,timestamptz)
 from public,anon,authenticated,service_role;

create function public.neo_campaign_wa_schedule_with_deadline_v1(p_action text,p_data jsonb,p_minutes integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare response jsonb; batch uuid;
begin
 if auth.uid() is null or neo_private.campaign_admin_allowed() is distinct from true
   or p_action is null or p_action not in ('schedule','product_publish','product_replace')
 then raise exception 'campaign_deadline_unauthorized' using errcode='42501'; end if;
 if p_minutes is null or p_minutes not in (0,15,30,60,360,1440) or (p_action='schedule' and nullif(p_data->>'local_time','') is null)
    or (p_action<>'schedule' and p_data->'scheduled' is distinct from 'true'::jsonb)
 then raise exception 'campaign_deadline_invalid' using errcode='22023'; end if;
 response:=public.neo_campaign_central_v1(p_action,p_data);
 batch:=(response->>'batch_id')::uuid;
 update neo_private.campaign_wa_rich_batches set wait_minutes=p_minutes
 where id=batch and owner_id=auth.uid() and (wait_minutes is null or wait_minutes=p_minutes);
 if not found then raise exception 'campaign_deadline_batch_conflict' using errcode='40001'; end if;
 return response;
end;
$$;
revoke all on function public.neo_campaign_wa_schedule_with_deadline_v1(text,jsonb,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_wa_schedule_with_deadline_v1(text,jsonb,integer) to authenticated;

create function public.neo_campaign_wa_deadline_status_v1(p_batches uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if auth.uid() is null or neo_private.campaign_admin_allowed() is distinct from true
    or coalesce(cardinality(p_batches),0)>100 then
  raise exception 'campaign_deadline_unauthorized' using errcode='42501';
 end if;
 return coalesce((select jsonb_object_agg(b.id,b.wait_minutes)
  from neo_private.campaign_wa_rich_batches b where b.id=any(p_batches)
   and b.owner_id=auth.uid() and b.cancelled_at is null and b.wait_minutes>0
   and exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.state='waiting'
    and neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at))), '{}'::jsonb);
end;
$$;
revoke all on function public.neo_campaign_wa_deadline_status_v1(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_wa_deadline_status_v1(uuid[]) to authenticated;

-- Patch only the shared claim/start anchors, preserving authorization and all receipt paths.
do $$
declare
 definition text:=pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure);
 claim_anchor text:=$anchor$and b.cancelled_at is null and job.state='waiting' and job.due_at<=now()$anchor$;
 start_anchor text:=$anchor$update neo_private.campaign_wa_rich_messages set state='started' where id=m.id;$anchor$;
begin
 if md5(definition) not in ('6f1d6241d58f9b51a02038176998dc3e','3fdadb39549f153bc019733182624b20')
 then raise exception 'campaign_deadline_dispatch_fingerprint_changed'; end if;
 if (length(definition)-length(replace(definition,claim_anchor,'')))<>length(claim_anchor)
 or (length(definition)-length(replace(definition,start_anchor,'')))<>length(start_anchor)
 then raise exception 'campaign_deadline_dispatch_contract_changed'; end if;
 execute replace(replace(definition,claim_anchor,claim_anchor||
  ' and not neo_private.campaign_wa_deadline_reached_01429(job.batch_id,job.due_at)'),
  start_anchor,$patch$if neo_private.campaign_wa_deadline_reached_01429(m.batch_id,m.due_at) then
   update neo_private.campaign_wa_rich_messages set state='waiting',lease_until=null,fence=null,device_id=null,attempts=greatest(attempts-1,0) where id=m.id;
   return null;
  end if;
  $patch$||start_anchor);
end;
$$;
notify pgrst,'reload schema';
commit;
