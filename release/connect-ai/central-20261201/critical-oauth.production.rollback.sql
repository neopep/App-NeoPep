-- Disable the Worker and browser gates before running. Preserve registered grants.
begin;
set local lock_timeout='5s';
update neo_private.connect_ai_environment set
 critical_manage_enabled=false,critical_publish_enabled=false,critical_control_enabled=false
 where project_ref='cpslafpzjtbpmoxxysaa';
drop function if exists public.neo_connect_ai_register_critical_v1(text,text,text[]);
-- The validator, widened check and closed columns remain to preserve historical rows.
commit;
