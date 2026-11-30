begin;
-- Insert candidate SQL here.
do $test$
declare actor uuid; parent uuid; ed uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); r jsonb; a jsonb; d jsonb; s jsonb; planned text; shadow neo_private.campaigns; batch neo_private.campaign_app_official_batches; legacy_before boolean;
begin
 select owner_id into actor from neo_private.campaign_wa_official_config where singleton;
 if actor is null then raise exception 'fixture_admin_missing';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(prod,'Guia fictício App oficial','','Fixture',1234,2,true);
 parent:=(public.neo_campaign_central_v1('app_create',jsonb_build_object('title','Fixture App oficial','request_id',gen_random_uuid()))->>'campaign_id')::uuid;
 planned:=to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 s:=jsonb_build_object('audience','all','targets','[]'::jsonb,'popup_enabled',true,'push_requested',false,'frequency_hours',24,'max_views',1,'priority',0,'weekdays','[0,1,2,3,4,5,6]'::jsonb,'opens_at','00:00','closes_at','24:00','ends_local','');
 d:=jsonb_build_object('title','Fixture App oficial','groups','[]'::jsonb,'timezone','America/Sao_Paulo','audience','all','planned_local',planned,'app_settings',s,'blocks',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type','product_draft','ref',prod,'product_version',1,'product_media','[]'::jsonb,'text','Legenda fictícia')));
 a:=jsonb_build_object('campaign_id',parent,'publication_id',ed);
 r:=public.neo_campaign_central_v1('app_save',a||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',d));
 if r->>'revision' is distinct from '1' then raise exception 'fixture_save_failed';end if;
 a:=a||jsonb_build_object('revision',1,'request_id',req,'confirmed',true,'local_time',planned);
 begin
  perform public.neo_campaign_central_v1('app_schedule',a);
  raise exception 'disabled_gate_published';
 exception when insufficient_privilege then null;end;
 update neo_private.campaign_app_official_control set enabled=true where singleton;
 begin
  perform public.neo_campaign_central_v1('app_schedule',a||jsonb_build_object('confirmed',false));
  raise exception 'confirmation_bypassed';
 exception when sqlstate '22023' then null;end;
 r:=public.neo_campaign_central_v1('app_schedule',a);
 if r->>'batch_id' is distinct from req::text then raise exception 'app_schedule_failed';end if;
 if public.neo_campaign_central_v1('app_schedule',a)->>'batch_id' is distinct from req::text then raise exception 'app_retry_not_idempotent';end if;
 select * into batch from neo_private.campaign_app_official_batches where id=req;
 if not found or batch.starts_at<=now() or batch.cancelled_at is not null then raise exception 'app_history_missing';end if;
 select * into shadow from neo_private.campaigns where id=batch.publication_campaign_id;
 if shadow.status<>'active' or shadow.structured_review_only or shadow.push_requested or shadow.whatsapp_enabled or shadow.rich_blocks->0->>'type' is distinct from 'product_draft' then raise exception 'app_render_wrong';end if;
 if neo_private.campaign_matches(shadow,actor,now()) or not neo_private.campaign_matches(shadow,actor,batch.starts_at+interval '1 second') then raise exception 'app_time_or_all_audience_wrong';end if;
 if neo_private.campaign_matches(shadow,gen_random_uuid(),batch.starts_at+interval '1 second') then raise exception 'unknown_user_matched';end if;
 shadow.audience:='plan';shadow.targets:=array['fixture-plan-'||gen_random_uuid()::text];
 if neo_private.campaign_matches(shadow,actor,batch.starts_at+interval '1 second') then raise exception 'unmatched_plan_allowed';end if;
 shadow.audience:='segment';shadow.targets:=array['recent','established'];
 if not neo_private.campaign_matches(shadow,actor,batch.starts_at+interval '1 second') then raise exception 'segment_audience_wrong';end if;
 shadow.audience:='all';shadow.targets:='{}';
 update neo_private.campaign_app_groups set paused_at=now() where campaign_id=parent;
 if neo_private.campaign_matches(shadow,actor,batch.starts_at+interval '1 second') then raise exception 'paused_campaign_matched';end if;
 update neo_private.campaign_app_groups set paused_at=null where campaign_id=parent;
 perform public.neo_campaign_central_v1('app_cancel',jsonb_build_object('campaign_id',parent,'publication_id',ed,'batch_id',req));
 if not exists(select 1 from neo_private.campaign_app_official_batches where id=req and cancelled_at is not null) then raise exception 'app_cancel_failed';end if;
 if exists(select 1 from neo_private.campaign_dispatch_config where whatsapp_enabled or app_enabled) then raise exception 'legacy_activated';end if;
end $test$;
rollback;
select true as official_app_fixture_passed;
