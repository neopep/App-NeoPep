-- Read-only review. Run only in the authorized production evidence session.
-- Capture exact fingerprints before preparing any candidate version allowlist.
begin read only;
with expected(signature) as (values
 ('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'),
 ('neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'),
 ('neo_private.campaign_wa_prepare_01429()'),
 ('neo_private.connect_wa_reconnect_admin(text,jsonb)'),
 ('neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)'),
 ('public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)'),
 ('public.neo_campaign_rich_admin_v1(text,jsonb)'),
 ('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'),
 ('public.neo_connect_ai_windows_v1(uuid,text,jsonb)')
), known as (
 select signature,to_regprocedure(signature)::oid as oid from expected
), inventory as (
 select signature,oid from known
 union all
 select p.oid::regprocedure::text,p.oid
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','neo_private') and p.prokind in ('f','p')
  and p.prosrc like '%0.2.37%'
  and p.proname ~ '^(campaign_|neo_campaign_|connect_wa_|neo_connect_)'
  and not exists(select 1 from known k where k.oid=p.oid)
)
select signature,oid is not null as present,md5(pg_get_functiondef(oid)) as fingerprint,
 coalesce(position('0.2.37' in pg_get_functiondef(oid))>0,false) as mentions_0237,
 coalesce(position('0.2.38' in pg_get_functiondef(oid))>0,false) as mentions_0238,
 coalesce(position('album_v1' in pg_get_functiondef(oid))>0,false) as mentions_album
from inventory order by signature;
rollback;
