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
    ('neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)','31eaf19da82c3697b9010fc7fab9ef27'),
    ('neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)','337e01bc3790f19a5216c7e55589d454'),
    ('neo_private.campaign_wa_prepare_01429()','801471c4bbdafe1570e867b2f1024158'),
    ('neo_private.connect_wa_reconnect_admin(text,jsonb)','e5de43b066cb9402f774df4d6ce2d334'),
    ('neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)','d5f30da8ae41fcbf0d11568c28427aac'),
    ('public.neo_campaign_rich_admin_v1(text,jsonb)','8261b68825e37f6aa7c42cec29412efc'),
    ('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)','c396c201c39fa9e8b6968a7ee7f83e56')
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
