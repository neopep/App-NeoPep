begin read only;

-- Record candidate dependencies, overloaded signatures, ACLs and exact hashes.
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer, p.proconfig as function_settings,
       p.proacl as acl, md5(pg_get_functiondef(p.oid)) as definition_md5
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.prokind = 'f'
  and (n.nspname = 'public' or n.nspname = 'neo_private')
  and p.proname ~ '(campaign|connect_ai)'
order by 1, 2, 3;

select table_schema, table_name, column_name, data_type, is_nullable
from information_schema.columns
where (table_schema = 'storage' and table_name = 'objects'
  and column_name in ('id', 'bucket_id', 'name', 'version', 'metadata'))
   or (table_schema in ('public', 'neo_private') and table_name ~ '(campaign|connect_ai)')
order by table_schema, table_name, ordinal_position;

select schemaname, tablename, policyname, cmd, roles
from pg_policies
where (schemaname = 'storage' and tablename = 'objects')
   or (schemaname in ('public', 'neo_private') and tablename ~ '(campaign|connect_ai)')
order by 1, 2, 3;

rollback;
