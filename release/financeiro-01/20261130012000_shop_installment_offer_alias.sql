begin;
set local lock_timeout='5s';

do $migration$
declare
 definition text:=pg_get_functiondef('public.neo_shop_installments_v1(text,jsonb)'::regprocedure);
 select_old constant text:=$s$select distinct env,(offer->'offer'->>'price_cents')::bigint$s$;
 select_new constant text:=$s$select distinct env,(offers.offer->'offer'->>'price_cents')::bigint$s$;
 where_old constant text:=$s$where (offer->'offer'->>'price_cents')::bigint between 1 and 100000000$s$;
 where_new constant text:=$s$where (offers.offer->'offer'->>'price_cents')::bigint between 1 and 100000000$s$;
begin
 if position(select_new in definition)>0 and position(where_new in definition)>0
    and position(select_old in definition)=0 and position(where_old in definition)=0 then
  return;
 end if;
 if cardinality(string_to_array(definition,select_old))<>2
    or cardinality(string_to_array(definition,where_old))<>2
    or position(') offers' in definition)=0 then
  raise exception 'installment_offer_definition_changed';
 end if;
 execute replace(replace(definition,select_old,select_new),where_old,where_new);
end
$migration$;
commit;
