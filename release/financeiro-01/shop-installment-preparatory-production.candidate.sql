-- Production preparatory configuration only; no order table, trigger, payment or webhook changes.
create table neo_private.shop_product_installment_v1(
 product_id uuid primary key references neo_private.shop_products(id) on delete cascade,
 policy text not null check(policy in ('default','buyer','seller')),
 free_installments int not null default 1 check(free_installments between 1 and 12),
 check((policy='seller' and free_installments>=2) or (policy<>'seller' and free_installments=1)),
 updated_at timestamptz not null default now()
);
create table neo_private.shop_interest_free_gate_v1(
 environment text primary key check(environment in ('test','production')),
 verified_revision text,
 verified_max int not null default 1 check(verified_max between 1 and 12),
 enabled boolean not null default false
);
insert into neo_private.shop_interest_free_gate_v1(environment) values ('test'),('production');
alter table neo_private.shop_product_installment_v1 enable row level security;
alter table neo_private.shop_interest_free_gate_v1 enable row level security;
revoke all on neo_private.shop_product_installment_v1,neo_private.shop_interest_free_gate_v1 from public,anon,authenticated,service_role;
create function neo_private.shop_interest_free_effective_v1(p_environment text,p_items jsonb)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare g neo_private.shop_interest_free_gate_v1; n int; seller_count int; buyer_count int; max_free int; rev text;
begin
 select * into g from neo_private.shop_interest_free_gate_v1 where environment=p_environment;
 rev:=neo_private.shop_installment_revision_v1(p_environment);
 if not coalesce(g.enabled,false) or rev is null or g.verified_revision is distinct from rev then return '{"mode":"default","free":1,"enabled":false}'::jsonb;end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then return '{"mode":"default","free":1,"enabled":true}'::jsonb;end if;
 select count(*),count(*) filter(where x.policy='seller'),count(*) filter(where x.policy='buyer'),min(x.free_installments)
 into n,seller_count,buyer_count,max_free
 from jsonb_array_elements(p_items) i left join neo_private.shop_product_installment_v1 x on x.product_id=(i->>'product_id')::uuid;
 if seller_count=n and max_free>=2 then
  if max_free>g.verified_max then raise exception 'Condição sem juros ainda não homologada.';end if;
  return jsonb_build_object('mode','seller','free',max_free,'enabled',true,'revision',rev);
 end if;
 if seller_count>0 or buyer_count>0 then return jsonb_build_object('mode','buyer','free',1,'enabled',true,'mixed',seller_count>0,'revision',rev);end if;
 return '{"mode":"default","free":1,"enabled":true}'::jsonb;
