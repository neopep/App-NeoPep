begin;
-- Unschedule the dedicated campaign-wa-prepare-01429 job before running this rollback.
drop function if exists neo_private.campaign_wa_prepare_01429();
commit;
