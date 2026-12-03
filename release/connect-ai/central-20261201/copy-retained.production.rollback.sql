begin;
set local lock_timeout='5s';
update neo_private.connect_ai_environment set retained_copy_enabled=false where project_ref='cpslafpzjtbpmoxxysaa';
drop function if exists public.neo_connect_ai_retained_copy_v1(uuid,text,jsonb);
drop function if exists neo_private.connect_ai_retained_copy_orphans_v1(uuid,uuid);
-- Keep reservation records and media. A rollback can leave resumable drafts.
commit;
