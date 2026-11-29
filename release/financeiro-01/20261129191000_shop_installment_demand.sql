begin;
set local lock_timeout='5s';
create function public.neo_shop_installment_demand_v1(p_amount bigint,p_product uuid default null,p_state text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 env text;
 cfg neo_private.shop_installment_config_v1;
 rev text;
 collector text;
 lease uuid;
 offer jsonb;
 product neo_private.shop_products;
begin
 if actor is null then raise exception 'authentication_required' using errcode='42501';end if;
 if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'installments_input' using errcode='22023';end if;
 if p_product is not null then
  select * into product from neo_private.shop_products
   where id=p_product and active and deleted_at is null and stock>0;
  if not found or neo_private.shop_product_blocked(actor,p_product) then
   raise exception 'installments_product_unavailable' using errcode='42501';
  end if;
  offer:=neo_private.shop_catalog_offer_v1(actor,jsonb_build_object('id',p_product));
  if p_amount is distinct from coalesce((offer#>>'{offer,price_cents}')::bigint,product.price_cents::bigint) then
   raise exception 'installments_amount_changed' using errcode='22023';
  end if;
 else
  offer:=public.neo_shop('quote',case when p_state is null then '{}'::jsonb else jsonb_build_object('state',p_state) end);
  if p_amount is distinct from (offer->>'total_cents')::bigint
  or coalesce(jsonb_array_length(offer->'items'),0)=0 or coalesce((offer->>'shipping_ready')::boolean,false)=false then
   raise exception 'installments_cart_changed' using errcode='22023';
  end if;
 end if;
 select payment_environment into env from neo_private.shop_settings where singleton and payments_ready;
 if env is null then return '{"status":"disabled"}';end if;
 perform pg_advisory_xact_lock(642917366);
 select * into cfg from neo_private.shop_installment_config_v1 where environment=env for update;
 rev:=neo_private.shop_installment_revision_v1(env);
 if cfg.show_enabled is distinct from true or not cfg.auto_enabled or rev is null then return '{"status":"disabled"}';end if;
 if exists(select 1 from neo_private.shop_installment_cache_v1
   where environment=env and account_revision=rev and amount_cents=p_amount and expires_at>now()) then
  return '{"status":"cached"}';
 end if;
 if cfg.retry_after>now() or exists(select 1 from neo_private.shop_installment_queue_v1
   where environment=env and amount_cents=p_amount and attempted_at>now()-interval '5 minutes') then
  return '{"status":"cooldown"}';
 end if;
 if cfg.lease_until>now() then return '{"status":"busy"}';end if;
 if not neo_private.take_limit('shop_installment_demand',12,3600) then return '{"status":"cooldown"}';end if;
 if (select count(*) from neo_private.shop_installment_queue_v1
   where environment=env and attempted_at>now()-interval '1 minute')>=6 then return '{"status":"cooldown"}';end if;
 select collector_id into collector from neo_private.shop_payment_environments where environment=env;
 if collector is null then return '{"status":"disabled"}';end if;
 insert into neo_private.shop_installment_queue_v1(environment,amount_cents,attempted_at)
 values(env,p_amount,now()) on conflict(environment,amount_cents)
 do update set seen_at=now(),attempted_at=now();
 lease:=gen_random_uuid();
 update neo_private.shop_installment_config_v1 set lease_id=lease,lease_until=now()+interval '3 minutes',
  lease_revision=rev,lease_amounts=array[p_amount] where environment=env;
 return jsonb_build_object('status','claimed','environment',env,'lease',lease,'revision',rev,
  'collector',collector,'amounts',jsonb_build_array(p_amount));
end;
$$;
-- Only the Edge worker can claim. The verified customer is forwarded below
-- via a separate database entry point only when the Edge has checked Auth.
revoke all on function public.neo_shop_installment_demand_v1(bigint,uuid,text) from public,anon,authenticated,service_role;
create function public.neo_shop_installment_demand_edge_v1(p_actor uuid,p_environment text,p_amount bigint,p_product uuid default null,p_state text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 if p_environment not in ('production','test') or not exists(select 1 from neo_private.shop_settings where singleton and payment_environment=p_environment) then
  raise exception 'installments_environment' using errcode='42501';
 end if;
 if p_actor is null then raise exception 'authentication_required' using errcode='42501';end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
 return public.neo_shop_installment_demand_v1(p_amount,p_product,p_state);
end;
$$;
revoke all on function public.neo_shop_installment_demand_edge_v1(uuid,text,bigint,uuid,text) from public,anon,authenticated;
grant execute on function public.neo_shop_installment_demand_edge_v1(uuid,text,bigint,uuid,text) to service_role;
commit;