end $$;
revoke all on function neo_private.shop_interest_free_effective_v1(text,jsonb) from public,anon,authenticated,service_role;
create function public.neo_shop_product_installments_v1(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare u uuid:=auth.uid(); pid uuid; pol text; n int; env text; result jsonb; cost numeric; price bigint; g neo_private.shop_interest_free_gate_v1;
begin
 if u is null then raise exception 'Entre na conta.' using errcode='42501';end if;
 select payment_environment into env from neo_private.shop_settings where singleton and payments_ready;
 select * into g from neo_private.shop_interest_free_gate_v1 where environment=env;
 if p_action='read' then
  if jsonb_typeof(p_payload->'product_ids') is distinct from 'array' or jsonb_array_length(p_payload->'product_ids')>100 then raise exception 'Produtos inválidos.';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'policy',neo_private.shop_interest_free_effective_v1(env,jsonb_build_array(jsonb_build_object('product_id',p.id)))-'revision')),'[]') into result
  from neo_private.shop_products p where p.active and p.deleted_at is null and p.stock>0 and not neo_private.shop_product_blocked(u,p.id)
  and p.id in (select value::uuid from jsonb_array_elements_text(p_payload->'product_ids') where value ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
  return jsonb_build_object('products',result);
 elsif p_action='cart' then
  return neo_private.shop_interest_free_effective_v1(env,(select items from neo_private.shop_carts where user_id=u))-'revision';
 end if;
 if not exists(select 1 from neo_private.admin_members where user_id=u) then raise exception 'Acesso administrativo obrigatório.' using errcode='42501';end if;
 pid:=(p_payload->>'product_id')::uuid;
 if p_action='save' then
  perform pg_advisory_xact_lock(642917200);
  select price_cents into price from neo_private.shop_products where id=pid and deleted_at is null for update;
  if not found then raise exception 'Produto indisponível.';end if;
  pol:=p_payload->>'policy';n:=(p_payload->>'free_installments')::int;
  if pol is null or pol not in ('default','buyer','seller') or n is null or (pol='seller' and n not between 2 and 12) or (pol<>'seller' and n<>1) then raise exception 'Condição inválida.';end if;
  insert into neo_private.shop_product_installment_v1(product_id,policy,free_installments) values(pid,pol,n)
  on conflict(product_id) do update set policy=excluded.policy,free_installments=excluded.free_installments,updated_at=now();
 elsif p_action<>'admin_read' then raise exception 'Operação inválida.';end if;
 select price_cents into price from neo_private.shop_products where id=pid and deleted_at is null;
 if not found then raise exception 'Produto indisponível.';end if;
 select policy,free_installments into pol,n from neo_private.shop_product_installment_v1 where product_id=pid;
 select unit_cost_brl_cents into cost from neo_private.shop_acquisition_costs where product_id=pid order by recorded_at desc,id desc limit 1;
 return jsonb_build_object('product_id',pid,'policy',coalesce(pol,'default'),'free_installments',coalesce(n,1),'price_cents',price,'unit_cost_cents',cost,'enabled',coalesce(g.enabled and g.verified_revision=neo_private.shop_installment_revision_v1(env),false),'verified_max',coalesce(g.verified_max,1));
end $$;
revoke all on function public.neo_shop_product_installments_v1(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_product_installments_v1(text,jsonb) to authenticated;

set local lock_timeout='5s';
do $guard$ begin
 if exists(select 1 from neo_private.shop_interest_free_gate_v1 where enabled) then raise exception 'Existing policy gate must remain disabled';end if;
end $guard$;
create function neo_private.shop_installment_rule_valid_v2(pol text,mx int,n int)
returns boolean language sql immutable set search_path=pg_catalog as $$
 select coalesce((pol='default' and mx is null and n=1) or (pol='buyer' and mx between 1 and 18 and n=1) or (pol='seller' and mx between 2 and 18 and n between 2 and 12 and n<=mx),false)
$$;
revoke all on function neo_private.shop_installment_rule_valid_v2(text,int,int) from public,anon,authenticated,service_role;
create table neo_private.shop_installment_general_v2(
 environment text primary key check(environment in ('test','production')),
 policy text not null default 'default',
 max_installments int,
 free_installments int not null default 1,
 updated_at timestamptz not null default now(),
 check(neo_private.shop_installment_rule_valid_v2(policy,max_installments,free_installments))
);
insert into neo_private.shop_installment_general_v2(environment) values('test'),('production');
alter table neo_private.shop_installment_general_v2 enable row level security;
revoke all on neo_private.shop_installment_general_v2 from public,anon,authenticated,service_role;
alter table neo_private.shop_product_installment_v1 add column max_installments int;
update neo_private.shop_product_installment_v1 set max_installments=case when policy='seller' then free_installments when policy='buyer' then 12 else null end;
alter table neo_private.shop_product_installment_v1 add constraint shop_product_installment_caps_v2 check(neo_private.shop_installment_rule_valid_v2(policy,max_installments,free_installments));
create function neo_private.shop_installment_configured_v2(env text,pid uuid)
returns jsonb language sql stable set search_path=pg_catalog as $$
 select jsonb_build_object('mode',case when x.policy is null or x.policy='default' then g.policy else x.policy end,
 'max',case when x.policy is null or x.policy='default' then g.max_installments else x.max_installments end,
 'free',case when x.policy is null or x.policy='default' then g.free_installments else x.free_installments end,
 'source',case when x.policy is null or x.policy='default' then 'general' else 'product' end,
 'enabled',false)
 from neo_private.shop_installment_general_v2 g left join neo_private.shop_product_installment_v1 x on x.product_id=pid where g.environment=env
$$;
revoke all on function neo_private.shop_installment_configured_v2(text,uuid) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.neo_shop_product_installments_v1(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare u uuid:=auth.uid(); pid uuid; pol text; n int; env text; result jsonb; cost numeric; price bigint; g neo_private.shop_interest_free_gate_v1; general neo_private.shop_installment_general_v2; mx int; chosen jsonb;
begin
 if u is null then raise exception 'Entre na conta.' using errcode='42501';end if;
 select payment_environment into env from neo_private.shop_settings where singleton and payments_ready;
 select * into g from neo_private.shop_interest_free_gate_v1 where environment=env;
 if p_action='read' then
  if jsonb_typeof(p_payload->'product_ids') is distinct from 'array' or jsonb_array_length(p_payload->'product_ids')>100 then raise exception 'Produtos inválidos.';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'policy',neo_private.shop_interest_free_effective_v1(env,jsonb_build_array(jsonb_build_object('product_id',p.id)))-'revision')),'[]') into result
  from neo_private.shop_products p where p.active and p.deleted_at is null and p.stock>0 and not neo_private.shop_product_blocked(u,p.id)
  and p.id in (select value::uuid from jsonb_array_elements_text(p_payload->'product_ids') where value ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
  return jsonb_build_object('products',result);
 elsif p_action='cart' then
  return neo_private.shop_interest_free_effective_v1(env,(select items from neo_private.shop_carts where user_id=u))-'revision';
 end if;
 if not exists(select 1 from neo_private.admin_members where user_id=u) then raise exception 'Acesso administrativo obrigatório.' using errcode='42501';end if;
 if p_action in ('general_read','general_save') then
  if env is null then raise exception 'Configure o ambiente de pagamento.';end if;
  if p_action='general_save' then
   perform pg_advisory_xact_lock(642917200);
   if coalesce(g.enabled,false) then raise exception 'Suspender a homologação antes de alterar a regra.';end if;
   pol:=p_payload->>'policy';n:=(p_payload->>'free_installments')::int;mx:=(p_payload->>'max_installments')::int;
   if not neo_private.shop_installment_rule_valid_v2(pol,mx,n) then raise exception 'Condição geral inválida.';end if;
   update neo_private.shop_installment_general_v2 set policy=pol,max_installments=mx,free_installments=n,updated_at=now() where environment=env;
  end if;
  select * into general from neo_private.shop_installment_general_v2 where environment=env;
  return jsonb_build_object('policy',general.policy,'max_installments',general.max_installments,'free_installments',general.free_installments,'environment',env,'enabled',false,'status','pending_checkout_verification');
 end if;
 select * into general from neo_private.shop_installment_general_v2 where environment=env;
 pid:=(p_payload->>'product_id')::uuid;
 if p_action='save' then
  perform pg_advisory_xact_lock(642917200);
  select price_cents into price from neo_private.shop_products where id=pid and deleted_at is null for update;
  if not found then raise exception 'Produto indisponível.';end if;
  pol:=p_payload->>'policy';n:=(p_payload->>'free_installments')::int;
  if pol is null or pol not in ('default','buyer','seller') or n is null or (pol='seller' and n not between 2 and 12) or (pol<>'seller' and n<>1) then raise exception 'Condição inválida.';end if;
  if coalesce(g.enabled,false) then raise exception 'Suspender a homologação antes de alterar a regra.';end if;
  mx:=case when pol='default' then null when p_payload ? 'max_installments' then (p_payload->>'max_installments')::int when pol='seller' then n else 12 end;
  if not neo_private.shop_installment_rule_valid_v2(pol,mx,n) then raise exception 'Limites de parcelas inválidos.';end if;
  insert into neo_private.shop_product_installment_v1(product_id,policy,free_installments,max_installments) values(pid,pol,n,mx)
  on conflict(product_id) do update set policy=excluded.policy,free_installments=excluded.free_installments,max_installments=excluded.max_installments,updated_at=now();
 elsif p_action<>'admin_read' then raise exception 'Operação inválida.';end if;
 select price_cents into price from neo_private.shop_products where id=pid and deleted_at is null;
 if not found then raise exception 'Produto indisponível.';end if;
 select policy,free_installments,max_installments into pol,n,mx from neo_private.shop_product_installment_v1 where product_id=pid;
 chosen:=neo_private.shop_installment_configured_v2(env,pid);
 select unit_cost_brl_cents into cost from neo_private.shop_acquisition_costs where product_id=pid order by recorded_at desc,id desc limit 1;
 return jsonb_build_object('product_id',pid,'policy',coalesce(pol,'default'),'free_installments',coalesce(n,1),'max_installments',mx,'configured',chosen,'price_cents',price,'unit_cost_cents',cost,'enabled',coalesce(g.enabled and g.verified_revision=neo_private.shop_installment_revision_v1(env),false),'verified_max',coalesce(g.verified_max,1));
end $function$;
revoke all on function public.neo_shop_product_installments_v1(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_product_installments_v1(text,jsonb) to authenticated;
notify pgrst,'reload schema';

alter table neo_private.shop_interest_free_gate_v1 add constraint shop_installment_preparatory_only check(not enabled);
