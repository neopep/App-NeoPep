-- Roll back this candidate without touching the native App gate or native receipts.
begin;
set local lock_timeout = '5s';
drop function if exists public.neo_campaign_app_operation_browser_v1(text,jsonb);
drop table if exists neo_private.connect_production_app_operation_gate;
-- Keep shared approval records and consumed TOTP events for audit and replay protection.
commit;
