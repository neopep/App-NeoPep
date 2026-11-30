begin;
-- Execute the candidate SQL here, inside this transaction.

do $test$
declare actor uuid; dest text; ed uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); draft jsonb; r jsonb; r2 jsonb;
begin
 if has_function_privilege('anon','public.neo_campaign_product_wa_preview_v1(uuid,integer,boolean)','EXECUTE') then raise exception 'anon_grant';end if;
 perform set_config('request.jwt.claim.sub','',true);perform set_config('request.jwt.claims','{}',true);
 begin perform public.neo_campaign_product_wa_preview_v1(ed,1,false);raise exception 'anonymous_not_blocked';exception when insufficient_privilege then null;end;
 select c.owner_id,c.connection_id::text||':'||g.group_jid into actor,dest from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid)
 where c.enabled limit 1;
 if actor is null then raise exception 'fixture_no_destination';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(prod,'Guia fictício WA','','Fixture',1234,2,true);
 draft:=jsonb_build_object('title','Fixture WA','groups',jsonb_build_array(dest),'blocks',jsonb_build_array(jsonb_build_object('type','product_draft','product_version',1,'ref',prod,'text','Legenda fictícia','product_media','[]'::jsonb)));
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',ed,'request_id',gen_random_uuid(),'channel','whatsapp','revision',0,'draft',draft));
 r:=public.neo_campaign_product_wa_preview_v1(ed,1,false);
 if r->'preview_valid' is distinct from 'true'::jsonb or r->'dispatch_allowed' is distinct from 'false'::jsonb or r->'preview'->'messages'->0->>'price_cents' is distinct from '1234' then raise exception 'preview_failed: %',r->>'reason';end if;
 if public.neo_campaign_product_wa_preview_v1(ed,1,false) is distinct from r then raise exception 'fingerprint_unstable';end if;
 update neo_private.shop_products set price_cents=2345 where id=prod;
 r2:=public.neo_campaign_product_wa_preview_v1(ed,1,false);
 if r2->>'confirmation_fingerprint' is not distinct from r->>'confirmation_fingerprint' then raise exception 'price_change_not_detected';end if;
 update neo_private.shop_products set stock=0 where id=prod;
 if public.neo_campaign_product_wa_preview_v1(ed,1,false)->>'reason' is distinct from 'product_unavailable' then raise exception 'stock_not_blocked';end if;
 update neo_private.shop_products set stock=2 where id=prod;
 if public.neo_campaign_product_wa_preview_v1(ed,1,true)->>'reason' is distinct from 'invalid_schedule' then raise exception 'missing_schedule_not_blocked';end if;
 draft:=jsonb_set(draft,'{blocks}',(select jsonb_agg(draft->'blocks'->0) from generate_series(1,7)));
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',ed,'request_id',gen_random_uuid(),'channel','whatsapp','revision',1,'draft',draft));
 if public.neo_campaign_product_wa_preview_v1(ed,2,false)->>'reason' is distinct from 'legacy_transport_limit' then raise exception 'legacy_limit_not_enforced';end if;
 draft:=jsonb_set(draft,'{groups}','["invalid:fixture"]'::jsonb);
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',ed,'request_id',gen_random_uuid(),'channel','whatsapp','revision',2,'draft',draft));
 if public.neo_campaign_product_wa_preview_v1(ed,3,false)->>'reason' is distinct from 'destination_not_authorized' then raise exception 'unauthorized_destination_not_blocked';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=ed) then raise exception 'dispatch_created';end if;
 begin perform public.neo_campaign_product_wa_preview_v1(ed,2,false);raise exception 'stale_not_blocked';exception when serialization_failure then null;end;
end
$test$;
rollback;
select true as preview_fixture_passed;