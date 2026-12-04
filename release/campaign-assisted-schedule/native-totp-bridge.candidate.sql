-- Candidate only. Shared TOTP event identity for existing native previews and
-- assisted scheduling. Keep both scheduling gates closed. Do not install until
-- verified on disposable PostgreSQL with native wrapper fixtures and rollback.
begin;
set local lock_timeout='2s';
do $guard$
begin
 if md5(pg_get_functiondef('public.neo_campaign_operation_browser_v1(text,jsonb)'::regprocedure)) is distinct from '025a797803a06c6f1d6dbcdb2baeffeb'
 or md5(pg_get_functiondef('public.neo_campaign_app_operation_browser_v1(text,jsonb)'::regprocedure)) is distinct from '1f2c9a48fd7037ba47c9b0fbb5f0d337'
 or not exists(select 1 from pg_index i join pg_class c on c.oid=i.indexrelid
  where i.indrelid='neo_private.connect_production_operation_previews'::regclass
  and c.relname='connect_production_operation_totp_once' and i.indisunique and i.indisvalid)
 or not exists(select 1 from neo_private.assisted_schedule_config where singleton and not enabled)
 or not exists(select 1 from neo_private.schedule_delegation_gate where singleton and not enabled)
 then raise exception 'schedule_totp_contract_drift'; end if;
end $guard$;
-- Short lock to make historic backfill and native trigger installation atomic.
lock table neo_private.connect_production_operation_previews in share row exclusive mode;
create table neo_private.campaign_totp_consumption_v1(
 browser_session uuid not null,
 event_epoch bigint not null check(event_epoch>0),
 actor uuid not null,
 source_kind text not null check(source_kind in ('native','assisted')),
 source_id uuid not null,
 primary key(browser_session,event_epoch),
 unique(source_kind,source_id)
);
alter table neo_private.campaign_totp_consumption_v1 enable row level security;
revoke all on neo_private.campaign_totp_consumption_v1 from public,anon,authenticated,service_role,neo_connect_ai_broker;
-- Fail if the old native registry has any ambiguous historical events.
insert into neo_private.campaign_totp_consumption_v1(browser_session,event_epoch,actor,source_kind,source_id)
 select browser_session,confirmed_totp_at,owner_id,'native',id
 from neo_private.connect_production_operation_previews where confirmed_totp_at is not null;
create function neo_private.capture_native_campaign_totp_v1()
 returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if tg_op='UPDATE' and old.confirmed_totp_at is not null then
  if (new.browser_session,new.confirmed_totp_at,new.owner_id,new.id) is distinct from
   (old.browser_session,old.confirmed_totp_at,old.owner_id,old.id)
  then raise exception 'campaign_totp_event_immutable' using errcode='42501';end if;
  return new;
 end if;
 if new.confirmed_totp_at is null then return new;end if;
 insert into neo_private.campaign_totp_consumption_v1(browser_session,event_epoch,actor,source_kind,source_id)
 values(new.browser_session,new.confirmed_totp_at,new.owner_id,'native',new.id);
 return new;
end $$;
revoke all on function neo_private.capture_native_campaign_totp_v1() from public,anon,authenticated,service_role,neo_connect_ai_broker;
create trigger capture_native_campaign_totp_v1 before insert or update of browser_session,confirmed_totp_at,owner_id,id
 on neo_private.connect_production_operation_previews for each row execute function neo_private.capture_native_campaign_totp_v1();
create function neo_private.campaign_consume_totp_event(p_actor uuid,p_session uuid,p_verified_at timestamptz,p_proposal uuid)
 returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare
 claims jsonb:=auth.jwt();
 event_epoch bigint;
 proposal neo_private.assisted_schedule_proposal;
 inserted_id uuid;
begin
 if p_actor is null or p_session is null or p_proposal is null or p_verified_at is null
 or auth.uid() is distinct from p_actor or claims->>'sub' is distinct from p_actor::text
 or claims->>'session_id' is distinct from p_session::text or claims->>'aal' is distinct from 'aal2'
 or claims->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or claims->>'role' is distinct from 'authenticated'
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
 or neo_private.campaign_admin_allowed() is distinct from true then return false;end if;
 if (claims->>'exp')::numeric<=extract(epoch from clock_timestamp()) then return false;end if;
 perform 1 from auth.sessions s where s.id=p_session and s.user_id=p_actor
 and (s.not_after is null or s.not_after>clock_timestamp()) for share;
 if not found then return false;end if;
 perform 1 from neo_private.assisted_schedule_config where singleton and enabled for share;
 if not found then return false;end if;
 select * into proposal from neo_private.assisted_schedule_proposal
 where id=p_proposal and actor=p_actor and session_id=p_session for update;
 if not found or proposal.reviewed_at is null or proposal.armed_at is null
 or proposal.result is not null or proposal.expires_at<=clock_timestamp() then return false;end if;
 select max((entry->>'timestamp')::bigint) into event_epoch
 from jsonb_array_elements(case when jsonb_typeof(claims->'amr')='array' then claims->'amr' else '[]'::jsonb end) entry
 where entry->>'method' in ('totp','mfa/totp') and entry->>'timestamp'~'^[0-9]{1,12}$';
 if event_epoch is null or to_timestamp(event_epoch::double precision) is distinct from p_verified_at
 or event_epoch<=floor(extract(epoch from proposal.armed_at))
 or event_epoch>floor(extract(epoch from clock_timestamp()))
 or event_epoch<floor(extract(epoch from clock_timestamp()))-120 then return false;end if;
 insert into neo_private.campaign_totp_consumption_v1(browser_session,event_epoch,actor,source_kind,source_id)
 values(p_session,event_epoch,p_actor,'assisted',p_proposal)
 on conflict do nothing returning source_id into inserted_id;
 return inserted_id is not null;
end $$;
revoke all on function neo_private.campaign_consume_totp_event(uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role,neo_connect_ai_broker;
commit;
-- Reversal: close both new gates; preserve consumption evidence, never delete it
-- while an event could still be accepted. Review native/assisted records and
-- revoke/remove the helper and trigger only after the acceptance/rollback plan.
