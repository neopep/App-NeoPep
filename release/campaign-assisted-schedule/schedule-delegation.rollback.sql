begin;
drop function neo_private.schedule_delegation_control(text,uuid,uuid,jsonb);
drop function neo_private.consume_delegated_schedule(uuid,jsonb);
drop table neo_private.schedule_delegation_review,neo_private.schedule_delegation,neo_private.schedule_delegation_gate;
commit;
