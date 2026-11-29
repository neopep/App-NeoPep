begin;
set local lock_timeout='5s';
do $migration$
declare
 kind_constraint text;
 value_constraint text;
 definition text:=pg_get_functiondef('neo_private.shop_discount_plan(jsonb,jsonb)'::regprocedure);
 declaration_anchor text:='  base:=0;idx:=0;';
 fixed_anchor text:=$old$when 'fixed' then (rule->>'value')::bigint else 0 end$old$;
begin
 select conname into strict kind_constraint from pg_constraint
  where conrelid='neo_private.shop_promotions'::regclass and contype='c'
  and pg_get_constraintdef(oid) like '%ARRAY%''percent''%''fixed''%''tracking''%';
 select conname into strict value_constraint from pg_constraint
  where conrelid='neo_private.shop_promotions'::regclass and contype='c'
  and pg_get_constraintdef(oid) like '%''percent''%10000%''fixed''%100000000%''tracking''%';
 if cardinality(string_to_array(definition,declaration_anchor))<>2
 or cardinality(string_to_array(definition,fixed_anchor))<>2 then
  raise exception 'shop_discount_plan_unexpected_definition';
 end if;
 execute format('alter table neo_private.shop_promotions drop constraint %I, drop constraint %I',
  kind_constraint,value_constraint);
 alter table neo_private.shop_promotions
  add constraint shop_promotions_kind_v2 check(kind in ('percent','fixed','fixed_unit','tracking')),
  add constraint shop_promotions_value_v2 check(
   (kind='percent' and value between 1 and 10000)
   or (kind in ('fixed','fixed_unit') and value between 1 and 100000000)
   or (kind='tracking' and value=0 and code is not null));
 definition:=replace(definition,fixed_anchor,$new$when 'fixed' then (rule->>'value')::bigint
   when 'fixed_unit' then (rule->>'value')::bigint * (
    select coalesce(sum((item->>'quantity')::integer),0)
    from jsonb_array_elements(p_items) as items(item)
    where jsonb_array_length(rule->'product_ids')=0
       or rule->'product_ids' @> jsonb_build_array(item->>'product_id'))
   else 0 end$new$);
 execute definition;
end;
$migration$;
commit;
