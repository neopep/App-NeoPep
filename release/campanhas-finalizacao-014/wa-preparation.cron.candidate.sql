-- Apply in the same database and as the same role as the preparation migration.
-- Requires pg_cron. Installation and activation are separate transactions.
begin;
do $$
declare job_id bigint;
begin
 if to_regprocedure('neo_private.campaign_wa_prepare_01429()') is null
 or to_regprocedure('neo_private.campaign_wa_deadline_notices_01429()') is null
 or to_regprocedure('neo_private.campaign_wa_preparation_notices_01429()') is null then
  raise exception 'campaign_wa_01429_preparation_missing';
 end if;
 if exists(select 1 from cron.job where jobname='campaign-wa-prepare-01429') then
  raise exception 'campaign_wa_01429_job_already_exists';
 end if;
 job_id:=cron.schedule('campaign-wa-prepare-01429','* * * * *',
  'select neo_private.campaign_wa_prepare_01429(); select neo_private.campaign_wa_deadline_notices_01429(); select neo_private.campaign_wa_preparation_notices_01429()');
 perform cron.alter_job(job_id,active:=false);
end;
$$;
commit;
