-- Teste only, requires existing consented administrator with no previous recipient history. Reverted transaction.
begin;
do $test$
declare actor uuid; editor uuid:=gen_random_uuid(); product uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); req3 uuid:=gen_random_uuid(); draft jsonb; payload jsonb; result jsonb; key text; planned text; planned2 text;
begin
 select a.user_id into actor from neo_private.admin_members a
 where exists(select 1 from public.neo_consents c where c.user_id=a.user_id and c.purpose='terms' and c.version='2026-11-v1' and c.granted)
 and not exists(select 1 from neo_private.campaign_test_recipients r where r.user_id=a.user_id)
 order by a.user_id limit 1;
 if actor is null then raise exception 'no_safe_consented_admin_fixture';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1')::text,true);
 if not neo_private.campaign_admin_allowed() or not neo_private.campaign_test_session() then raise exception 'fixture_context_invalid';end if;
 if exists(select 1 from neo_private.campaign_test_accounts where enabled) or exists(select 1 from neo_private.campaign_test_config where enabled) then raise exception 'test_environment_changed';end if;
 update neo_private.campaign_test_config set enabled=true;
 insert into neo_private.campaign_test_accounts(user_id,enabled) values(actor,true) on conflict(user_id) do update set enabled=true;
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(product,'Guia fictício de homologação','','Fixture',1000,2,true);
 draft:=jsonb_build_object('title','Campanha fictícia','groups','[]'::jsonb,'blocks',jsonb_build_array(jsonb_build_object('type','product_draft','ref',product,'product_version',1,'text','Legenda fictícia','product_media','[]'::jsonb)));
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',editor,'request_id',gen_random_uuid(),'channel','app','revision',0,'draft',draft));
 result:=public.neo_campaign_product_publication_check_v1(editor,1);
 if result->>'scope' is distinct from 'test_app_only' or result->'ready' is distinct from 'true'::jsonb then raise exception 'preflight_failed';end if;
 key:=md5(actor::text);
 payload:=jsonb_build_object('editor_id',editor,'revision',1,'request_id',req,'confirmed',true,'local_time',null,'destination_count',1,'audience_key',key);
 result:=public.neo_campaign_test_admin_v1('publish',payload);
 if result->>'batch_id' is distinct from req::text or public.neo_campaign_test_admin_v1('publish',payload) is distinct from result then raise exception 'publish_idempotency_failed';end if;
 result:=public.neo_campaign_test_visit_v1('next');
 if result->>'id' is distinct from req::text or result->'blocks'->0->>'ref' is distinct from product::text or result->>'body' like '%Legenda fictícia%' then raise exception 'recipient_visit_failed';end if;
 if public.neo_campaign_test_visit_v1('displayed',req) is distinct from 'true'::jsonb then raise exception 'display_ack_failed';end if;
 update neo_private.shop_products set stock=0 where id=product;
 select neo_private.campaign_product_app_delivery(actor,rich_blocks) into result from neo_private.campaign_test_batches where id=req;
 if result is distinct from '[]'::jsonb then raise exception 'unavailable_product_leaked';end if;
 if public.neo_campaign_product_publication_check_v1(editor,1)->'ready' is distinct from 'false'::jsonb then raise exception 'unavailable_product_ready';end if;
 update neo_private.shop_products set stock=2 where id=product;
 begin
  perform neo_private.campaign_product_app_blocks(actor,jsonb_set(draft->'blocks','{0,product_media}','[{"source":"custom","path":"private.jpg"}]'::jsonb));
  raise exception 'private_art_leaked';
 exception when invalid_parameter_value then null;end;
 perform public.neo_campaign_test_admin_v1('cancel',jsonb_build_object('batch_id',req));
 planned:=to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 planned2:=to_char((now()+interval '2 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 draft:=draft||jsonb_build_object('planned_local',planned);
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',editor,'request_id',gen_random_uuid(),'channel','app','revision',1,'draft',draft));
 begin
  perform public.neo_campaign_product_publication_check_v1(editor,1);
  raise exception 'stale_revision_not_rejected';
 exception when serialization_failure then null;end;
 payload:=payload||jsonb_build_object('revision',2,'request_id',req2,'local_time',planned);
 perform public.neo_campaign_test_admin_v1('publish',payload);
 draft:=draft||jsonb_build_object('planned_local',planned2);
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',editor,'request_id',gen_random_uuid(),'channel','app','revision',2,'draft',draft));
 payload:=payload||jsonb_build_object('revision',3,'request_id',req3,'local_time',planned2);
 begin
  perform public.neo_campaign_test_admin_v1('publish',payload);
  raise exception 'duplicate_schedule_not_blocked';
 exception when object_not_in_prerequisite_state then null;end;
 begin
  perform public.neo_campaign_test_admin_v1('publish',payload||jsonb_build_object('replaces_batch',req2,'audience_key','invalid'));
  raise exception 'invalid_audience_not_blocked';
 exception when serialization_failure then null;end;
 if not exists(select 1 from neo_private.campaign_test_batches where id=req2 and cancelled_at is null) then raise exception 'old_schedule_lost';end if;
 payload:=payload||jsonb_build_object('replaces_batch',req2);
 result:=public.neo_campaign_test_admin_v1('publish',payload);
 if result->>'batch_id' is distinct from req3::text or public.neo_campaign_test_admin_v1('publish',payload) is distinct from result then raise exception 'replace_failed';end if;
 if not exists(select 1 from neo_private.campaign_test_batches where id=req2 and cancelled_at is not null) or (select count(*) from neo_private.campaign_test_batches where editor_id=editor and cancelled_at is null)<>1 then raise exception 'atomic_replace_failed';end if;
 perform public.neo_campaign_test_admin_v1('cancel',jsonb_build_object('batch_id',req3));
end
$test$;
rollback;
select 'private_app_publish_visit_replacement' as test,true as passed;
