-- Candidate rollback. Preserve native drafts and replay receipts.
begin;
update neo_private.connect_ai_environment set app_rich_drafts_enabled=false,copy_rich_enabled=false
 where project_ref='cpslafpzjtbpmoxxysaa';
revoke execute on function public.neo_connect_ai_app_rich_draft_v1(uuid,text,jsonb) from authenticated;
revoke execute on function public.neo_connect_ai_copy_rich_v1(uuid,jsonb) from authenticated;
commit;
