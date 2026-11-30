begin read only;
select to_regprocedure('public.neo_campaign_product_draft_v1(text,jsonb)') is not null as installed,
       not has_function_privilege('anon','public.neo_campaign_product_draft_v1(text,jsonb)','EXECUTE') as anon_blocked,
       has_function_privilege('authenticated','public.neo_campaign_product_draft_v1(text,jsonb)','EXECUTE') as authenticated_rpc;
rollback;
