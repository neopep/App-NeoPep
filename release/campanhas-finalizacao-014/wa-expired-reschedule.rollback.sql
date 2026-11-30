begin;
-- Restore the original Central contract before rolling back wa-deadline.
do $$
declare
 definition text:=pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure);
 anchor constant text:='and b.cancelled_at is null and (b.due_at>now() or neo_private.campaign_wa_deadline_reached_01429(b.id,b.due_at)) and b.revision<private_latest.revision for update of b;';
 replacement constant text:='and b.cancelled_at is null and b.due_at>now() and b.revision<private_latest.revision for update of b;';
begin
 if md5(replace(definition,anchor,replacement)) not in ('db40152c7a3b2a77d5cedf0aa5842592','c6448923b0da8858c5252d9b506548d8')
 or length(definition)-length(replace(definition,anchor,''))<>length(anchor)
 then raise exception 'campaign_expired_reschedule_contract_changed'; end if;
 execute replace(definition,anchor,replacement);
end;
$$;
notify pgrst,'reload schema';
commit;
