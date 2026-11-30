do $test$
declare e jsonb:='{}';t timestamptz:='2026-11-30 00:00:00+00';
begin
 e:=neo_private.campaign_album_child_evidence_01433(e,0,'delivery_ack',null,t);
 if neo_private.campaign_album_evidence_complete_01433(e,2,'delivery_ack_at') then raise exception 'false complete';end if;
 e:=neo_private.campaign_album_child_evidence_01433(e,1,'send_error','421',t);
 if neo_private.campaign_album_evidence_complete_01433(e,2,'server_ack_at') then raise exception 'error counted as ack';end if;
 e:=neo_private.campaign_album_child_evidence_01433(e,1,'server_ack',null,t);
 if not neo_private.campaign_album_evidence_complete_01433(e,2,'server_ack_at') or neo_private.campaign_album_evidence_complete_01433(e,2,'delivery_ack_at') then raise exception 'server ack incorrectly counted';end if;
 e:=neo_private.campaign_album_child_evidence_01433(e,1,'delivery_ack',null,t);
 if not neo_private.campaign_album_evidence_complete_01433(e,2,'delivery_ack_at') then raise exception 'missing complete';end if;
 if e is distinct from neo_private.campaign_album_child_evidence_01433(e,1,'delivery_ack',null,t+interval '1 hour') then raise exception 'not idempotent';end if;
 if e is distinct from neo_private.campaign_album_child_evidence_01433(e,0,'send_error','421',t+interval '1 hour') then raise exception 'delivery downgraded';end if;
end $test$;
select 'album evidence tests passed' as result;
