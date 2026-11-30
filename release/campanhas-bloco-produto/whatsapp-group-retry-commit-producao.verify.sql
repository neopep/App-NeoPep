begin;
-- Insert retry commit candidate here.
-- Readiness only simulated within reverted transaction. Actual destination authorization retained.
create or replace function neo_private.campaign_wa_official_ready(actor uuid,connection uuid,jid text) returns boolean language sql stable set search_path to 'pg_catalog' as $fixture$ select neo_private.campaign_wa_official_allowed(actor,connection,jid) $fixture$;
do $test$
declare actor uuid; conn uuid; jid text; device uuid; parent uuid; ed uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); first_id uuid:=gen_random_uuid(); failed_id uuid:=gen_random_uuid(); tail_id uuid:=gen_random_uuid(); dest text; r jsonb; fp text; retry_id uuid:=gen_random_uuid(); args jsonb;
begin
 select c.owner_id,c.connection_id,g.group_jid,w.device_id into actor,conn,jid,device from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 join neo_private.connect_wa_connections w on w.id=c.connection_id where c.enabled limit 1;
 if actor is null then raise exception 'fixture_destination_missing';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 dest:=conn::text||':'||jid;
 parent:=(public.neo_campaign_central_v1('create',jsonb_build_object('title','Fixture retry isolated','request_id',gen_random_uuid(),'destination',dest))->>'campaign_id')::uuid;
 perform public.neo_campaign_central_v1('save',jsonb_build_object('campaign_id',parent,'publication_id',ed,'request_id',gen_random_uuid(),'revision',0,'draft',jsonb_build_object('title','Fixture retry isolated','groups',jsonb_build_array(dest),'blocks',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type','text','text','Fixture not transmitted')),'timezone','America/Sao_Paulo','planned_local','','audience','all')));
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

 args:=jsonb_build_object('campaign_id',parent,'publication_id',ed,'batch_id',batch,'destination',dest);
 r:=public.neo_campaign_central_v1('retry_preview',args);
 if r->'dispatch_allowed' is distinct from 'true'::jsonb then raise exception 'retry_central_preview_failed';end if;
 begin
  perform public.neo_campaign_central_v1('retry_commit',args||jsonb_build_object('request_id',retry_id,'fingerprint',fp,'confirmed',false));
  raise exception 'retry_without_confirmation';
 exception when insufficient_privilege then null;end;
 begin
  perform public.neo_campaign_central_v1('retry_commit',args||jsonb_build_object('request_id',retry_id,'fingerprint',repeat('0',64),'confirmed',true));
  raise exception 'retry_wrong_fingerprint';
 exception when sqlstate '40001' then null;end;
 r:=public.neo_campaign_central_v1('retry_commit',args||jsonb_build_object('request_id',retry_id,'fingerprint',fp,'confirmed',true));
 if r->>'batch_id' is distinct from retry_id::text or r->>'message_count' is distinct from '2' then raise exception 'retry_commit_failed: %',r;end if;
 if (select count(*) from neo_private.campaign_wa_rich_messages where batch_id=retry_id and state='waiting' and attempts=0)<>2
 or (select array_agg(body order by sequence) from neo_private.campaign_wa_rich_messages where batch_id=retry_id) is distinct from array['Fixture not transmitted','Fixture untouched tail']
 or not exists(select 1 from neo_private.campaign_wa_rich_messages where id=first_id and state='accepted' and delivery_ack_at is not null)
 then raise exception 'retry_queue_content_wrong';end if;
 if public.neo_campaign_central_v1('retry_commit',args||jsonb_build_object('request_id',gen_random_uuid(),'fingerprint',fp,'confirmed',true))->>'batch_id' is distinct from retry_id::text then raise exception 'retry_not_idempotent';end if;
 if public.neo_campaign_central_v1('retry_preview',args)->>'reason' is distinct from 'retry_already_attempted' then raise exception 'repeat_retry_allowed';end if;
 if not neo_private.campaign_product_wa_recheck_v1(retry_id) then raise exception 'retry_recheck_failed';end if;
 update neo_private.campaign_wa_rich_messages set state='uncertain',blocked_reason=null where id=failed_id;
 if neo_private.campaign_product_wa_recheck_v1(retry_id) then raise exception 'retry_recheck_ignored_uncertain';end if;
 update neo_private.campaign_wa_rich_messages set state='refused',blocked_reason='previous_421' where id=failed_id;
 if not neo_private.campaign_product_wa_recheck_v1(retry_id) then raise exception 'retry_recheck_restore_failed';end if;
 r:=public.neo_campaign_central_v1('get',jsonb_build_object('campaign_id',parent));
 if not exists(select 1 from jsonb_array_elements(r->'publications') p cross join lateral jsonb_array_elements(p->'batches') b where b->>'id'=retry_id::text and b->>'retry_of'=batch::text and b->'group_results'->0->>'destination'=dest) then raise exception 'retry_history_missing';end if;
 set constraints all immediate;
end $test$;
rollback;
select true as retry_commit_fixture_passed;
