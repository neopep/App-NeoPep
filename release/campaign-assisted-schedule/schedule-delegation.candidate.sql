begin;

-- This gate is independent of browser scheduling.
create table neo_private.schedule_delegation_gate (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false
);
insert into neo_private.schedule_delegation_gate default values;

create table neo_private.schedule_delegation (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null,
 session_id uuid not null,
 connection_id uuid not null,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 remaining integer not null check (remaining between 0 and 100),
 channels text[] not null,
 destination_ids uuid[] not null,
 schedule_window tstzrange not null,
 created_at timestamptz not null default clock_timestamp()
);

create table neo_private.schedule_delegation_review (
 proposal_id uuid primary key references neo_private.assisted_schedule_proposal(id),
 delegation_id uuid not null references neo_private.schedule_delegation(id),
 reviewed_at timestamptz not null default clock_timestamp(),
 consumed_at timestamptz,
 snapshot jsonb not null
);

alter table neo_private.schedule_delegation_gate enable row level security;
alter table neo_private.schedule_delegation enable row level security;
alter table neo_private.schedule_delegation_review enable row level security;
revoke all on neo_private.schedule_delegation_gate,neo_private.schedule_delegation,
 neo_private.schedule_delegation_review from public,anon,authenticated,service_role;

-- The installed verifier must authenticate the live connection and session and
-- consume a proof tied to the exact phase and canonical payload in this transaction.
-- No phase is exposed to clients through the browser RPC's generic dispatcher.
create function neo_private.schedule_delegation_control(
 p_phase text, p_connection uuid, p_id uuid, p_data jsonb
) returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
 actor_id uuid := auth.uid();
 live_session uuid := (auth.jwt()->>'session_id')::uuid;
 grant_row neo_private.schedule_delegation;
 proposal neo_private.assisted_schedule_proposal;
 allowed boolean;
 expiry timestamptz;
 channels text[];
 destinations uuid[];
 window_range tstzrange;
 amount integer;
 channel_name text;
begin
 if actor_id is null or live_session is null or p_connection is null or
    neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'delegation_forbidden' using errcode='42501';
 end if;

 -- The first operation always locks the proposal when there is one.
 if p_phase in ('review','confirm','status') then
  select * into proposal from neo_private.assisted_schedule_proposal
   where id=p_id and actor=actor_id and session_id=live_session for update;
  if not found then raise exception 'delegation_forbidden' using errcode='42501'; end if;
  channel_name := proposal.channel;
 end if;

 if p_phase='revoke' then
  update neo_private.schedule_delegation set revoked_at=coalesce(revoked_at,clock_timestamp())
   where id=p_id and actor=actor_id and connection_id=p_connection;
  if not found then raise exception 'delegation_forbidden' using errcode='42501'; end if;
  return jsonb_build_object('state','revoked','delegation_id',p_id);
 end if;
 if p_phase='list' then
  return coalesce((select jsonb_agg(to_jsonb(d) - 'actor' - 'session_id' order by d.created_at desc)
   from neo_private.schedule_delegation d where d.actor=actor_id and d.connection_id=p_connection),'[]');
 end if;

 select enabled into allowed from neo_private.schedule_delegation_gate for share;
 if allowed is distinct from true or
    to_regprocedure('neo_private.verify_schedule_delegation_proof(uuid,uuid,uuid,text,jsonb)') is null then
  raise exception 'delegation_unavailable' using errcode='42501';
 end if;

 if p_phase='grant' then
  expiry := (p_data->>'expires_at')::timestamptz;
  amount := (p_data->>'max_publications')::integer;
  channels := array(select distinct value from jsonb_array_elements_text(p_data->'channels') order by value);
  destinations := array(select distinct value::uuid from jsonb_array_elements_text(p_data->'destination_ids') order by 1);
  window_range := tstzrange((p_data->>'schedule_from')::timestamptz,(p_data->>'schedule_until')::timestamptz,'[)');
  if expiry is null or expiry<=clock_timestamp() or expiry>clock_timestamp()+interval '7 days' or
     amount is null or amount not between 1 and 100 or cardinality(channels) not between 1 and 2 or
     not channels <@ array['app','whatsapp'] or cardinality(destinations) not between 1 and 100 or
     array_position(destinations,null) is not null or isempty(window_range) or
     lower_inf(window_range) or upper_inf(window_range) or
     not isfinite(lower(window_range)) or not isfinite(upper(window_range)) then
   raise exception 'delegation_invalid_scope' using errcode='22023';
  end if;
  execute 'select neo_private.verify_schedule_delegation_proof($1,$2,$3,$4,$5)'
   into allowed using actor_id,live_session,p_connection,'grant',
   jsonb_build_object('expires_at',expiry,'max_publications',amount,'channels',to_jsonb(channels),
    'destination_ids',to_jsonb(destinations),'schedule_window',window_range::text);
  if allowed is distinct from true then raise exception 'delegation_proof_required' using errcode='42501'; end if;
  insert into neo_private.schedule_delegation(actor,session_id,connection_id,expires_at,remaining,channels,destination_ids,schedule_window)
   values(actor_id,live_session,p_connection,expiry,amount,channels,destinations,window_range)
   returning * into grant_row;
  return jsonb_build_object('state','active','delegation_id',grant_row.id);
 end if;

 if p_phase not in ('review','confirm','status') then raise exception 'delegation_invalid_phase'; end if;
 select * into grant_row from neo_private.schedule_delegation d
  where id=(p_data->>'delegation_id')::uuid and actor=actor_id and session_id=live_session
    and connection_id=p_connection for update;
 if not found then raise exception 'delegation_forbidden' using errcode='42501'; end if;

 -- Require a natively verified live connection on every request. Review and
 -- confirmation proofs bind the complete server snapshot and IDs.
 if p_phase<>'confirm' or proposal.result is not null then
  execute 'select neo_private.verify_schedule_delegation_proof($1,$2,$3,$4,$5)'
   into allowed using actor_id,live_session,p_connection,p_phase,
  jsonb_build_object('delegation_id',grant_row.id,'proposal_id',proposal.id,
   'channel',channel_name,'snapshot',proposal.snapshot);
  if allowed is distinct from true then raise exception 'delegation_proof_required' using errcode='42501'; end if;
 end if;
 if p_phase='status' or (p_phase='confirm' and proposal.result is not null) then
  if not exists (select 1 from neo_private.schedule_delegation_review r
    where r.proposal_id=p_id and r.delegation_id=grant_row.id) then
   raise exception 'delegation_review_required' using errcode='42501';
  end if;
  return coalesce(proposal.result,jsonb_build_object('state','pending','proposal_id',p_id));
 end if;
 if grant_row.revoked_at is not null or grant_row.expires_at<=clock_timestamp() or
    proposal.expires_at<=clock_timestamp() or not channel_name=any(grant_row.channels) then
  raise exception 'delegation_forbidden' using errcode='42501';
 end if;

 if p_phase='review' then
  if proposal.result is not null or proposal.armed_at is not null then raise exception 'delegation_forbidden'; end if;
  insert into neo_private.schedule_delegation_review(proposal_id,delegation_id,snapshot)
   values(p_id,grant_row.id,proposal.snapshot) on conflict do nothing;
  if not exists (select 1 from neo_private.schedule_delegation_review r
    where r.proposal_id=p_id and r.delegation_id=grant_row.id) then
   raise exception 'delegation_forbidden' using errcode='42501';
  end if;
  return neo_private.assisted_schedule('review',jsonb_build_object('id',p_id),channel_name,live_session);
 end if;

 return neo_private.assisted_schedule('delegated_confirm',
  jsonb_build_object('id',p_id,'delegation_id',grant_row.id,'connection_id',p_connection),
  channel_name,live_session);
