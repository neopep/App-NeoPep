begin;
-- Insert both Teste candidates here, publication then Central.
-- Simulate heartbeat readiness ONLY in the reverted transaction. Destination authorization is unchanged.
create or replace function neo_private.campaign_wa_test_ready(actor uuid, connection uuid, jid text)
returns boolean language sql stable set search_path to 'pg_catalog'
as $fixture$ select neo_private.campaign_wa_test_allowed(actor,connection,jid) $fixture$;

do $test$
declare a uuid; dest text; parent uuid; ed uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); d jsonb; r jsonb; args jsonb; fp text; fp2 text; future text; future2 text;
begin
 if has_function_privilege('authenticated','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE') then raise exception 'direct_publish_not_revoked';end if;
 select c.owner_id,c.connection_id::text||':'||g.group_jid into a,dest from neo_private.campaign_wa_test_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 where c.enabled limit 1;
 if a is null then raise exception 'fixture_no_destination';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','iss','https://qnuluspqfazdppciermw.supabase.co/auth/v1')::text,true);
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(prod,'Guia fictício Central WA Teste','','Fixture',1234,2,true);
 parent:=(public.neo_campaign_central_v1('create',jsonb_build_object('title','Fixture Central WA Teste','request_id',gen_random_uuid(),'destination',dest))->>'campaign_id')::uuid;
 if parent is null then raise exception 'central_create_failed';end if;
 future:=to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 future2:=to_char((now()+interval '2 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 d:=jsonb_build_object('title','Fixture Central WA Teste','planned_local',future,'groups',jsonb_build_array(dest),'blocks',
  jsonb_build_array(jsonb_build_object('type','product_draft','product_version',1,'ref',prod,'text','Legenda fictícia','product_media','[]'::jsonb)));
 args:=jsonb_build_object('campaign_id',parent,'publication_id',ed);
 r:=public.neo_campaign_central_v1('product_save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',d));
 if r->>'revision' is distinct from '1' or r->'productRemote' is distinct from 'true'::jsonb then raise exception 'central_save_failed';end if;
 r:=public.neo_campaign_central_v1('get',jsonb_build_object('campaign_id',parent));
 if r->'publications'->0->>'private_format' is distinct from 'true' then raise exception 'central_list_missing';end if;
 r:=public.neo_campaign_central_v1('load',args);
 if r->'productRemote' is distinct from 'true'::jsonb or r->'draft' is distinct from d then raise exception 'central_load_failed';end if;
 r:=public.neo_campaign_central_v1('product_preview',args||jsonb_build_object('revision',1,'scheduled',true));
 if r->'publish_enabled' is distinct from 'false'::jsonb or r->'preview_valid' is distinct from 'true'::jsonb then raise exception 'central_preview_failed: %',r->>'reason';end if;
 fp:=r->>'confirmation_fingerprint';
 update neo_private.campaign_product_wa_control set enabled=true;
 r:=public.neo_campaign_central_v1('product_publish',args||jsonb_build_object('revision',1,'scheduled',true,'request_id',req,'confirmed',true,'fingerprint',fp));
 if r->>'batch_id' is distinct from req::text then raise exception 'central_publish_failed';end if;
 d:=d||jsonb_build_object('planned_local',future2);
 r:=public.neo_campaign_central_v1('product_save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',1,'draft',d));
 if r->>'revision' is distinct from '2' then raise exception 'central_edit_failed';end if;
 if not neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'old_schedule_invalidated_by_save';end if;
 r:=public.neo_campaign_central_v1('product_preview',args||jsonb_build_object('revision',2,'scheduled',true));
 fp2:=r->>'confirmation_fingerprint';
 if fp2 is null or fp2=fp then raise exception 'revision_fp_failed';end if;
 begin perform public.neo_campaign_central_v1('product_replace',args||jsonb_build_object('revision',2,'scheduled',true,'request_id',req2,'confirmed',true,'fingerprint',repeat('0',64),'batch_id',req));raise exception 'bad_replace_not_rejected';exception when serialization_failure then null;end;
 if not exists(select 1 from neo_private.campaign_wa_rich_batches where id=req and cancelled_at is null)
 then raise exception 'original_schedule_lost';end if;
 r:=public.neo_campaign_central_v1('product_replace',args||jsonb_build_object('revision',2,'scheduled',true,'request_id',req2,'confirmed',true,'fingerprint',fp2,'batch_id',req));
 if r->>'batch_id' is distinct from req2::text or not exists(select 1 from neo_private.campaign_wa_rich_batches where id=req and cancelled_at is not null)
 or (select count(*) from neo_private.campaign_wa_rich_batches where editor_id=ed and cancelled_at is null)<>1 then raise exception 'atomic_replace_failed';end if;
 if public.neo_campaign_central_v1('product_replace',args||jsonb_build_object('revision',2,'scheduled',true,'request_id',req2,'confirmed',true,'fingerprint',fp2,'batch_id',req))->>'reused' is distinct from 'true' then raise exception 'replace_idempotency_failed';end if;
 perform public.neo_campaign_central_v1('product_cancel',args||jsonb_build_object('batch_id',req2,'confirmed',true));
 if exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id in (req,req2) and state<>'cancelled') then raise exception 'central_cancel_failed';end if;
end $test$;
rollback;
select true as stage_gallery_fixture_passed;
