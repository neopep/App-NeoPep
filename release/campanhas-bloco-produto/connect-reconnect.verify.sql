-- Teste only, synthetic data, reverted transaction.
begin;
do $test$
declare actor uuid; device uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); link uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); secret text:=repeat('a',64); r jsonb; claimed jsonb; payload jsonb;
begin
 select user_id into actor from neo_private.admin_members order by user_id limit 1;
 if actor is null then raise exception 'no_admin_fixture';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1')::text,true);
 insert into neo_private.connect_devices(id,owner_id,label,secret_hash,state) values(device,actor,'fixture reconnect',sha256(convert_to(secret,'UTF8')),'approved'),(other,actor,'fixture other',sha256(convert_to(secret,'UTF8')),'approved');
 insert into neo_private.connect_wa_connections(id,owner_id,device_id,label,status) values(link,actor,device,'fixture','disconnected');
 payload:=jsonb_build_object('id',device,'request_id',req);
 r:=public.neo_connect_admin('wa_reconnect_request',payload);
 if r->>'id' is distinct from req::text or r->>'state' is distinct from 'queued' or public.neo_connect_admin('wa_reconnect_request',payload) is distinct from r then raise exception 'request_failed';end if;
 if public.neo_connect_admin('wa_reconnect_request',payload||jsonb_build_object('request_id',gen_random_uuid())) is distinct from r then raise exception 'dedup_failed';end if;
 if public.neo_connect_device('wa_reconnect_claim',other,secret,jsonb_build_object('connection_id',link)) is not null then raise exception 'wrong_device_claimed';end if;
 begin
  perform public.neo_connect_device('wa_reconnect_claim',device,repeat('b',64),jsonb_build_object('connection_id',link));
  raise exception 'wrong_secret_allowed';
 exception when insufficient_privilege then null;end;
 claimed:=public.neo_connect_device('wa_reconnect_claim',device,secret,jsonb_build_object('connection_id',link));
 if claimed->>'id' is distinct from req::text or claimed->>'fence' is null then raise exception 'claim_failed';end if;
 if public.neo_connect_device('wa_reconnect_claim',device,secret,jsonb_build_object('connection_id',link)) is not null then raise exception 'double_claim';end if;
 payload:=jsonb_build_object('id',req,'connection_id',link,'fence',claimed->>'fence','result','connected');
 if public.neo_connect_device('wa_reconnect_finish',device,secret,payload)->'ok' is distinct from 'false'::jsonb then raise exception 'false_success';end if;
 begin
  perform public.neo_connect_device('wa_reconnect_finish',device,secret,payload||jsonb_build_object('fence',gen_random_uuid()));
  raise exception 'wrong_fence_allowed';
 exception when insufficient_privilege then null;end;
 update neo_private.connect_wa_connections set status='connected',last_seen_at=clock_timestamp() where id=link;
 r:=public.neo_connect_device('wa_reconnect_finish',device,secret,payload);
 if r->'ok' is distinct from 'true'::jsonb or public.neo_connect_device('wa_reconnect_finish',device,secret,payload) is distinct from r then raise exception 'finish_failed';end if;
 if not exists(select 1 from jsonb_array_elements(public.neo_connect_admin('wa_reconnect_status','{}')) a where a->>'id'=req::text and a->>'state'='connected') then raise exception 'status_failed';end if;
 update neo_private.connect_wa_reconnect_requests set created_at=clock_timestamp()-interval '1 minute' where id=req;
 req:=gen_random_uuid();
 perform public.neo_connect_admin('wa_reconnect_request',jsonb_build_object('id',device,'request_id',req));
 update neo_private.connect_wa_reconnect_requests set expires_at=clock_timestamp()-interval '1 second' where id=req;
 if public.neo_connect_device('wa_reconnect_claim',device,secret,jsonb_build_object('connection_id',link)) is not null then raise exception 'expired_claimed';end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 perform set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}',true);
 begin
  perform public.neo_connect_admin('wa_reconnect_status','{}');
  raise exception 'non_admin_allowed';
 exception when insufficient_privilege then null;end;
end
$test$;
rollback;
select 'reconnect_request_claim_confirmation_expiration_permissions' as test,true as passed;
