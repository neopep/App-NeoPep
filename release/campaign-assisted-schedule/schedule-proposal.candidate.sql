begin;
create table neo_private.assisted_schedule_config (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false
);
insert into neo_private.assisted_schedule_config default values;
alter table neo_private.assisted_schedule_config enable row level security;
revoke all on neo_private.assisted_schedule_config from public,anon,authenticated,service_role;

create table neo_private.assisted_schedule_proposal (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null,
 session_id uuid not null,
 channel text not null check (channel in ('app','whatsapp')),
 selection jsonb not null,
 snapshot jsonb not null,
 expires_at timestamptz not null default (clock_timestamp()+interval '10 minutes'),
 reviewed_at timestamptz,
 armed_at timestamptz,
 result jsonb
);
alter table neo_private.assisted_schedule_proposal enable row level security;
revoke all on neo_private.assisted_schedule_proposal from public,anon,authenticated,service_role;

-- The native browser wrapper supplies a live session and verified TOTP time.
-- resolve must return the canonical eligible snapshot, and lock native rows on confirm.
-- execute must invoke one native scheduling operation and return its batch_id.
create function neo_private.assisted_schedule(
 phase text, data jsonb, channel_name text, live_session uuid, verified_totp_at timestamptz default null
) returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
 actor_id uuid := auth.uid();
 proposal neo_private.assisted_schedule_proposal;
 items jsonb;
 item jsonb;
 receipt jsonb;
 receipts jsonb := '[]';
 request_id uuid;
 consumed boolean;
 enabled boolean;
 ready boolean :=
  to_regprocedure('neo_private.assisted_schedule_resolve(text,jsonb,boolean)') is not null and
  to_regprocedure('neo_private.assisted_schedule_execute(text,jsonb,uuid)') is not null and
  to_regprocedure('neo_private.campaign_consume_totp_event(uuid,uuid,timestamp with time zone,uuid)') is not null;
