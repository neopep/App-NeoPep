-- Emergency suspension of JSON and opinion endpoints only.
-- Does not delete data, alter retention, or change the reviewer.
revoke execute on function
 public.neo_private_review_submit_json(text,jsonb),
 public.neo_private_review_read_json(uuid),
 public.neo_private_review_opinion(uuid,bigint,text,text,text,bigint),
 neo_review_private.submit_json(text,jsonb),
 neo_review_private.read_json(uuid),
 neo_review_private.submit_opinion(uuid,bigint,text,text,text,bigint)
 from public,anon,authenticated,service_role;
