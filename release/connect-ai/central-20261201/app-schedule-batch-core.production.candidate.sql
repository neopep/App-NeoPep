-- Internal execution primitive. Call only after consuming a browser approval
-- bound to this exact ordered snapshot, in the same database transaction.
begin;
create function neo_private.connect_ai_app_schedule_batch_core(
 p_campaign uuid,p_items jsonb
) returns jsonb
language plpgsql security invoker set search_path=pg_catalog as $$
declare
 item jsonb;
 receipt jsonb;
 receipts jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'app_batch_forbidden' using errcode='42501';
 end if;
 if p_campaign is null or jsonb_typeof(p_items) is distinct from 'array' then
  raise exception 'app_batch_invalid' using errcode='22023';
 end if;
 if jsonb_array_length(p_items) not between 2 and 30 or exists(
  select 1 from jsonb_array_elements(p_items) x
  where jsonb_typeof(x) is distinct from 'object'
   or (x-array['publication_id','request_id','revision','local_time'])<>'{}'::jsonb
   or coalesce(x->>'publication_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or coalesce(x->>'request_id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or jsonb_typeof(x->'revision') is distinct from 'number'
   or coalesce(x->>'revision','') !~ '^[1-9][0-9]{0,9}$'
   or case when coalesce(x->>'revision','') ~ '^[1-9][0-9]{0,9}$' then (x->>'revision')::bigint > 2147483647 else false end
   or coalesce(x->>'local_time','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
 ) or (select count(distinct x->>'publication_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items)
 or (select count(distinct x->>'request_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then
  raise exception 'app_batch_invalid' using errcode='22023';
 end if;

 -- A stable acquisition order also covers overlapping batches.
 for item in select value from jsonb_array_elements(p_items) order by value->>'publication_id' loop
  receipt:=public.neo_campaign_central_v1('app_schedule',
   item||jsonb_build_object('campaign_id',p_campaign,'confirmed',true));
  if receipt->>'batch_id' is distinct from item->>'request_id' then
   raise exception 'app_batch_receipt_invalid' using errcode='55000';
  end if;
  receipts:=receipts||jsonb_build_array(jsonb_build_object(
   'publication_id',item->'publication_id','batch_id',receipt->'batch_id','revision',item->'revision'));
 end loop;
 return jsonb_build_object('campaign_id',p_campaign,'publications',receipts);
end;
$$;
revoke all on function neo_private.connect_ai_app_schedule_batch_core(uuid,jsonb)
 from public,anon,authenticated,service_role;
commit;
