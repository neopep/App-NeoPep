begin;
-- Run as the role that installed the dedicated pg_cron job.
select cron.unschedule(jobid) from cron.job where jobname='campaign-wa-prepare-01429' and username=current_user;
drop function if exists neo_private.campaign_wa_prepare_01429();
drop function if exists neo_private.campaign_wa_deadline_notices_01429();
drop function if exists neo_private.campaign_wa_preparation_notices_01429();
commit;
