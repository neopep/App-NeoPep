begin;
-- Insert candidate notices SQL here.
do $test$
declare a uuid; n uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); job uuid; result jsonb;
begin
 select owner_id into a from neo_private.campaign_wa_official_config where singleton and enabled;
 insert into neo_private.push_devices(id,user_id,endpoint,keys,timezone) values(d,a,'https://fcm.googleapis.com/fcm/send/fixture-'||d,jsonb_build_object('p256dh','fixture','auth','fixture'),'America/Sao_Paulo');
 insert into neo_private.campaign_admin_notices(id,owner_id,event_key,kind,title,body) values(n,a,'fixture:'||n,'connect_offline','Fixture privado','Fixture sem envio');
 update neo_private.campaign_admin_notice_control set push_enabled=true;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 result:=public.neo_campaign_admin_push_claim_v1();
 select id into job from neo_private.campaign_admin_notice_delivery where notice_id=n and device_id=d;
 if job is null or not exists(select 1 from jsonb_array_elements(result) x where x->>'id'=job::text and x->>'kind'='campaign_admin') or not public.neo_campaign_admin_push_check_v1(job) then raise exception 'push_claim_failed';end if;
 if exists(select 1 from jsonb_array_elements(public.neo_campaign_admin_push_claim_v1()) x where x->>'id'=job::text) then raise exception 'push_duplicate_claim';end if;
 update neo_private.campaign_admin_notices set read_at=now() where id=n;
 if public.neo_campaign_admin_push_check_v1(job) then raise exception 'read_notice_push_allowed';end if;
 perform public.neo_campaign_admin_push_finish_v1(job,'suppressed');
 if not exists(select 1 from neo_private.campaign_admin_notice_delivery where id=job and outcome='suppressed') then raise exception 'push_finish_failed';end if;
end $test$;
rollback;
select true as admin_push_fixture_passed;
