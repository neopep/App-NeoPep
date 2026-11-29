-- Teste only: temporary classification dependency for isolated fictitious fixtures.
-- Do not apply to Production or use as the future commercial authorization contract.
begin;
do $guard$
begin
 if not exists(select 1 from neo_private.shop_settings where singleton and payment_environment='test' and payments_ready)
  or to_regclass('neo_private.shop_commercial_order_origins') is not null then
  raise exception 'O ensaio exige ambiente de teste isolado, sem pedidos comerciais';
 end if;
end $guard$;
create table neo_private.shop_sandbox_test_orders_v1 (
 order_id uuid primary key references neo_private.shop_orders(id) on delete cascade,
 expires_at timestamptz not null
);
alter table neo_private.shop_sandbox_test_orders_v1 enable row level security;
revoke all on neo_private.shop_sandbox_test_orders_v1 from public,anon,authenticated,service_role;
create function public.neo_shop_commercial_payment_route(p_order uuid,p_user uuid)
returns text language sql stable security definer set search_path=pg_catalog
begin atomic
 select case
  when o.environment='test'
   and to_regclass('neo_private.shop_commercial_order_origins') is null
   and public.neo_staging_checkout_allowed_v1(p_user) is true
   and exists(select 1 from neo_private.shop_sandbox_test_orders_v1 f
      where f.order_id=o.id and f.expires_at>statement_timestamp())
  then 'internal'
  else 'blocked'
 end
 from neo_private.shop_orders o where o.id=p_order and o.user_id=p_user;
end;
revoke all on function public.neo_shop_commercial_payment_route(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_commercial_payment_route(uuid,uuid) to service_role;
-- No fixtures authorized by this migration. No grants to public clients.
notify pgrst,'reload schema';
commit;
