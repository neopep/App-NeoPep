CREATE OR REPLACE FUNCTION public.neo_shop_notice_push_check_v1(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare j neo_private.event_push_jobs;o neo_private.shop_orders;oid uuid;device_user uuid;ttl int;
begin
 select * into j from neo_private.event_push_jobs where id=p_id and kind='shop' and not sent;
 if not found then return '{"send":false}'::jsonb;end if;
 if j.event_key ~ '^shop:[0-9a-f-]{36}:payment_reminder:reminder[12]$' then
  oid:=split_part(j.event_key,':',2)::uuid;
  select * into o from neo_private.shop_orders where id=oid;
  select user_id into device_user from neo_private.push_devices where id=j.device_id;
  if o.id is null or device_user is distinct from o.user_id or not neo_private.shop_reminder_eligible_v1(o) then return '{"send":false}'::jsonb;end if;
  ttl:=least(60,floor(extract(epoch from o.expires_at-clock_timestamp()))::int);
  if ttl<1 then return '{"send":false}'::jsonb;end if;
  return jsonb_build_object('send',true,'notice','payment_pending','ttl',ttl);
 elsif j.event_key ~ '^shop:[0-9a-f-]{36}:status:(paid|test_paid)$' then
  oid:=split_part(j.event_key,':',2)::uuid;
  select * into o from neo_private.shop_orders where id=oid;
  select user_id into device_user from neo_private.push_devices where id=j.device_id;
  if o.id is null or o.user_id is null or device_user is distinct from o.user_id or o.status not in ('paid','test_paid') or o.cancellation_status='approved' or o.status<>split_part(j.event_key,':',4) then return '{"send":false}'::jsonb;end if;
  return '{"send":true,"notice":"payment_confirmed","ttl":300}'::jsonb;
 end if;
 return '{"send":true,"ttl":300}'::jsonb;
end $function$
;
create function public.neo_shop_notice_suppress_v1(p_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from neo_private.event_push_jobs where id=p_id and kind='shop' and not sent for update;
 if not found then return false;end if;
 if public.neo_shop_notice_push_check_v1(p_id)->>'send' is distinct from 'false' then return false;end if;
 update neo_private.event_push_jobs set attempts=greatest(attempts,3),lease_until=null where id=p_id and kind='shop' and not sent;
 return found;
end $$;
revoke all on function public.neo_shop_notice_suppress_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_notice_suppress_v1(uuid) to service_role;
notify pgrst,'reload schema';
