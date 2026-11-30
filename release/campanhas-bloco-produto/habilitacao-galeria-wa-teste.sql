lock table neo_private.campaign_product_wa_control, neo_private.campaign_product_wa_approvals in share row exclusive mode;
do $guard$ begin
 if (select count(*) from neo_private.campaign_product_wa_control)<>1
 or exists(select 1 from neo_private.campaign_product_wa_approvals)
 or not exists(select 1 from neo_private.campaign_wa_test_config where singleton and enabled)
 or not exists(select 1 from neo_private.campaign_wa_rich_control where singleton and enabled)
 or md5(pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure))<>'ba94b59b9edb85c5110212e1b6202692'
 or md5(pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure))<>'3fdadb39549f153bc019733182624b20'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'bd4e22d027026bc67e6acaa74d5ea9f8'
 or has_function_privilege('authenticated','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
 or has_function_privilege('anon','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
 then raise exception 'gallery_release_guard_failed';end if;
end $guard$;
update neo_private.campaign_product_wa_control set enabled=true where singleton and not enabled;