-- Leave the native drafts, ticket bindings and replay receipts available for audit.
begin;
revoke execute on function public.neo_connect_ai_jpeg_draft_v1(uuid,jsonb) from authenticated;
commit;
