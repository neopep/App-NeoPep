begin;
update neo_private.connect_campaign_operation_gate set enabled=false where singleton;
drop function if exists public.neo_campaign_operation_browser_v1(text,jsonb);
-- Preserve private previews and confirmation audit records.
commit;
