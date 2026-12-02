-- Disable the private broker entry point while preserving tickets and evidence.
-- Shut the HTTP and Worker gates first if this candidate is ever installed.
begin;
update neo_private.connect_ai_environment set media_enabled=false,media_originals_enabled=false
 where project_ref='cpslafpzjtbpmoxxysaa';
revoke execute on function neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)
 from neo_connect_ai_broker;
commit;
