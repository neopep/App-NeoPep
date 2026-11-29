-- Fixture sintética. Executar somente em Teste dentro da mesma transação da migração e terminar com ROLLBACK.
do $test$
declare
 actor uuid:=gen_random_uuid();
 product uuid:=gen_random_uuid();
 rule uuid:=gen_random_uuid();
 coupon uuid:=gen_random_uuid();
 coupon_code text:='QA'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
 result jsonb;
 amount bigint;
 metadata bigint;
 second_product uuid:=gen_random_uuid();
 offer jsonb;
 n int;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(actor,actor||'@example.test','{"full_name":"Fixture Financeiro"}');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active)
 values(product,'Fixture Financeiro','','QA',78899,20,true);
 insert into neo_private.shop_promotions(id,name,kind,value,product_ids,stackable)
 values(rule,'Fixture por unidade','fixed_unit',10000,array[product],true);
 update neo_private.shop_settings set shipping_ready=true where singleton;
 offer:=public.neo_shop('product_detail',jsonb_build_object('id',product))->'product'->'offer';
 if (offer->>'unit_discount_cents')::bigint is distinct from 10000 then raise exception 'missing_catalog_unit_label';end if;
 for n in 1..3 loop
  perform public.neo_shop('cart',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',product,'quantity',n))));
  result:=public.neo_shop('quote','{"state":"SP"}');
  select (x->>'amount_cents')::bigint into amount from jsonb_array_elements(result->'discounts') x where x->>'id'=rule::text;
  select (x->>'unit_discount_cents')::bigint into metadata from jsonb_array_elements(result->'discounts') x where x->>'id'=rule::text;
  if metadata is distinct from 10000 then raise exception 'missing_quote_unit_label';end if;
  if (result->>'total_cents')::bigint is distinct from (result->>'shipping_cents')::bigint+n*68899 then raise exception 'incorrect_discounted_total';end if;
  if amount is distinct from n*10000 then raise exception 'unexpected_unit_qty_%',n;end if;
 end loop;
 update neo_private.shop_promotions set kind='fixed' where id=rule;
 result:=public.neo_shop('quote','{"state":"SP"}');
 select (x->>'amount_cents')::bigint into amount from jsonb_array_elements(result->'discounts') x where x->>'id'=rule::text;
 if amount is distinct from 10000 then raise exception 'unexpected_fixed_discount';end if;
 update neo_private.shop_products set price_cents=78901 where id=product;
 result:=public.neo_shop('quote','{"state":"SP"}');
 if (result->>'subtotal_cents')::bigint is distinct from 3*78901 then raise exception 'price_not_recalculated';end if;
 update neo_private.shop_promotions set active=false where id=rule;
 insert into neo_private.shop_promotions(id,name,code,kind,value,product_ids,stackable)
 values(coupon,'Fixture Cupom',coupon_code,'fixed',11001,array[product],true);
 result:=public.neo_shop('discount_options',jsonb_build_object('state','SP','coupon_code',coupon_code,'payment_method','any'));
 select (x->>'amount_cents')::bigint into amount from jsonb_array_elements(result->'discounts') x where x->>'id'=coupon::text;
 if amount is distinct from 11001 then raise exception 'coupon_not_recalculated';end if;
 update neo_private.shop_settings set shipping_ready=true,shipping_cents=3500,shipping_by_state='{"SP":2900,"RJ":4900}'::jsonb where singleton;
 result:=public.neo_shop('quote','{"state":"SP"}');
 if (public.neo_shop('quote','{"state":"RJ"}')->>'total_cents')::bigint - (result->>'total_cents')::bigint is distinct from 2000 then
  raise exception 'shipping_not_recalculated';
 end if;
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active)
 values(second_product,'Segundo produto da fixture','','QA',50000,20,true);
 update neo_private.shop_promotions set active=true,kind='fixed_unit',product_ids=array[product,second_product] where id=rule;
 perform public.neo_shop('discount_options','{"coupon_code":"","payment_method":"any","state":"SP"}');
 perform public.neo_shop('cart',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2),jsonb_build_object('product_id',second_product,'quantity',1))));
 result:=public.neo_shop('quote','{"state":"SP"}');
 select (x->>'amount_cents')::bigint into amount from jsonb_array_elements(result->'discounts') x where x->>'id'=rule::text;
 if amount is distinct from 30000 then raise exception 'incorrect_multi_item_discount';end if;
end;
$test$;
