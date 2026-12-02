begin;
-- Preserve native batches, completed results and confirmation audit history.
update neo_private.connect_production_operation_gate
 set enabled=false,media_execution_verified=false where singleton;
update neo_private.connect_production_operation_previews
 set expires_at=least(expires_at,clock_timestamp()) where result is null;
drop function public.neo_campaign_operation_browser_v1(text,jsonb);
drop function neo_private.connect_production_operation_assert_album_queue(uuid,jsonb,jsonb);
commit;
