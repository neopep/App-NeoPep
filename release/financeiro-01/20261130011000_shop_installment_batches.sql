begin;
set local lock_timeout='5s';

alter table neo_private.shop_installment_config_v1
 add column if not exists cycle_started timestamptz,
 add column if not exists cycle_revision text,
 add column if not exists cycle_total integer not null default 0,
 add column if not exists cycle_pending bigint[] not null default '{}',
 add column if not exists cycle_lease uuid,
 add column if not exists cycle_due timestamptz;

-- Unconditional storefront promotion rules use the existing exact discount planner.
-- Customer-specific storefront amounts are also registered by the authenticated read.
create or replace function neo_private.shop_installment_cycle_amounts_v2()
returns bigint[] language sql stable set search_path=pg_catalog as $$
 with products as (
  select id,price_cents,
   jsonb_build_array(jsonb_build_object('product_id',id,'quantity',1,'unit_price_cents',price_cents)) items
  from neo_private.shop_products
  where active and deleted_at is null and stock>0 and price_cents between 1 and 100000000
 ), rules as (
  select p.id,p.items,p.price_cents,r.stackable,r.created_at,r.id rule_id,
   jsonb_build_object('id',r.id,'name',r.name,'code',r.code,'kind',r.kind,'value',r.value,
    'product_ids',to_jsonb(r.product_ids),'max_discount_cents',r.max_discount_cents) rule
  from products p join neo_private.shop_promotions r on r.active and r.code is null
   and r.kind in ('percent','fixed','fixed_unit') and r.payment_method='any'
   and r.min_quantity<=1 and r.min_subtotal_cents<=p.price_cents
   and (cardinality(r.product_ids)=0 or p.id=any(r.product_ids))
   and (r.starts_at is null or r.starts_at<=now()) and (r.ends_at is null or r.ends_at>now())
   and not r.restricted_to_user
 ), promotional as (
  select price_cents-(neo_private.shop_discount_plan(items,jsonb_build_array(rule))->>'discount_cents')::bigint amount from rules
  union
  select price_cents-(neo_private.shop_discount_plan(items,jsonb_agg(rule order by created_at,rule_id))->>'discount_cents')::bigint
   from rules where stackable and exists(select 1 from neo_private.shop_settings where singleton and discount_mode='combine')
   group by id,items,price_cents
 ), eligible as (
  select price_cents::bigint amount from products
  union select amount from promotional
  union select amount_cents from neo_private.shop_installment_queue_v1
   where environment='production' and seen_at>=now()-interval '7 days'
 )
 select coalesce(array_agg(amount order by amount),'{}') from eligible where amount between 1 and 100000000
$$;
revoke all on function neo_private.shop_installment_cycle_amounts_v2() from public,anon,authenticated,service_role;

