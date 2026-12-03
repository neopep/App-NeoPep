-- Apply after retained-media-protection, before opening the retained copy gate.
begin;
set local lock_timeout='5s';
lock table storage.objects in share row exclusive mode;
do $$
begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
  or exists(select 1 from neo_private.connect_ai_environment where retained_copy_enabled)
 then raise exception 'copy_retained_protection_environment' using errcode='55000';end if;
end;
$$;

create function neo_private.connect_ai_guard_retained_object()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from neo_private.connect_ai_retained_media_pins p where p.object_id=old.id)
 then raise exception 'copy_retained_object_immutable' using errcode='55000';end if;
 return new;
end;
$$;
revoke all on function neo_private.connect_ai_guard_retained_object() from public,anon,authenticated;
create trigger connect_ai_guard_retained_object
 before update on storage.objects
 for each row
 when (old.id is distinct from new.id or old.bucket_id is distinct from new.bucket_id
    or old.name is distinct from new.name or old.version is distinct from new.version
    or old.metadata is distinct from new.metadata)
 execute function neo_private.connect_ai_guard_retained_object();
commit;
