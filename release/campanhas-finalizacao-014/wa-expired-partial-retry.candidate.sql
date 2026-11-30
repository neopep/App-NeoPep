-- Etapa 014.30: extend the existing confirmed per-group retry to an expired, provably unsent suffix.
-- Original messages remain frozen by the deadline so the existing dispatcher can revalidate the fingerprint.
-- Do not apply until the regression matrix and rollback have passed.
do $patch$
declare
 d text:=pg_get_functiondef('public.neo_campaign_wa_retry_preview_v1(uuid,text)'::regprocedure);
 a text:='tail_count integer; sent_prefix integer; plan jsonb; media jsonb;';
 b text:=$old$ if not found then return jsonb_build_object('eligible',false,'reason','no_proven_unsent_failure');end if;$old$;
 c text:=$old$ or (m.sequence>failed.sequence and (m.state<>'cancelled' or m.attempts<>0 or m.receipt_id is not null or m.server_ack_at is not null or m.delivery_ack_at is not null or m.send_error_at is not null))))$old$;
 replacement text:=$new$ if not found then
  select * into failed from neo_private.campaign_wa_rich_messages m
   where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid
     and m.state='waiting' and m.attempts=0
     and neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at)
   order by m.sequence limit 1;
  if not found or not exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid
      and m.sequence<failed.sequence and m.state='accepted' and m.delivery_ack_at is not null)
  then return jsonb_build_object('eligible',false,'reason','no_proven_unsent_failure');end if;
  expired_tail:=true;
  if exists(select 1 from neo_private.campaign_wa_rich_messages m
    where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence
      and (m.owner_id is distinct from actor or m.state<>'waiting' or m.attempts<>0
      or m.receipt_id is not null or m.server_ack_at is not null or m.delivery_ack_at is not null
      or m.send_error_at is not null or m.sent_at is not null or m.lease_until is not null
      or m.fence is not null or m.device_id is not null
      or not neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at)
      or exists(select 1 from neo_private.campaign_wa_rich_audit au
        where au.message_id=m.id and (au.event in ('started','accepted','uncertain') or au.receipt_present is true))))
  then return jsonb_build_object('eligible',false,'reason','ambiguous_or_incomplete_group');end if;
 end if;$new$;
begin
 if md5(d) not in ('f744841a37c98f61e43f29974a6d1ecc','e46400ab629a2e174763e81c6ef7b57f') then
  raise exception 'campaign_01430_retry_contract_changed';
 end if;
 if length(d)-length(replace(d,a,''))<>length(a)
 or length(d)-length(replace(d,b,''))<>length(b)
 or length(d)-length(replace(d,c,''))<>length(c)
 then raise exception 'campaign_01430_retry_anchor_changed';end if;
 execute replace(replace(replace(d,a,a||' expired_tail boolean:=false;'),b,replacement),c,
 replace(c,'or (m.sequence>failed.sequence','or (not expired_tail and m.sequence>failed.sequence'));
end $patch$;
