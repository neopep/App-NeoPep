begin;
create table neo_private.connect_campaign_operation_confirmations (
 id uuid primary key,
 owner_id uuid not null,
 environment text not null check (environment in ('test','production')),
 campaign_id uuid not null,
 publication_id uuid not null,
 revision integer not null check (revision > 0),
 action text not null check (action in ('publish','schedule','replace_schedule','cancel','recurrence','pause','resume','retry')),
 fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
 confirmed_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 check (expires_at > confirmed_at and expires_at <= confirmed_at + interval '10 minutes')
);
create unique index connect_campaign_operation_consumed_once
 on neo_private.connect_campaign_operation_confirmations(owner_id,environment,campaign_id,publication_id,revision,action,fingerprint)
 where consumed_at is not null;
alter table neo_private.connect_campaign_operation_confirmations enable row level security;
revoke all on neo_private.connect_campaign_operation_confirmations from public, anon, authenticated;

-- Invoke only from a trusted native wrapper in the same transaction as its mutation.
-- The wrapper must lock and re-read native state and compute the current fingerprint.
create function neo_private.connect_campaign_consume_confirmation(
 p_id uuid, p_owner uuid, p_environment text, p_campaign uuid, p_publication uuid,
 p_revision integer, p_action text, p_fingerprint text
) returns boolean language sql volatile set search_path=pg_catalog as $$
 with consumed as (
  update neo_private.connect_campaign_operation_confirmations
   set consumed_at=clock_timestamp()
   where id=p_id and owner_id=p_owner and environment=p_environment
    and campaign_id=p_campaign and publication_id=p_publication and revision=p_revision
    and action=p_action and fingerprint=p_fingerprint
    and consumed_at is null and expires_at>clock_timestamp()
   returning 1
 )
 select exists(select 1 from consumed)
$$;
revoke all on function neo_private.connect_campaign_consume_confirmation(
 uuid,uuid,text,uuid,uuid,integer,text,text
) from public,anon,authenticated;
commit;
