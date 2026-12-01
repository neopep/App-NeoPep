begin;
drop function if exists neo_private.connect_campaign_consume_confirmation(uuid,uuid,text,uuid,uuid,integer,text,text);
-- Preserve the private audit rows. The table can be reviewed independently.
commit;
