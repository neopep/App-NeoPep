begin;
drop function neo_private.assisted_schedule(text,jsonb,text,uuid,timestamptz);
drop table neo_private.assisted_schedule_proposal;
commit;