begin
 if actor_id is null or live_session is null or
    live_session::text is distinct from auth.jwt()->>'session_id' or
    neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'schedule_forbidden' using errcode='42501';
 end if;
 if phase='capabilities' then
  return jsonb_build_object('enabled',ready and exists (
   select 1 from neo_private.assisted_schedule_config c where c.enabled
  ));
 end if;
 select c.enabled into enabled from neo_private.assisted_schedule_config c for share;
 if not ready or enabled is distinct from true then raise exception 'schedule_unavailable'; end if;

 if phase='preview' then
  -- Native browser owns single-publication and same-campaign WhatsApp batches.
  if data->>'scope' is null or data->>'scope' not in ('campaign','global') or
     (channel_name='whatsapp' and data->>'scope'='campaign') then
   raise exception 'schedule_use_native_browser' using errcode='22023';
  end if;
  execute 'select neo_private.assisted_schedule_resolve($1,$2,false)' into items using channel_name,data;
  if jsonb_typeof(items) is distinct from 'array' then raise exception 'schedule_invalid_snapshot'; end if;
  if jsonb_array_length(items)=0 then return jsonb_build_object('state','empty'); end if;
  if (select count(distinct x->>'publication_id') from jsonb_array_elements(items) x) <> jsonb_array_length(items) then
   raise exception 'schedule_invalid_snapshot';
  end if;
  if data ? 'publication_ids' then
   if jsonb_typeof(data->'publication_ids') is distinct from 'array' then
    raise exception 'schedule_invalid_selection' using errcode='22023';
   end if;
   if jsonb_array_length(data->'publication_ids')<>jsonb_array_length(items) or
      (select jsonb_agg(x->>'publication_id' order by x->>'publication_id') from jsonb_array_elements(items) x)
      is distinct from
      (select jsonb_agg(value order by value) from jsonb_array_elements_text(data->'publication_ids')) then
    raise exception 'schedule_selection_changed' using errcode='40001';
   end if;
  end if;
  if jsonb_array_length(items)>24 then
   -- Suggestions are selection references, never armed proposals. Each slice
   -- needs a new canonical preview and its own authorization and receipt.
   select jsonb_agg(ids order by slice) into receipt from (
    select (ordinal-1)/24 as slice,jsonb_agg(x->>'publication_id' order by ordinal) as ids
    from jsonb_array_elements(items) with ordinality as t(x,ordinal) group by 1
   ) slices;
   return jsonb_build_object('state','limit_exceeded','limit',24,'count',jsonb_array_length(items),'slices',receipt);
  end if;
  insert into neo_private.assisted_schedule_proposal(actor,session_id,channel,selection,snapshot)
   values(actor_id,live_session,channel_name,data,items) returning * into proposal;
 else
  select * into proposal from neo_private.assisted_schedule_proposal p
   where p.id=(data->>'id')::uuid and p.actor=actor_id and p.session_id=live_session and p.channel=channel_name
   for update;
  if not found then raise exception 'schedule_forbidden' using errcode='42501'; end if;
 end if;

 if phase in ('confirm','status') and proposal.result is not null then return proposal.result; end if;
 if phase='delegated_confirm' and proposal.result is not null then
  raise exception 'schedule_use_status';
 end if;
 if proposal.expires_at<=clock_timestamp() then raise exception 'schedule_expired'; end if;
 if phase='review' and proposal.reviewed_at is null then
  update neo_private.assisted_schedule_proposal set reviewed_at=clock_timestamp() where id=proposal.id;
 end if;
 if phase in ('preview','review') then
  select jsonb_agg(jsonb_build_object('publication_id',x->'publication_id',
   'publication_title',x->'publication_title','campaign_title',x->'campaign_title',
   'local_time',x->'local_time','destination_labels',x->'destination_labels',
   'revision',x->'revision','audience_labels',x->'audience_labels') order by ordinal)
  into items from jsonb_array_elements(proposal.snapshot) with ordinality as t(x,ordinal);
  return jsonb_build_object('state','pending','proposal_id',proposal.id,'items',items);
 elsif phase='arm' then
  if proposal.result is not null then raise exception 'schedule_already_confirmed'; end if;
  if proposal.reviewed_at is null then raise exception 'schedule_review_required' using errcode='42501'; end if;
  update neo_private.assisted_schedule_proposal set armed_at=clock_timestamp() where id=proposal.id;
  return jsonb_build_object('state','armed','proposal_id',proposal.id);
 elsif phase='status' then
  return jsonb_build_object('state','pending','proposal_id',proposal.id);
 elsif phase in ('confirm','delegated_confirm') then
  if phase='confirm' and (proposal.armed_at is null or verified_totp_at is null or
     verified_totp_at <= proposal.armed_at or
     verified_totp_at < clock_timestamp()-interval '2 minutes' or verified_totp_at>clock_timestamp()) then
   raise exception 'schedule_totp_required' using errcode='42501';
  end if;
  execute 'select neo_private.assisted_schedule_resolve($1,$2,true)'
   into items using channel_name,proposal.selection;
  if proposal.expires_at<=clock_timestamp() then raise exception 'schedule_expired'; end if;
  if items is distinct from proposal.snapshot then raise exception 'schedule_revision_changed' using errcode='40001'; end if;
  if phase='delegated_confirm' then
   if to_regprocedure('neo_private.consume_delegated_schedule(uuid,jsonb)') is null then
    raise exception 'schedule_delegation_unavailable' using errcode='42501';
   end if;
   execute 'select neo_private.consume_delegated_schedule($1,$2)' into consumed using proposal.id,data;
   if consumed is distinct from true then raise exception 'schedule_delegation_forbidden' using errcode='42501'; end if;
  else
   if verified_totp_at < clock_timestamp()-interval '2 minutes' then
    raise exception 'schedule_totp_required' using errcode='42501';
   end if;
   -- The native event must be consumed in the shared ledger across channels.
   execute 'select neo_private.campaign_consume_totp_event($1,$2,$3,$4)'
    into consumed using actor_id,live_session,verified_totp_at,proposal.id;
   if consumed is distinct from true then raise exception 'schedule_totp_reused' using errcode='42501'; end if;
  end if;
  for item in select value from jsonb_array_elements(items) order by value->>'publication_id' loop
   request_id := gen_random_uuid();
   execute 'select neo_private.assisted_schedule_execute($1,$2,$3)'
    into receipt using channel_name,item,request_id;
   if receipt->>'batch_id' is distinct from request_id::text then raise exception 'schedule_receipt_invalid'; end if;
   receipts := receipts || jsonb_build_array(jsonb_build_object(
    'publication_id',item->'publication_id','receipt_id',request_id));
  end loop;
  receipt := jsonb_build_object('state','scheduled','proposal_id',proposal.id,'receipts',receipts);
  update neo_private.assisted_schedule_proposal set result=receipt where id=proposal.id;
  return receipt;
 end if;
 raise exception 'schedule_invalid_phase';
end;
$$;
revoke all on function neo_private.assisted_schedule(text,jsonb,text,uuid,timestamptz)
 from public,anon,authenticated,service_role;
commit;
