-- Install after copy-retained. No Storage object deletion or changes to bucket policies.
begin;
set local lock_timeout='5s';
do $$
begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
  or exists(select 1 from neo_private.connect_ai_environment where retained_copy_enabled)
 then raise exception 'copy_retained_protection_environment' using errcode='55000';end if;
end;
$$;
create table neo_private.connect_ai_retained_media_pins (
 owner_id uuid not null,
 request_id uuid not null,
 object_id uuid not null references storage.objects(id) on delete restrict,
 primary key(owner_id,request_id,object_id),
 foreign key(owner_id,request_id) references neo_private.connect_ai_retained_copies(owner_id,request_id) on delete restrict
);
create index connect_ai_retained_media_pins_object_idx on neo_private.connect_ai_retained_media_pins(object_id);
alter table neo_private.connect_ai_retained_media_pins enable row level security;
revoke all on neo_private.connect_ai_retained_media_pins from public,anon,authenticated;

create function neo_private.connect_ai_pin_retained_media()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 entry jsonb;
 object_key uuid;
begin
 if new.result is null or old.result is not null then return new;end if;
 if jsonb_typeof(new.plan#>'{public,media}') is distinct from 'array'
 then raise exception 'copy_retained_media_plan_invalid' using errcode='55000';end if;
 for entry in select value from jsonb_array_elements(new.plan#>'{public,media}') loop
  select o.id into object_key
  from neo_private.connect_ai_media_tickets t
  join storage.objects o on o.version::text=t.storage_version
   and o.bucket_id=case t.mime when 'image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end
   and o.name=new.owner_id::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
  where t.id=(entry#>>'{destination,requestId}')::uuid
   and t.owner_id=new.owner_id and t.connection_id=new.connection_id and t.campaign_id=new.campaign_id
   and t.channel=new.channel and t.publication_id=(entry#>>'{destination,publicationId}')::uuid
   and t.block_id=(entry#>>'{destination,blockId}')::uuid and t.revision=0 and t.state='stored'
   and t.sha256 ~ '^[0-9a-f]{64}$'
   and o.metadata->>'mimetype'=t.mime and o.metadata->>'size'=t.size_bytes::text
  for share of o,t;
  if not found then raise exception 'copy_retained_object_unavailable' using errcode='55000';end if;
  insert into neo_private.connect_ai_retained_media_pins(owner_id,request_id,object_id)
  values(new.owner_id,new.request_id,object_key) on conflict do nothing;
 end loop;
 return new;
end;
$$;
revoke all on function neo_private.connect_ai_pin_retained_media() from public,anon,authenticated;

-- Refuse silent gaps if this protection is installed after rich copies have run.
lock table neo_private.connect_ai_retained_copies in share row exclusive mode;
do $$
begin
 if exists(select 1 from neo_private.connect_ai_retained_copies where result is not null
  and coalesce(jsonb_array_length(plan#>'{public,media}'),0)>0)
 then raise exception 'copy_retained_backfill_required' using errcode='55000';end if;
end;
$$;
create trigger connect_ai_pin_retained_media
 after update of result on neo_private.connect_ai_retained_copies
 for each row execute function neo_private.connect_ai_pin_retained_media();
commit;
