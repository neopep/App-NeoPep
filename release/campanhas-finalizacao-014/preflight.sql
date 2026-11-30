-- Somente leitura. Compare com o candidato do mesmo ambiente antes de aplicar.
select n.nspname,p.oid::regprocedure as contract,md5(pg_get_functiondef(p.oid)) as fingerprint
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('neo_private','public') and p.proname in (
 'campaign_app_central','neo_campaign_editor_v1','neo_campaign_dispatch_admin_v1','neo_campaign_test_admin_v1',
 'neo_campaign_product_draft_v1','campaign_public_offer_v1','shop_catalog_offer_v1','campaign_product_wa_plan_v1')
order by 1,2;
