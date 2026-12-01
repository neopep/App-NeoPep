-- Read-only compatibility inspection. Review the native definitions locally
-- before any installation or enabling an owner on the private gate.
select to_regclass('auth.sessions') as live_auth_sessions,
       to_regprocedure('public.neo_campaign_central_v1(text,jsonb)') as native_central,
       to_regprocedure('public.neo_campaign_weekly_v1(text,jsonb)') as native_weekly,
       to_regclass('neo_private.campaign_weekly_occurrences') as native_occurrences,
       to_regprocedure('public.neo_campaign_wa_sync(text,uuid,jsonb)') as native_destination_catalog,
       to_regprocedure('neo_private.campaign_admin_allowed()') as admin_check,
       to_regprocedure('neo_private.connect_campaign_consume_confirmation(uuid,uuid,text,uuid,uuid,integer,text,text)') as confirmation_consumer,
       to_regclass('neo_private.campaign_wa_rich_batches') as native_batches,
       to_regclass('neo_private.campaign_wa_rich_messages') as native_messages,
       to_regclass('neo_private.connect_campaign_operation_confirmations') as confirmation_table;

select md5(pg_get_functiondef(to_regprocedure('public.neo_campaign_central_v1(text,jsonb)'))) as central_definition,
       md5(pg_get_functiondef(to_regprocedure('public.neo_campaign_wa_sync(text,uuid,jsonb)'))) as catalog_definition;

select attname, format_type(atttypid,atttypmod) as data_type
from pg_attribute
where attrelid=to_regclass('auth.sessions') and attnum>0 and not attisdropped
  and attname in ('id','user_id','not_after')
order by attname;

select coalesce(position('day_times' in pg_get_functiondef(to_regprocedure('public.neo_campaign_weekly_v1(text,jsonb)')))>0,false) as native_weekday_times,
       coalesce(position('copy_channel' in pg_get_functiondef(to_regprocedure('public.neo_campaign_central_v1(text,jsonb)')))>0,false) as native_copy_channel,
       md5(pg_get_functiondef(to_regprocedure('public.neo_campaign_weekly_v1(text,jsonb)'))) as weekly_definition;

select position('edit_scheduled' in definition)>0 as native_replace,
       position('retry_preview' in definition)>0 and position('retry_commit' in definition)>0 as native_retry,
       position('set_enabled' in definition)>0 as native_pause,
       to_regprocedure('neo_private.campaign_group_set_enabled(text,jsonb)') as native_pause_helper
from (select pg_get_functiondef(to_regprocedure('public.neo_campaign_central_v1(text,jsonb)')) definition) central;

-- Required for rich confirmations. Legacy tickets remain unbound and require a new upload.
select table_schema,table_name,column_name,data_type
from information_schema.columns
where (table_schema,table_name,column_name) in (
 ('storage','objects','version'),('neo_private','connect_ai_media_tickets','storage_version')
)
order by table_schema;

select to_regprocedure('neo_private.campaign_original_valid(uuid,jsonb)') as native_original_validator,
       exists(select 1 from pg_attribute where attrelid=to_regclass('neo_private.campaign_wa_rich_control')
        and attname='originals_enabled' and not attisdropped) as native_originals_gate_column;

-- Album readiness is checked per actor by the existing diagnostics, not by this preflight.
select to_regprocedure('neo_private.campaign_caption_attach_01432(jsonb)') as native_caption_fold,
       exists(select 1 from pg_attribute where attrelid=to_regclass('neo_private.campaign_wa_rich_messages')
        and attname='album_items' and not attisdropped) as native_album_queue;

select p.oid::regprocedure as album_contract
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='neo_private' and p.proname in ('campaign_album_items_valid_v1','campaign_album_device_ok_v1')
order by 1;

-- The draft-only 011 blocker must have been superseded by the native publisher.
select t.tgname, t.tgenabled
from pg_trigger t
where t.tgrelid=to_regclass('neo_private.campaign_wa_rich_batches')
  and t.tgname='campaign_block_album_dispatch' and not t.tgisinternal;

-- Evidence for manual inspection, independent of the execution gate. These
-- queries do not prove immutability through the executor or across Storage APIs.
select id, public
from storage.buckets
where id in ('neo-campaign-images','neo-campaign-originals')
order by id;

select policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname='storage' and tablename='objects'
order by policyname;

select rolname, rolbypassrls,
       has_table_privilege(rolname,'storage.objects','UPDATE') as can_update_metadata,
       has_table_privilege(rolname,'storage.objects','DELETE') as can_delete_metadata
from pg_roles
where rolname in ('anon','authenticated','service_role')
order by rolname;

-- Review the actual native definitions before installing the candidate.
select position('product_preview' in definition)>0 as native_product_preview,
       position('product_publish' in definition)>0 as native_product_publish,
       position('confirmation_fingerprint' in definition)>0 as native_product_fingerprint
from (select pg_get_functiondef(to_regprocedure('public.neo_campaign_central_v1(text,jsonb)')) definition) central;

select md5(pg_get_functiondef(to_regprocedure('public.neo_campaign_test_admin_v1(text,jsonb)'))) as test_app_definition,
       position('audience_key' in pg_get_functiondef(to_regprocedure('public.neo_campaign_test_admin_v1(text,jsonb)')))>0
        as native_test_app_audience_diagnostics;
