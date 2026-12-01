begin;
set local lock_timeout = '5s';
do $migration$
declare
  item record;
  original text;
  baseline text;
  candidate text;
  old_list constant text := $v$'0.2.33','0.2.34')$v$;
  new_list constant text := $v$'0.2.33','0.2.34','0.2.35')$v$;
begin
  for item in select * from (values
    ('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)','57c1762043e5801b8dd74e091d6f3729'),
    ('neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)','5f1d39af41a6112724566f4f76043092'),
    ('neo_private.campaign_wa_prepare_01429()','1094f3b07df58c28c5b573ddc3135b9d'),
    ('neo_private.connect_wa_reconnect_admin(text,jsonb)','e5de43b066cb9402f774df4d6ce2d334'),
    ('neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)','d5f30da8ae41fcbf0d11568c28427aac'),
    ('public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)','e4d9cb51455e7f83d28c83c0d90f0556'),
    ('public.neo_campaign_rich_admin_v1(text,jsonb)','ee16f27b3ee76322bbf0db3e86d5c740'),
    ('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)','c6f45ff5fcc11c39414bb61df595a963')
  ) as inventory(signature, fingerprint) loop
    original := pg_get_functiondef(item.signature::regprocedure);
    baseline := replace(original,new_list,old_list);
    if md5(baseline) <> item.fingerprint then
      raise exception 'Unexpected function definition: %',item.signature;
    end if;
    candidate := replace(baseline,old_list,new_list);
    if candidate = baseline or original not in (baseline,candidate) then
      raise exception 'Unexpected allowlist: %',item.signature;
    end if;
    if original <> candidate then execute candidate; end if;
  end loop;
end;
$migration$;
commit;
