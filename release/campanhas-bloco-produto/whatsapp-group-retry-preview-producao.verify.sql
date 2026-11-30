begin;
-- Insert retry preview candidate here.
do $test$
declare actor uuid; conn uuid; jid text; device uuid; parent uuid; ed uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); first_id uuid:=gen_random_uuid(); failed_id uuid:=gen_random_uuid(); tail_id uuid:=gen_random_uuid(); dest text; r jsonb; fp text;
begin
 select c.owner_id,c.connection_id,g.group_jid,w.device_id into actor,conn,jid,device from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 join neo_private.connect_wa_connections w on w.id=c.connection_id where c.enabled limit 1;
 if actor is null then raise exception 'fixture_destination_missing';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 dest:=conn::text||':'||jid;
 parent:=(public.neo_campaign_central_v1('create',jsonb_build_object('title','Fixture retry isolated','request_id',gen_random_uuid(),'destination',dest))->>'campaign_id')::uuid;
 insert into neo_private.campaign_central_publications(id,campaign_id,editor_id,source_id) values(ed,parent,ed,parent);
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint) values(batch,actor,ed,1,now()-interval '1 hour',md5(batch::text));
 insert into neo_private.campaign_wa_rich_messages(id,batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,state,attempts,device_id,receipt_id,sent_at,delivery_ack_at,blocked_reason) values
 (first_id,batch,actor,1,conn,jid,now()-interval '1 hour','text','Fixture already delivered','accepted',1,device,'fixture-receipt',now()-interval '1 hour',now()-interval '59 minutes',null),
 (failed_id,batch,actor,2,conn,jid,now()-interval '1 hour','text','Fixture not transmitted','refused',1,device,null,now()-interval '58 minutes',null,'previous_421'),
 (tail_id,batch,actor,3,conn,jid,now()-interval '1 hour','text','Fixture untouched tail','cancelled',0,null,null,null,null,null);
 insert into neo_private.campaign_wa_rich_audit(message_id,event,device_id,receipt_present) values(failed_id,'refused',device,false);
 r:=public.neo_campaign_wa_retry_preview_v1(batch,dest);
 if r->'eligible' is distinct from 'true'::jsonb or r->'dispatch_allowed' is distinct from 'false'::jsonb or r->>'retry_count' is distinct from '2' or r->>'preserved_delivered_count' is distinct from '1' or r->'messages'->0->>'id' is distinct from failed_id::text then raise exception 'valid_retry_preview_failed: %',r->>'reason';end if;
 fp:=r->>'fingerprint';
 update neo_private.campaign_wa_rich_messages set state='uncertain',blocked_reason=null where id=failed_id;
 if public.neo_campaign_wa_retry_preview_v1(batch,dest)->>'reason' is distinct from 'no_proven_unsent_failure' then raise exception 'uncertain_allowed';end if;
 update neo_private.campaign_wa_rich_messages set state='refused',blocked_reason='previous_421' where id=failed_id;
 update neo_private.campaign_wa_rich_messages set delivery_ack_at=null where id=first_id;
 if public.neo_campaign_wa_retry_preview_v1(batch,dest)->>'reason' is distinct from 'ambiguous_or_incomplete_group' then raise exception 'unconfirmed_prefix_allowed';end if;
 update neo_private.campaign_wa_rich_messages set delivery_ack_at=now()-interval '59 minutes' where id=first_id;
 update neo_private.campaign_wa_rich_messages set attempts=1 where id=tail_id;
 if public.neo_campaign_wa_retry_preview_v1(batch,dest)->>'reason' is distinct from 'ambiguous_or_incomplete_group' then raise exception 'attempted_tail_allowed';end if;
 update neo_private.campaign_wa_rich_messages set attempts=0 where id=tail_id;
 update neo_private.campaign_central_groups set paused_at=now() where campaign_id=parent;
 if public.neo_campaign_wa_retry_preview_v1(batch,dest)->>'reason' is distinct from 'campaign_paused_or_cancelled' then raise exception 'paused_allowed';end if;
 update neo_private.campaign_central_groups set paused_at=null where campaign_id=parent;
 if public.neo_campaign_wa_retry_preview_v1(batch,dest)->>'fingerprint' is distinct from fp then raise exception 'retry_fingerprint_changed';end if;
 if (select count(*) from neo_private.campaign_wa_rich_batches where editor_id=ed)<>1 then raise exception 'unexpected_retry_batch';end if;
end $test$;
rollback;
select true as retry_preview_fixture_passed;
