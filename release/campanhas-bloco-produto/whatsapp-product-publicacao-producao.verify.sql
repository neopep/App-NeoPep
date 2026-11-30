begin;
-- Insert candidate SQL here (exact contents).
do $test$
declare a uuid; dest text; ed uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); d jsonb; r jsonb; fp text; outcome jsonb; future text;
begin
 if has_function_privilege('anon','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
 or has_function_privilege('authenticated','neo_private.campaign_product_wa_recheck_v1(uuid)','EXECUTE')
 or has_table_privilege('authenticated','neo_private.campaign_product_wa_approvals','SELECT')
 then raise exception 'unexpected_grant';end if;
 select c.owner_id,c.connection_id::text||':'||g.group_jid into a,dest from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 where c.enabled limit 1;
 if a is null then raise exception 'fixture_no_destination';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(prod,'Guia fictício WA aprovação','','Fixture',1234,2,true);
 future:=to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI');
 d:=jsonb_build_object('title','Fixture WA aprovação','planned_local',future,'groups',jsonb_build_array(dest),'blocks',
  (select jsonb_agg(jsonb_build_object('type','product_draft','product_version',1,'ref',prod,'text','Legenda fictícia '||i,'product_media','[]'::jsonb) order by i) from generate_series(1,12) i));
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',ed,'request_id',gen_random_uuid(),'channel','whatsapp','revision',0,'draft',d));
 r:=public.neo_campaign_product_wa_preview_v1(ed,1,true);
 if r->'preview_valid' is distinct from 'true'::jsonb or r->>'message_count_per_group' is distinct from '12' then raise exception 'preview_failed: %',r->>'reason';end if;
 fp:=r->>'confirmation_fingerprint';
 begin perform public.neo_campaign_product_wa_publish_v1(ed,1,true,req,fp,true);raise exception 'disabled_gate_not_blocked';exception when insufficient_privilege then null;end;
 update neo_private.campaign_product_wa_control set enabled=true;
 begin perform public.neo_campaign_product_wa_publish_v1(ed,1,true,req,fp,false);raise exception 'unconfirmed_not_blocked';exception when insufficient_privilege then null;end;
 begin perform public.neo_campaign_product_wa_publish_v1(ed,1,true,req,repeat('0',64),true);raise exception 'wrong_fp_not_blocked';exception when serialization_failure then null;end;
 outcome:=public.neo_campaign_product_wa_publish_v1(ed,1,true,req,fp,true);
 if outcome->>'batch_id' is distinct from req::text or outcome->>'message_count' is distinct from '12' then raise exception 'queue_failed';end if;
 if (select count(*) from neo_private.campaign_wa_rich_messages where batch_id=req and state='waiting' and attempts=0)<>12
 or not exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=req and sequence=12 and body like '%Legenda fictícia 12%')
 then raise exception 'queue_order_or_state_invalid';end if;
 if public.neo_campaign_product_wa_publish_v1(ed,1,true,req,fp,true)->>'reused' is distinct from 'true'
 or public.neo_campaign_product_wa_publish_v1(ed,1,true,req2,fp,true)->>'batch_id' is distinct from req::text
 then raise exception 'idempotency_failed';end if;
 if not neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'recheck_initial_failed';end if;
 update neo_private.shop_products set price_cents=2345 where id=prod;
 if neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'price_change_not_blocked';end if;
 update neo_private.shop_products set price_cents=1234 where id=prod;
 update neo_private.shop_products set stock=0 where id=prod;
 if neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'stock_change_not_blocked';end if;
 update neo_private.shop_products set stock=2 where id=prod;
 if not neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'recheck_restore_failed';end if;
 update neo_private.campaign_product_wa_control set enabled=false;
 if neo_private.campaign_product_wa_recheck_v1(req) then raise exception 'gate_recheck_failed';end if;
 if not neo_private.campaign_product_wa_recheck_v1(gen_random_uuid()) then raise exception 'legacy_guard_regression';end if;
 perform public.neo_campaign_rich_admin_v1('cancel',jsonb_build_object('batch_id',req));
 if exists(select 1 from neo_private.campaign_wa_rich_messages where batch_id=req and state<>'cancelled') then raise exception 'cancel_failed';end if;
end $test$;
rollback;
select true as gallery_publication_fixture_passed;
