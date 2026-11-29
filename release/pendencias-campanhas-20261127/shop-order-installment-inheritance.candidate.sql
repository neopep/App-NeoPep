-- Apply after general V2; contains no data changes or gate activation.
begin;
-- The existing order snapshot trigger calls this resolver.
create or replace function neo_private.shop_interest_free_effective_v1(p_environment text,p_items jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare gate neo_private.shop_interest_free_gate_v1; rev text; modes integer; mode text; total_cap integer; free_cap integer;
begin
 select * into gate from neo_private.shop_interest_free_gate_v1 where environment=p_environment;
 rev:=neo_private.shop_installment_revision_v1(p_environment);
 if not coalesce(gate.enabled,false) or rev is null or gate.verified_revision is distinct from rev
  or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
  return '{"mode":"default","free":1,"enabled":false}'::jsonb;
 end if;
 select count(distinct rule->>'mode'),min(rule->>'mode'),min((rule->>'max')::int),min((rule->>'free')::int)
 into modes,mode,total_cap,free_cap
 from jsonb_array_elements(p_items) item
 cross join lateral neo_private.shop_installment_configured_v2(p_environment,(item->>'product_id')::uuid) rule;
 if modes>1 then
  return jsonb_build_object('mode','buyer','free',1,'enabled',true,'mixed',true,'revision',rev);
 end if;
 if mode='seller' and (free_cap>gate.verified_max or total_cap>gate.verified_max) then
  raise exception 'Condição de parcelamento ainda não homologada.';
 end if;
 return jsonb_build_object('mode',coalesce(mode,'default'),'max',total_cap,'free',coalesce(free_cap,1),'enabled',true,'revision',rev);
end $$;
revoke all on function neo_private.shop_interest_free_effective_v1(text,jsonb) from public,anon,authenticated,service_role;
commit;
