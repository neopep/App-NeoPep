-- Apply after the commercial catalogue and account candidates.
begin;
create function public.neo_commercial_start_cart(p_product uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 current_items jsonb;
 requested jsonb:=jsonb_build_array(jsonb_build_object('product_id',p_product,'quantity',1));
begin
 if actor is null or (auth.jwt()->>'is_anonymous') is distinct from 'false'
  or not exists(select 1 from neo_private.shop_commercial_accounts where user_id=actor) then
  raise exception 'Cadastro comercial obrigatório' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock_shared(762911001);
 perform pg_advisory_xact_lock(642917200);
 if not exists(select 1 from jsonb_array_elements(public.neo_public_commercial_catalogue_v1(p_product)->'items') i
  where i->>'id'=p_product::text and i->'available'='true'::jsonb) then
  raise exception 'Produto indisponível para compra' using errcode='42501';
 end if;
 select items into current_items from neo_private.shop_carts where user_id=actor for update;
 if current_items is not null and current_items<>'[]'::jsonb then
  if jsonb_array_length(current_items)=1 and current_items->0->>'product_id'=p_product::text
   and current_items->0->>'quantity'='1' then return current_items;end if;
  raise exception 'Existe outro carrinho aberto. Confira sua sacola antes de continuar.' using errcode='22023';
 end if;
 return public.neo_shop('cart',jsonb_build_object('items',requested));
end $$;
revoke all on function public.neo_commercial_start_cart(uuid) from public,anon,authenticated,service_role;
commit;
