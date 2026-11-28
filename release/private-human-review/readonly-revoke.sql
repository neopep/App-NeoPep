-- Disable read-only private review access; retain session guards and data.
begin;
revoke execute on function public.neo_private_review_status(),public.neo_private_review_register(uuid),public.neo_private_review_history(uuid,bigint) from authenticated;
revoke execute on function neo_review_private.audit_status(),neo_review_private.audit_register(uuid),neo_review_private.audit_history(uuid,bigint) from authenticated;
commit;
