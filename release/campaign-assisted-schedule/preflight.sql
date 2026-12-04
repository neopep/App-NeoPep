-- Run read-only against the exact authorized target. Only signatures and ACL
-- facts are returned. Existence alone does not certify an implementation.
begin read only;
with inventory(signature) as (values
 ('public.neo_campaign_central_v1(text,jsonb)'),
 ('public.neo_campaign_operation_browser_v1(text,jsonb)'),
 ('public.neo_campaign_app_operation_browser_v1(text,jsonb)'),
 ('public.neo_connect_ai_operation_handoff_v1(uuid,text,text,jsonb)'),
 ('neo_private.campaign_admin_allowed()'),
 ('neo_private.assisted_schedule_resolve(text,jsonb,boolean)'),
 ('neo_private.assisted_schedule_execute(text,jsonb,uuid)'),
 ('neo_private.campaign_consume_totp_event(uuid,uuid,timestamp with time zone,uuid)'),
 ('neo_private.verify_schedule_delegation_proof(uuid,uuid,uuid,text,jsonb)'),
 ('neo_private.schedule_delegation_control(text,uuid,uuid,jsonb)')
)
select signature, p.oid is not null as installed, p.prosecdef as security_definer,
 has_function_privilege('anon',p.oid,'execute') as anon_execute,
 has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute,
 has_function_privilege('service_role',p.oid,'execute') as service_role_execute
from inventory left join pg_catalog.pg_proc p on p.oid=to_regprocedure(signature)
order by signature;

select c.relname, c.relrowsecurity, c.relforcerowsecurity,
 has_table_privilege('anon',c.oid,'select') as anon_select,
 has_table_privilege('authenticated',c.oid,'select') as authenticated_select,
 has_table_privilege('service_role',c.oid,'select') as service_role_select
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
where n.nspname='neo_private' and c.relname in
 ('assisted_schedule_proposal','assisted_schedule_config','campaign_creation_origin',
  'schedule_delegation_gate','schedule_delegation','schedule_delegation_review')
order by c.relname;
rollback;