-- Share the v1 lease with demand queries. Persist the cycle independently so a
-- scheduler tick or process restart can resume without fetching finished values.
create or replace function public.neo_shop_installment_batch_v2(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare cfg neo_private.shop_installment_config_v1; rev text; collector text; batch bigint[]; remaining bigint[];
 lease uuid; item jsonb; amount bigint; outcome text; done bigint[]:='{}'; retry integer; completed boolean;
begin
 if p_payload->>'environment' is distinct from 'production' then raise exception 'invalid_environment';end if;
 perform pg_advisory_xact_lock(642917366);
 select * into strict cfg from neo_private.shop_installment_config_v1 where environment='production' for update;
 rev:=neo_private.shop_installment_revision_v1('production');

 if p_action in ('claim','enqueue') then
  if rev is null then return '{"status":"configuration_pending"}';end if;
  if not exists(select 1 from neo_private.shop_settings where singleton and payments_ready and payment_environment='production') then
   return '{"status":"disabled"}';
  end if;
  if cardinality(cfg.cycle_pending)=0 or cfg.cycle_revision is distinct from rev then
   -- Do not replace an in-flight batch tied to a previous account revision.
   if cfg.cycle_lease is not null and cfg.lease_until>now() then return '{"status":"busy"}';end if;
   if coalesce(p_payload->'manual','false'::jsonb)<>'true'::jsonb
     and cardinality(cfg.cycle_pending)=0 then
    if not cfg.auto_enabled then return '{"status":"disabled"}';end if;
    if cfg.last_attempt>now()-make_interval(hours=>cfg.frequency_hours)+interval '5 minutes' then
     return '{"status":"not_due"}';
    end if;
   end if;
   remaining:=neo_private.shop_installment_cycle_amounts_v2();
   update neo_private.shop_installment_config_v1 set
    cycle_started=now(),cycle_revision=rev,cycle_total=cardinality(remaining),cycle_pending=remaining,cycle_lease=null,
    cycle_due=case when p_payload->'manual'='true'::jsonb then greatest(now(),last_attempt+interval '30 minutes') else now() end,
    last_attempt=now(),last_result=case when cardinality(remaining)>0 then 'running' else 'no_products' end
   where environment='production' returning * into cfg;
  end if;
  if cardinality(cfg.cycle_pending)=0 then return '{"status":"no_products"}';end if;
  if p_action='enqueue' then return jsonb_build_object('status','running',
   'updated',cfg.cycle_total-cardinality(cfg.cycle_pending),'total',cfg.cycle_total);end if;
  if cfg.lease_until>now() then return '{"status":"busy"}';end if;
  if cfg.retry_after>now() or cfg.cycle_due>now() then return '{"status":"cooldown"}';end if;

  -- A normal on-demand lookup may have already refreshed this amount.
  select coalesce(array_agg(x.amount order by x.pos),'{}') into remaining
  from unnest(cfg.cycle_pending) with ordinality x(amount,pos)
  where not exists(select 1 from neo_private.shop_installment_cache_v1 c where c.environment='production'
   and c.amount_cents=x.amount and c.account_revision=rev and c.observed_at>=cfg.cycle_started and c.expires_at>now());
  if cardinality(remaining)=0 then
   update neo_private.shop_installment_config_v1 set cycle_pending='{}',cycle_lease=null,
    last_result='success',last_success=now() where environment='production';
   return jsonb_build_object('status','success','updated',cfg.cycle_total,'total',cfg.cycle_total);
  end if;
  select collector_id into collector from neo_private.shop_payment_environments where environment='production';
  lease:=gen_random_uuid();
  batch:=remaining[1:20];
  update neo_private.shop_installment_config_v1 set cycle_pending=remaining,cycle_lease=lease,lease_id=lease,
   lease_until=now()+interval '3 minutes',lease_revision=rev,lease_amounts=batch,last_result='running'
  where environment='production';
  return jsonb_build_object('status','claimed','lease',lease,'collector',collector,'amounts',batch);

 elsif p_action='finish' then
  if cfg.cycle_lease is null or cfg.lease_id is distinct from cfg.cycle_lease
    or cfg.cycle_lease is distinct from (p_payload->>'lease')::uuid or cfg.lease_until<=now() then raise exception 'lease_invalid';end if;
  outcome:=p_payload->>'result';
  if outcome is null or outcome not in ('success','partial','unsupported','rate_limited','provider_error','configuration_pending','no_options')
    then raise exception 'invalid_result';end if;
  if jsonb_typeof(p_payload->'quotes') is distinct from 'array' or jsonb_array_length(p_payload->'quotes')>20
    then raise exception 'invalid_quotes';end if;
  if rev is distinct from cfg.lease_revision or rev is null then
   outcome:='configuration_pending';
  else
   for item in select value from jsonb_array_elements(p_payload->'quotes') loop
    amount:=(item->>'amount_cents')::bigint;
    if amount is null or not amount=any(cfg.lease_amounts) or amount=any(done)
      or jsonb_typeof(item->'rows') is distinct from 'array' or jsonb_array_length(item->'rows') not between 1 and 240
      then raise exception 'invalid_quote';end if;
    if exists(select 1 from jsonb_array_elements(item->'rows') r where jsonb_typeof(r)<>'object'
      or not (r ?& array['method','issuer','installments','installment_cents','total_cents','buyer_rate'])
      or coalesce(r->>'method','') not in ('visa','master') or coalesce((r->>'installments')::int,0) not between 1 and 24
      or coalesce((r->>'installment_cents')::bigint,0)<=0 or coalesce((r->>'total_cents')::bigint,0)<amount
      or coalesce((r->>'buyer_rate')::numeric,-1) not between 0 and 1000) then raise exception 'invalid_row';end if;
    insert into neo_private.shop_installment_cache_v1(environment,amount_cents,account_revision,rows,observed_at,expires_at)
    values('production',amount,rev,item->'rows',now(),now()+make_interval(hours=>cfg.frequency_hours))
    on conflict(environment,amount_cents) do update set account_revision=excluded.account_revision,rows=excluded.rows,
     observed_at=excluded.observed_at,expires_at=excluded.expires_at;
    done:=array_append(done,amount);
   end loop;
  end if;
  if outcome='success' and cardinality(done)<>cardinality(cfg.lease_amounts) then outcome:='partial';end if;
  -- Rotate unsuccessful amounts behind those still waiting for a first attempt.
  select coalesce(array_agg(x.amount order by x.amount=any(cfg.lease_amounts),x.pos),'{}') into remaining
   from unnest(cfg.cycle_pending) with ordinality x(amount,pos) where not x.amount=any(done);
  completed:=cardinality(remaining)=0;
  retry:=greatest(1800,least(604800,coalesce((p_payload->>'retry_seconds')::int,1800)));
  update neo_private.shop_installment_config_v1 set cycle_pending=remaining,cycle_lease=null,
   last_result=case when completed then 'success' when outcome='success' then 'running' else outcome end,
   last_success=case when completed then now() else last_success end,
   retry_after=case when outcome='rate_limited' then now()+make_interval(secs=>retry)
    when outcome in ('unsupported','configuration_pending') then now()+interval '30 minutes'
    when outcome in ('provider_error','no_options') then now()+interval '5 minutes' else null end,
   lease_id=null,lease_until=null,lease_revision=null,lease_amounts='{}'
  where environment='production';
  return jsonb_build_object('status',case when completed then 'success' when outcome='success' then 'running' else outcome end,
   'updated',cfg.cycle_total-cardinality(remaining),'total',cfg.cycle_total);
 end if;
 raise exception 'invalid_action';
end $$;
revoke all on function public.neo_shop_installment_batch_v2(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_installment_batch_v2(text,jsonb) to service_role;

-- Target the installed production wrappers without replacing unrelated branches.
do $migration$
declare d text; old text;
begin
 d:=pg_get_functiondef('neo_private.installment_job_schedule_v1()'::regprocedure);
 old:='cfg.auto_enabled and (cfg.lease_until';
 if position('cardinality(cfg.cycle_pending)' in d)=0 then
  if cardinality(string_to_array(d,old))<>2 then raise exception 'schedule_definition_changed';end if;
  d:=replace(d,old,'(cfg.auto_enabled or cardinality(cfg.cycle_pending)>0) and (cfg.lease_until');
  old:='(cfg.last_attempt is null or cfg.last_attempt<=now()-make_interval(hours=>cfg.frequency_hours)+interval ''5 minutes'')';
  if cardinality(string_to_array(d,old))<>2 then raise exception 'schedule_interval_definition_changed';end if;
  execute replace(d,old,'((cardinality(cfg.cycle_pending)>0 and cfg.cycle_due<=now()) or (cardinality(cfg.cycle_pending)=0 and '||old||'))');
 end if;

 d:=pg_get_functiondef('public.neo_shop_installment_worker_v1(text,jsonb)'::regprocedure);
 old:='last_result=result,last_success=case when successes>0 then now() else last_success end';
 if position('cfg.cycle_started' in d)=0 then
  if cardinality(string_to_array(d,old))<>2 then raise exception 'legacy_finish_definition_changed';end if;
  d:=replace(d,old,'last_result=case when env=''production'' and cfg.cycle_started is not null then last_result else result end,last_success=case when successes>0 and (env<>''production'' or cfg.cycle_started is null) then now() else last_success end');
  old:=' if p_action=''claim'' then';
  if cardinality(string_to_array(d,old))<>2 then raise exception 'legacy_claim_definition_changed';end if;
  execute replace(d,old,old||E'\n  '||'if env=''production'' then return public.neo_shop_installment_batch_v2(''enqueue'',p_payload);end if;');
 end if;

 d:=pg_get_functiondef('public.neo_shop_installments_v1(text,jsonb)'::regprocedure);
 old:=' return jsonb_build_object(''environment'',env,''show_enabled''';
 if position('''cycle_total''' in d)=0 then
  if cardinality(string_to_array(d,old))<>2 then raise exception 'installment_status_definition_changed';end if;
  d:=replace(d,old,' return jsonb_build_object(''cycle_total'',cfg.cycle_total,''cycle_updated'',cfg.cycle_total-cardinality(cfg.cycle_pending),''cycle_pending'',cardinality(cfg.cycle_pending),''cycle_due'',cfg.cycle_due,''environment'',env,''show_enabled''');
  old:='  select coalesce(jsonb_agg(jsonb_build_object(''amount_cents'',c.amount_cents';
  if cardinality(string_to_array(d,old))<>2 then raise exception 'installment_read_definition_changed';end if;
  d:=replace(d,old,$read$  if jsonb_typeof(p_payload->'product_ids')='array' and jsonb_array_length(p_payload->'product_ids')<=100 then
   -- Record prices from authorized catalog offers; never enqueue a supplied amount.
   insert into neo_private.shop_installment_queue_v1(environment,amount_cents)
   select distinct env,(offer->'offer'->>'price_cents')::bigint
    from (select neo_private.shop_catalog_offer_v1(u,jsonb_build_object('id',value)) offer
     from jsonb_array_elements_text(p_payload->'product_ids')
     where value ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') offers
    where (offer->'offer'->>'price_cents')::bigint between 1 and 100000000
   on conflict(environment,amount_cents) do update set seen_at=now()
   where neo_private.shop_installment_queue_v1.seen_at<now()-interval '1 hour';
  end if;
$read$||old);
  execute d;
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
