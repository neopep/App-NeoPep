-- Apply after whatsapp-grupos-independentes.candidate.sql.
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
 production_hashes text[]:=array['e6ad76c9222c5e8e81ff4e04a481918e','d6197105a0aa2d0468c8132a351d18c1','10d0224e96b54c0a431af8146b57b5e5','a3c52de0aa043f6848c7acf2419388ea'];
 staging_hashes text[]:=array['aad2d564ff2331eb4a9f1d8431dc5bdd','a66ba159bbafce52800743319297fad5','7ec9f6e8ed276af0603bc48a0ad8dcfc','bdac85519a95ccb8044897c1c9415457'];
 actual_hashes text[]:='{}';
 expected_counts integer[];
begin
 foreach signature in array signatures loop
  definition:=pg_get_functiondef(to_regprocedure(signature));
  actual_hashes:=array_append(actual_hashes,md5(definition));
 end loop;
 if actual_hashes=production_hashes then expected_counts:=array[1,7,14,1];
 elsif actual_hashes=staging_hashes then expected_counts:=array[0,5,13,1];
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
