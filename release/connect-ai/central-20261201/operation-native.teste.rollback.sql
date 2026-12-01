begin;
update neo_private.connect_campaign_operation_gate set enabled=false,media_execution_verified=false where singleton;
drop function if exists public.neo_campaign_operation_browser_v1(text,jsonb);
drop function if exists neo_private.connect_campaign_assert_album_queue(uuid,jsonb,jsonb);
-- Preserve private previews and confirmation audit records.
commit;
-- Commercial operations use the same browser function and private gate.
-- Preserve any native queue entries and use the existing Central cancellation flow.
