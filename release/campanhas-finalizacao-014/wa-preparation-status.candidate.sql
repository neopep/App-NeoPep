begin;
-- The result is scoped to an owned batch and never changes dispatch state.
create function neo_private.campaign_wa_preparation_state_01429(p_batch uuid)
returns text language sql stable set search_path=pg_catalog as $$
 select case
  when bool_or(state='computer_offline') then 'computer_offline'
  when bool_or(state='authentication_required') then 'authentication_required'
  when bool_or(state='reconnecting') then 'reconnecting'
  when bool_or(state='connection_delayed') then 'connection_delayed'
  when bool_and(state='connection_ready') then 'connection_ready'
  else 'checking_connection'
 end
 from (
  select case
   when d.id is null or d.state<>'approved' or d.last_seen is null
    or d.last_seen<=statement_timestamp()-interval '60 seconds' then 'computer_offline'
   when c.status='connected' and h.session_ready and h.bridge_version='wa-text-v1'
    and h.seen_at between statement_timestamp()-interval '90 seconds' and statement_timestamp()
    then 'connection_ready'
   when r.result='no_saved_session' and r.finished_at>coalesce(h.seen_at,'-infinity') then 'authentication_required'
   when r.state in ('queued','claimed') and r.expires_at>statement_timestamp() then 'reconnecting'
   when m.due_at<=statement_timestamp() then 'connection_delayed'
   else 'checking_connection' end as state
  from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_batches b on b.id=m.batch_id and b.owner_id=m.owner_id
  left join neo_private.connect_wa_connections c on c.id=m.connection_id and c.owner_id=b.owner_id
  left join neo_private.connect_devices d on d.id=c.device_id and d.owner_id=b.owner_id
  left join neo_private.campaign_dispatch_presence h on h.connection_id=c.id and h.device_id=d.id
  left join lateral (
   select q.state,q.result,q.finished_at,q.expires_at
   from neo_private.connect_wa_reconnect_requests q
   where q.connection_id=c.id and q.device_id=d.id and q.owner_id=b.owner_id
    and q.command='reconnect'
   order by q.created_at desc,q.id desc limit 1
  ) r on true
  where m.batch_id=p_batch and b.cancelled_at is null and m.state='waiting'
   and m.due_at<=statement_timestamp()+interval '2 minutes'
 ) observations having count(*)>0;
$$;
revoke all on function neo_private.campaign_wa_preparation_state_01429(uuid) from public,anon,authenticated,service_role;

create function public.neo_campaign_wa_preparation_status_v1(p_batches uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if auth.uid() is null or neo_private.campaign_admin_allowed() is distinct from true
  or coalesce(cardinality(p_batches),0)>100 then
  raise exception 'campaign_preparation_unauthorized' using errcode='42501';
 end if;
 return coalesce((select jsonb_object_agg(b.id,s.state)
  from neo_private.campaign_wa_rich_batches b
  cross join lateral (select neo_private.campaign_wa_preparation_state_01429(b.id) state) s
  where b.id=any(p_batches) and b.owner_id=auth.uid() and s.state is not null),'{}'::jsonb);
end;
$$;
revoke all on function public.neo_campaign_wa_preparation_status_v1(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_wa_preparation_status_v1(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
