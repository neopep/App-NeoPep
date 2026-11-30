-- Production compatibility for the installed 0.2.30; no group isolation or other changes.
-- Only extend existing, audited allowlists; Teste dispatcher has no version list.
-- No gate changes, no release approval. Apply only when version 0.2.30 is ready to install.
begin;
set local lock_timeout='5s';
do $compat$
declare
 signature text; definition text; patched text; expected integer; found_count integer;
 signatures text[]:=array[
 'public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)',
 'public.neo_campaign_rich_admin_v1(text,jsonb)',
 'public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)',
 'neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'];
 production_hashes text[]:=array['e6ad76c9222c5e8e81ff4e04a481918e','36cf56f8b0685a4dab83029b464e73bb','998e30f4e90d7600df916309dbabf440','a3c52de0aa043f6848c7acf2419388ea'];
 actual_hashes text[]:='{}';
 expected_counts integer[];
begin
 foreach signature in array signatures loop
  definition:=pg_get_functiondef(to_regprocedure(signature));
  actual_hashes:=array_append(actual_hashes,md5(definition));
 end loop;
 if actual_hashes=production_hashes then expected_counts:=array[1,7,14,1];
 else raise exception 'connect_030_contract_changed';end if;
 for i in 1..array_length(signatures,1) loop
  signature:=signatures[i];expected:=expected_counts[i];
  definition:=pg_get_functiondef(to_regprocedure(signature));
  found_count:=regexp_count(definition,$regex$(\min\s*\((?:\s*'[0-9]+\.[0-9]+\.[0-9]+'\s*,)*\s*'0\.2\.29')(\s*\))$regex$,1,'i');
  if found_count<>expected or strpos(definition,'''0.2.30''')>0 then raise exception 'unexpected_version_filter: %',signature;end if;
  if expected=0 then continue;end if;
  patched:=regexp_replace(definition,$regex$(\min\s*\((?:\s*'[0-9]+\.[0-9]+\.[0-9]+'\s*,)*\s*'0\.2\.29')(\s*\))$regex$,$replace$\1,'0.2.30'\2$replace$,'gi');
  if patched=definition or replace(patched,'''0.2.29'',''0.2.30''','''0.2.29''')<>definition
  or (length(patched)-length(replace(patched,'''0.2.30''','')))/8<>expected
  then raise exception 'unexpected_version_patch: %',signature;end if;
  execute patched;
 end loop;
end
$compat$;
notify pgrst,'reload schema';
commit;
