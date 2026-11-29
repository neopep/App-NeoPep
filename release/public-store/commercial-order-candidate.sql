-- Install after the verified catalogue and commercial account candidates.
-- Review the effective checkout lock order before granting execution.
begin;
create table neo_private.shop_public_sale_authorizations (
 product_id uuid primary key references neo_private.shop_products(id) on delete cascade,
 approved_snapshot text not null check(approved_snapshot ~ '^[a-f0-9]{64}$'),
 evidence_reference uuid not null,
 expires_at timestamptz not null
);
create table neo_private.shop_commercial_order_origins (
 order_id uuid primary key references neo_private.shop_orders(id) on delete cascade,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table neo_private.shop_public_sale_authorizations enable row level security;
alter table neo_private.shop_commercial_order_origins enable row level security;
revoke all on neo_private.shop_public_sale_authorizations, neo_private.shop_commercial_order_origins
 from public, anon, authenticated, service_role;

create function public.neo_commercial_order(p_actor uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 request_id uuid;
 result jsonb;
 saved neo_private.shop_orders%rowtype;
 entry jsonb;
 product uuid;
 replay boolean;
begin
 if actor is null or actor is distinct from p_actor
  or (auth.jwt()->>'is_anonymous') is distinct from 'false'
  or not exists(select 1 from neo_private.shop_commercial_accounts where user_id=actor) then
  raise exception 'Cadastro comercial obrigatório' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>16000
  or coalesce(p_payload->>'request_key','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
  raise exception 'Pedido inválido' using errcode='22023';
 end if;
 request_id:=(p_payload->>'request_key')::uuid;
 -- Reuse the live visibility and checkout locks in their existing order.
 perform pg_advisory_xact_lock_shared(762911001);
 perform pg_advisory_xact_lock(642917200);
 select * into saved from neo_private.shop_orders where user_id=actor and request_key=request_id;
 replay:=found;
 if replay then
  if not exists(select 1 from neo_private.shop_commercial_order_origins where order_id=saved.id) then
   raise exception 'Pedido indisponível neste contexto' using errcode='42501';
  end if;
 else
  result:=public.neo_shop('order',p_payload);
  select * into saved from neo_private.shop_orders
   where id=(result->>'id')::uuid and user_id=actor and request_key=request_id;
 end if;
 if saved.id is null or jsonb_typeof(saved.items) is distinct from 'array' or jsonb_array_length(saved.items)=0 then
  raise exception 'Pedido comercial não confirmado' using errcode='22023';
 end if;
 -- Recheck the products actually placed on the order. An exception rolls back
 -- the original order, cart, reservations and stock changes in this transaction.
 for entry in select i from jsonb_array_elements(saved.items) i order by i->>'product_id'
 loop
  product:=nullif(entry->>'product_id','')::uuid;
  if product is null then raise exception 'Produto sem autorização de venda' using errcode='42501';end if;
  perform 1 from neo_private.shop_public_sale_authorizations a
   join neo_private.shop_products p on p.id=a.product_id
   join neo_private.shop_public_verified_items v on v.product_id=p.id
   where p.id=product and a.expires_at>clock_timestamp()
    and a.approved_snapshot=neo_private.shop_public_snapshot(p)
    and jsonb_array_length(neo_private.shop_public_information(product)->'items')=1
   for share of a,v;
  if not found then raise exception 'Produto sem autorização de venda' using errcode='42501';end if;
 end loop;
 if not replay then
  insert into neo_private.shop_commercial_order_origins(order_id) values(saved.id);
 end if;
 return jsonb_build_object('id',saved.id,'status',saved.status);
end $$;

create function public.neo_commercial_order_status(p_order uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select jsonb_build_object('id',o.id,'status',o.status)
 from neo_private.shop_orders o
 join neo_private.shop_commercial_order_origins c on c.order_id=o.id
 where auth.uid() is not null and (auth.jwt()->>'is_anonymous')='false'
  and o.id=p_order and o.user_id=auth.uid();
end;
revoke all on function public.neo_commercial_order(uuid,jsonb), public.neo_commercial_order_status(uuid)
 from public, anon, authenticated, service_role;
commit;
