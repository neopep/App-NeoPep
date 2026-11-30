lock table neo_private.campaign_product_wa_control, neo_private.campaign_product_wa_approvals in share row exclusive mode;
do $guard$ begin
 if (select count(*) from neo_private.campaign_product_wa_control)<>1
 or exists(select 1 from neo_private.campaign_product_wa_approvals)
 or not exists(select 1 from neo_private.campaign_wa_official_config where singleton and enabled)
 or not exists(select 1 from neo_private.campaign_wa_rich_control where singleton and enabled)
 or md5(pg_get_functiondef('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure))<>'b7dba4f290c3f520a6815884451cf1a5'
 or md5(pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure))<>'6f1d6241d58f9b51a02038176998dc3e'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure))<>'9528bc1db0ad9b65802e368514a79797'
 or has_function_privilege('authenticated','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
 or has_function_privilege('anon','public.neo_campaign_product_wa_publish_v1(uuid,integer,boolean,uuid,text,boolean)','EXECUTE')
 then raise exception 'gallery_release_guard_failed';end if;
end $guard$;
update neo_private.campaign_product_wa_control set enabled=true where singleton and not enabled;