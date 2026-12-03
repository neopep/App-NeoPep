begin;

create table neo_private.campaign_creation_origin (
  channel text not null check (channel in ('app','whatsapp')),
  entity_kind text not null check (entity_kind in ('campaign','publication')),
  entity_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (channel, entity_kind, entity_id)
);

alter table neo_private.campaign_creation_origin enable row level security;
revoke all on neo_private.campaign_creation_origin from public, anon, authenticated, service_role;

-- Invoke in the same transaction as a successful *new* AI creation, after
-- native authorization. Never invoke from edit, import or duplicate-by-human.
create function neo_private.record_campaign_ai_creation(
  p_channel text, p_entity_kind text, p_entity_id uuid
) returns void language sql security invoker set search_path = pg_catalog as $$
  insert into neo_private.campaign_creation_origin(channel, entity_kind, entity_id)
  values (p_channel, p_entity_kind, p_entity_id)
  on conflict (channel, entity_kind, entity_id) do nothing;
$$;

revoke all on function neo_private.record_campaign_ai_creation(text,text,uuid)
  from public, anon, authenticated, service_role;

commit;
