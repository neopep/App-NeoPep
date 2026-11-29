-- Candidate: compute a cart proposal independently of the live checkout. No gate changes.
create function neo_private.shop_installment_proposal_v3(p_rules jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $$
declare n int; seller_count int; buyer_count int; default_count int; cap int; free_cap int;
begin
 if jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules) not between 1 and 100 then raise exception 'Regras inválidas.';end if;
 if exists(select 1 from jsonb_array_elements(p_rules) r where jsonb_typeof(r) is distinct from 'object' or coalesce(neo_private.shop_installment_rule_valid_v2(r->>'mode',(r->>'max')::int,(r->>'free')::int),false)=false) then raise exception 'Regra inválida.';end if;
 select count(*),count(*) filter(where r->>'mode'='seller'),count(*) filter(where r->>'mode'='buyer'),count(*) filter(where r->>'mode'='default'),min((r->>'max')::int),min((r->>'free')::int) into n,seller_count,buyer_count,default_count,cap,free_cap from jsonb_array_elements(p_rules) r;
 if seller_count=n then return jsonb_build_object('mode','seller','max',cap,'free',least(cap,free_cap),'status','pending_checkout_verification','enabled',false);end if;
 if buyer_count=n then return jsonb_build_object('mode','buyer','max',cap,'free',1,'status','pending_checkout_verification','enabled',false);end if;
 if default_count=n then return jsonb_build_object('mode','default','max',null,'free',1,'status','provider_default','enabled',false);end if;
 -- Do not silently move financing costs onto either party in a mixed cart.
 return jsonb_build_object('mode','mixed','max',cap,'free',null,'status','requires_explicit_resolution','enabled',false);
end $$;
create function neo_private.shop_installment_cart_proposal_v3(p_environment text,p_items jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare rules jsonb;
begin
 if p_environment not in ('production','test') or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Carrinho inválido.';end if;
 if exists(select 1 from jsonb_array_elements(p_items) i where coalesce(i->>'product_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then raise exception 'Produto inválido.';end if;
 select jsonb_agg(neo_private.shop_installment_configured_v2(p_environment,(i->>'product_id')::uuid)) into rules from jsonb_array_elements(p_items) i;
 return neo_private.shop_installment_proposal_v3(rules);
end $$;
revoke all on function neo_private.shop_installment_proposal_v3(jsonb) from public,anon,authenticated,service_role;
revoke all on function neo_private.shop_installment_cart_proposal_v3(text,jsonb) from public,anon,authenticated,service_role;
