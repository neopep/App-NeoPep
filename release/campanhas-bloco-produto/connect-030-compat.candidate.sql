-- Candidate only. Pass the four reviewed fingerprints as a JSON object in
-- neopep.connect_030_contracts within the same database session.
begin;
set local lock_timeout='5s';
do $compat$
declare reviewed jsonb := nullif(current_setting('neopep.connect_030_contracts',true),'')::jsonb;
 signature text; definition text; patched text;
begin
 foreach signature in array array[
  'public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)',
  'public.neo_campaign_rich_admin_v1(text,jsonb)',
  'public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)',
  'neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'
 ] loop
  definition:=pg_get_functiondef(to_regprocedure(signature));
  if definition is null or md5(definition) is distinct from reviewed->>signature then
   raise exception 'Review Connect version gates before installing: %',signature;
  end if;
  if strpos(definition,'''0.2.30''')>0 then raise exception 'Version already registered: %',signature;end if;
  patched:=regexp_replace(definition,$regex$(\min\s*\((?:\s*'[0-9]+\.[0-9]+\.[0-9]+'\s*,)*\s*'0\.2\.29')(\s*\))$regex$,$replace$\1,'0.2.30'\2$replace$,'gi');
  if patched=definition or strpos(replace(patched,'''0.2.29'',''0.2.30''','''0.2.29'''),'''0.2.30''')>0
     or replace(patched,'''0.2.29'',''0.2.30''','''0.2.29''')<>definition then
   raise exception 'Unexpected version filter: %',signature;
  end if;
  execute patched;
 end loop;
end
$compat$;
commit;
