-- Read-only native operation baseline, Production only.
-- Codex reference 47eb809d2d3b7b695b1990550b7fc00cfd6df2e9.
-- These are observed native contracts, not authorization to publish or migrate.
-- Every row must be 'matches'; drift requires manual review, not an updated hash blindly.
BEGIN READ ONLY;
WITH expected(signature,expected_md5) AS (VALUES
 ('public.neo_campaign_central_v1(text,jsonb)','c41b803181c6863f83940268cc4ea3b2'),
 ('neo_private.campaign_app_central(text,jsonb)','0e54e74c88dc959f9dcd7cd1d6fd5edc'),
 ('public.neo_campaign_dispatch_admin_v1(text,jsonb)','bfa4c4f1e4a45271bc103046885e8810'),
 ('public.neo_campaign_wa_sync(text,uuid,jsonb)','5b8d30ed3c6abac998369ded9598dc0e'),
 ('public.neo_campaign_weekly_v1(text,jsonb)','65f4b0c46db61d1abf357dabd36ba25c'),
 ('public.neo_campaign_wa_schedule_with_deadline_v1(text,jsonb,integer)','62231e767e9150fbd290e38dcae77a34'),
 ('public.neo_campaign_wa_retry_preview_v1(uuid,text)','9a8c5da8f21b6ddf55ce1ff92d9ed782'),
 ('neo_private.campaign_wa_group_retry_action(text,jsonb)','20db92c288124fac20e447a23f1a0e69'),
 ('neo_private.campaign_wa_sync_catalog(uuid)','29b209682928125ec21cc7f51d9df333'),
 ('neo_private.campaign_wall_time(text,text)','4b1647287b3c2123636cf755033d9e8c'),
 ('neo_private.campaign_popup_blocks(uuid,jsonb)','e0ff3ab64448522a2c5e57f2ce3ed1c2'),
 ('neo_private.campaign_app_settings_valid(jsonb)','7543bdf2aee749b309e6feb761cda6fd'),
 ('public.neo_campaign_app_report_014(text,jsonb)','0306289e54a0913820eda2660e2c885f')
), actual AS (
 SELECT signature,expected_md5,md5(pg_get_functiondef(to_regprocedure(signature))) AS actual_md5 FROM expected
)
SELECT signature,expected_md5,actual_md5,
 CASE WHEN actual_md5=expected_md5 THEN 'matches' WHEN actual_md5 IS NULL THEN 'missing' ELSE 'drift' END AS status
FROM actual ORDER BY signature;
ROLLBACK;
