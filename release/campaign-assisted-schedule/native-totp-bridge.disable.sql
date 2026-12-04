-- Operational rollback preserves the joint event ledger and native trigger.
begin;
update neo_private.assisted_schedule_config set enabled=false where singleton;
update neo_private.schedule_delegation_gate set enabled=false where singleton;
commit;
