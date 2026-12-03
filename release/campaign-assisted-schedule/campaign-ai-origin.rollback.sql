begin;
drop function neo_private.campaign_admin_creation_origin(text,text,uuid);
drop function neo_private.record_campaign_ai_creation(text,text,uuid);
drop table neo_private.campaign_creation_origin;
commit;