end;
$$;

-- Called only after the core has locked, re-resolved and matched the snapshot.
create function neo_private.consume_delegated_schedule(p_id uuid,p_data jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare
 proposal neo_private.assisted_schedule_proposal;
 grant_row neo_private.schedule_delegation;
 item jsonb;
 allowed boolean;
begin
 select enabled into allowed from neo_private.schedule_delegation_gate for share;
 if allowed is distinct from true or
    to_regprocedure('neo_private.verify_schedule_delegation_proof(uuid,uuid,uuid,text,jsonb)') is null then
  return false;
 end if;
 select * into strict proposal from neo_private.assisted_schedule_proposal where id=p_id for update;
 select d.* into grant_row from neo_private.schedule_delegation d
 join neo_private.schedule_delegation_review r on r.delegation_id=d.id
 where r.proposal_id=p_id and r.consumed_at is null and r.snapshot=proposal.snapshot
   and d.id=(p_data->>'delegation_id')::uuid and d.connection_id=(p_data->>'connection_id')::uuid
   and d.actor=proposal.actor and d.session_id=proposal.session_id
 for update of d;
 if not found or grant_row.revoked_at is not null or grant_row.expires_at<=clock_timestamp() or
    not proposal.channel=any(grant_row.channels) or grant_row.remaining<jsonb_array_length(proposal.snapshot) then
  return false;
 end if;
 for item in select value from jsonb_array_elements(proposal.snapshot) loop
  if jsonb_typeof(item->'destination_ids') is distinct from 'array' or
     jsonb_array_length(item->'destination_ids')=0 or
     not array(select value::uuid from jsonb_array_elements_text(item->'destination_ids')) <@ grant_row.destination_ids or
     coalesce(grant_row.schedule_window @> (item->>'scheduled_at')::timestamptz,false) is false then
   return false;
  end if;
 end loop;
 execute 'select neo_private.verify_schedule_delegation_proof($1,$2,$3,$4,$5)'
  into allowed using proposal.actor,proposal.session_id,grant_row.connection_id,'confirm',
  jsonb_build_object('delegation_id',grant_row.id,'proposal_id',proposal.id,
   'channel',proposal.channel,'snapshot',proposal.snapshot);
 if allowed is distinct from true or grant_row.expires_at<=clock_timestamp() or
    proposal.expires_at<=clock_timestamp() then
  return false;
 end if;
 update neo_private.schedule_delegation set remaining=remaining-jsonb_array_length(proposal.snapshot) where id=grant_row.id;
 update neo_private.schedule_delegation_review set consumed_at=clock_timestamp() where proposal_id=p_id;
 return true;
end;
$$;

revoke all on function neo_private.schedule_delegation_control(text,uuid,uuid,jsonb),
 neo_private.consume_delegated_schedule(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
