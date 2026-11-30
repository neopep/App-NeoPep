begin read only;
select to_regclass('neo_private.shop_products') as products,
       to_regclass('neo_private.shop_product_visibility') as visibility,
       to_regclass('neo_private.shop_product_visibility_members') as visibility_members,
       to_regprocedure('public.neo_admin_access()') as admin_access,
       to_regprocedure('neo_private.campaign_admin_allowed()') as campaign_admin_access,
       to_regprocedure('public.neo_shop_photo(text,boolean)') as media_access;
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
       md5(pg_get_functiondef(p.oid)) as fingerprint,p.prosecdef
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where p.prokind='f' and n.nspname in ('public','neo_private') and p.proname in (
 'neo_campaign_editor_v1','neo_campaign_rich_admin_v1','neo_campaign_rich_device_v1',
 'campaign_public_offer_v1','shop_catalog_offer_v1','shop_discount_plan','neo_campaign_product_draft_v1',
 'campaign_admin_allowed','neo_admin_access','neo_shop_photo','shop_product_blocked')
order by n.nspname,p.proname,arguments;
-- Metadata only: verify allowed visibility modes and whether album guards exist.
select conrelid::regclass as relation, pg_get_constraintdef(oid) as definition
from pg_constraint where contype='c' and conrelid in
(to_regclass('neo_private.shop_product_visibility'),to_regclass('neo_private.shop_product_visibility_members'));
select c.relname,t.tgname,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace where n.nspname='neo_private' and not t.tgisinternal and t.tgname like '%album%';
rollback;
