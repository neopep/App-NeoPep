begin;
-- Insert candidate SQL here.
do $test$
declare actor uuid; conn uuid; jid text; dev uuid; b uuid:=gen_random_uuid(); mid uuid:=gen_random_uuid(); cmd uuid:=gen_random_uuid(); nid uuid; n jsonb; claims jsonb;
begin
 select c.owner_id,c.connection_id,g.group_jid,w.device_id into actor,conn,jid,dev from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 join neo_private.connect_wa_connections w on w.id=c.connection_id where c.enabled limit 1;
 if actor is null then raise exception 'fixture_admin_missing';end if;
 claims:=jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1');
 perform set_config('request.jwt.claim.sub',actor::text,true);perform set_config('request.jwt.claims',claims::text,true);
 update neo_private.connect_config set paused=false;
 update neo_private.connect_wa_connections set status='connected',last_seen_at=now() where id=conn;
 update neo_private.connect_devices set last_seen=now(),state='approved' where id=dev;
 insert into neo_private.campaign_dispatch_presence(device_id,connection_id,bridge_version,session_ready,seen_at) values(dev,conn,'wa-text-v1',true,now()) on conflict(device_id) do update set connection_id=excluded.connection_id,bridge_version=excluded.bridge_version,session_ready=true,seen_at=now();
 perform neo_private.campaign_admin_notice_sweep(actor);
 if exists(select 1 from neo_private.campaign_admin_notices where owner_id=actor) then raise exception 'historical_replay';end if;
 update neo_private.campaign_dispatch_presence set session_ready=false where connection_id=conn and device_id=dev;
 perform neo_private.campaign_admin_notice_sweep(actor);perform neo_private.campaign_admin_notice_sweep(actor);
 if (select count(*) from neo_private.campaign_admin_notices where owner_id=actor and kind='connect_offline')<>1 then raise exception 'offline_dedup_failed';end if;
 update neo_private.campaign_dispatch_presence set session_ready=true where connection_id=conn and device_id=dev;
 perform neo_private.campaign_admin_notice_sweep(actor);
 if (select count(*) from neo_private.campaign_admin_notices where owner_id=actor and kind='connect_recovered')<>1 then raise exception 'recovered_missing';end if;
 insert into neo_private.campaign_wa_rich_batches(id,owner_id,editor_id,revision,due_at,fingerprint) values(b,actor,gen_random_uuid(),1,now(),md5(b::text));
 insert into neo_private.campaign_wa_rich_messages(id,batch_id,owner_id,sequence,connection_id,group_jid,due_at,kind,body,state,attempts,device_id,blocked_reason,sent_at) values(mid,b,actor,1,conn,jid,now(),'text','Fixture aviso','refused',1,dev,'previous_421',now());
 perform neo_private.campaign_admin_notice_sweep(actor);perform neo_private.campaign_admin_notice_sweep(actor);
 if (select count(*) from neo_private.campaign_admin_notices where owner_id=actor and kind='group_failed')<>1 or exists(select 1 from neo_private.campaign_admin_notices where owner_id=actor and kind='group_completed') then raise exception 'group_failure_or_dedup_failed';end if;
 update neo_private.campaign_wa_rich_messages set state='accepted',blocked_reason=null,receipt_id='fixture',delivery_ack_at=now() where id=mid;
 perform neo_private.campaign_admin_notice_sweep(actor);
 if (select count(*) from neo_private.campaign_admin_notices where owner_id=actor and kind='group_completed')<>1 then raise exception 'group_completion_missing';end if;
 insert into neo_private.connect_wa_reconnect_requests(id,owner_id,device_id,connection_id,created_at,expires_at,state,finished_at,result,command)
 values(cmd,actor,dev,conn,now(),now()+interval '1 minute','failed',now(),'local_error','reconnect');
 perform neo_private.campaign_admin_notice_sweep(actor);
 if (select count(*) from neo_private.campaign_admin_notices where owner_id=actor and kind='reconnect_failed')<>1 then raise exception 'reconnect_failure_missing';end if;
 n:=public.neo_campaign_central_v1('admin_notices','{}'::jsonb);
 if (n->>'unread')::int<>5 then raise exception 'notice_count_wrong: %',n->>'unread';end if;
 nid:=(n->'items'->0->>'id')::uuid;
 perform public.neo_campaign_central_v1('admin_notice_read',jsonb_build_object('notice_id',nid));
 if (public.neo_campaign_central_v1('admin_notices','{}'::jsonb)->>'unread')::int<>4 then raise exception 'notice_read_failed';end if;
 begin perform public.neo_campaign_admin_push_claim_v1();raise exception 'admin_claim_allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
 if public.neo_campaign_admin_push_claim_v1() is distinct from '[]'::jsonb then raise exception 'disabled_push_claimed';end if;
 perform set_config('request.jwt.claims',claims::text,true);
end $test$;
select md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) as central_hash,true as admin_notices_fixture_passed;
rollback;
