-- Run only after the private review prerequisite grants and signed-in flows are approved.
begin;
grant execute on function neo_review_private.submit_json(text,jsonb),neo_review_private.read_json(uuid) to authenticated;
grant execute on function public.neo_private_review_submit_json(text,jsonb),public.neo_private_review_read_json(uuid) to authenticated;
commit;
