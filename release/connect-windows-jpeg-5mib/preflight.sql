begin read only;
set local search_path = pg_catalog, public;
select p.oid::regprocedure::text as signature,
       md5(pg_get_functiondef(p.oid)) as fingerprint,
       p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','neo_private')
  and p.proname in ('neo_campaign_rich_admin_v1','neo_campaign_rich_device_v1')
  and p.prokind = 'f'
order by 1;
rollback;
