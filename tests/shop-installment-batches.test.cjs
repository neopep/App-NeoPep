const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

const migration=fs.readFileSync('release/financeiro-01/20261130011000_shop_installment_batches.sql','utf8');
const schema=`
create role anon; create role authenticated; create role service_role;
create schema neo_private; create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table neo_private.shop_installment_config_v1(environment text primary key,auto_enabled bool default true,frequency_hours int default 24,show_enabled bool default true,checkout_verified bool default false,verified_revision text,
 last_attempt timestamptz,last_result text,last_success timestamptz,retry_after timestamptz,lease_id uuid,lease_until timestamptz,lease_revision text,lease_amounts bigint[]);
create table neo_private.shop_installment_queue_v1(environment text,amount_cents bigint,seen_at timestamptz default now(), primary key(environment,amount_cents));
create table neo_private.shop_installment_cache_v1(environment text,amount_cents bigint,account_revision text,rows jsonb,observed_at timestamptz,expires_at timestamptz,primary key(environment,amount_cents));
create table neo_private.shop_settings(singleton bool,payments_ready bool,payment_environment text,discount_mode text);
create table neo_private.shop_products(id uuid default gen_random_uuid(),price_cents bigint, active bool default true,deleted_at timestamptz,stock int default 1);
create table neo_private.shop_promotions(id uuid default gen_random_uuid(),name text,code text,kind text,value int,
 product_ids uuid[],max_discount_cents bigint,stackable bool,created_at timestamptz default now(),active bool,payment_method text,
 min_quantity int,min_subtotal_cents bigint,starts_at timestamptz,ends_at timestamptz,restricted_to_user bool);
create table neo_private.shop_payment_environments(environment text,collector_id text);
create function neo_private.shop_installment_revision_v1(text) returns text language sql as $$select 'rev'::text$$;
create function neo_private.shop_discount_plan(jsonb,jsonb) returns jsonb language sql as
 $$select jsonb_build_object('discount_cents',coalesce(sum((r->>'value')::bigint),0)) from jsonb_array_elements($2) r$$;
create function neo_private.shop_catalog_offer_v1(uuid,jsonb) returns jsonb language sql as $$select case when $1=auth.uid() and exists(select 1 from neo_private.shop_products where id=($2->>'id')::uuid and price_cents=11000)
 then jsonb_build_object('offer',jsonb_build_object('price_cents',10355)) else $2 end$$;
create function neo_private.installment_job_schedule_v1() returns bigint language plpgsql as $$
declare cfg neo_private.shop_installment_config_v1;
begin
 select * into cfg from neo_private.shop_installment_config_v1 where environment='production';
 if not (cfg.auto_enabled and (cfg.lease_until is null or cfg.lease_until<=now()) and (cfg.retry_after is null or cfg.retry_after<=now()) and (cfg.last_attempt is null or cfg.last_attempt<=now()-make_interval(hours=>cfg.frequency_hours)+interval '5 minutes')) then return null;end if;
 return 1;
end $$;
create function public.neo_shop_installments_v1(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer as $$
declare cfg neo_private.shop_installment_config_v1; env text:='production'; u uuid:=auth.uid(); offer jsonb; result jsonb;
begin
 select * into cfg from neo_private.shop_installment_config_v1 where environment=env;
 if u is null then raise exception 'Entre na conta.' using errcode='42501';end if;
 if p_action='read' then
  select coalesce(jsonb_agg(jsonb_build_object('amount_cents',c.amount_cents)),'[]') into result from neo_private.shop_installment_cache_v1 c;
  return jsonb_build_object('quotes',result);
 end if;
 return jsonb_build_object('environment',env,'show_enabled',true);
end $$;
create function public.neo_shop_installment_worker_v1(p_action text,p_payload jsonb) returns jsonb language plpgsql as $$
declare cfg neo_private.shop_installment_config_v1; env text:='production'; result text:='partial'; successes int:=1;
begin
 select * into cfg from neo_private.shop_installment_config_v1 where environment=env;
 if p_action='claim' then return '{"status":"old"}'::jsonb;end if;
 update neo_private.shop_installment_config_v1 set last_result=result,last_success=case when successes>0 then now() else last_success end where environment=env;
 return '{}'::jsonb;
end $$;
revoke all on function public.neo_shop_installments_v1(text,jsonb) from public;
grant execute on function public.neo_shop_installments_v1(text,jsonb) to authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
insert into neo_private.shop_installment_config_v1(environment,auto_enabled) values ('production',false);
insert into neo_private.shop_settings values(true,true,'production','best');
insert into neo_private.shop_payment_environments values ('production','123');
insert into neo_private.shop_products(price_cents) select n*100 from generate_series(101,125) n;
insert into neo_private.shop_promotions(name,kind,value,product_ids,active,payment_method,min_quantity,min_subtotal_cents,restricted_to_user)
 select 'fixture','fixed',645,array[id],true,'any',1,0,false from neo_private.shop_products where price_cents=11000;
insert into neo_private.shop_installment_cache_v1 values('production',10355,'rev','[{}]',now()-interval '1 hour',now()+interval '1 hour');
`;
function rows(amount){
 return [{method:'visa',issuer:'',installments:2,installment_cents:Math.ceil(amount/2),total_cents:amount,buyer_rate:0},
  {method:'master',issuer:'',installments:2,installment_cents:amount,total_cents:amount*2,buyer_rate:100}];
}
test('lotes manuais persistem, incluem promoção, retomam 429 e só finalizam ao cobrir todos',async()=>{
 const db=new PGlite();
 try{
  await db.exec(schema);
  await db.exec(migration);
  await db.exec(migration);
  const ask=async(action,payload={})=>(await db.query('select public.neo_shop_installment_batch_v2($1,$2::jsonb) result',[action,{environment:'production',...payload}])).rows[0].result;
  const status=async()=>(await db.query("select public.neo_shop_installments_v1('status','{}') result")).rows[0].result;
  const scheduled=async()=>(await db.query('select neo_private.installment_job_schedule_v1() id')).rows[0].id;
  const quotes=amounts=>amounts.map(amount=>({amount_cents:amount,rows:rows(amount)}));
  const acl=(await db.query("select has_function_privilege('authenticated','public.neo_shop_installment_batch_v2(text,jsonb)','EXECUTE') allowed")).rows[0];
  assert.equal(acl.allowed,false);
  assert.equal((await ask('claim')).status,'disabled');
  const old=(await db.query("select public.neo_shop_installment_worker_v1('claim',$1::jsonb) result",[{environment:'production',manual:true}])).rows[0].result;
  assert.deepEqual(old,{status:'running',updated:0,total:26});
  assert.equal(Number(await scheduled()),1);
  const first=await ask('claim');
  assert.equal(first.amounts.length,20);
  assert.ok(first.amounts.includes(10355));
  assert.equal((await ask('claim',{manual:true})).status,'busy');
  await assert.rejects(ask('finish',{lease:first.lease,result:'success',quotes:quotes([99999])}),/invalid_quote/);
  const done=first.amounts.slice(0,2);
  const partial=await ask('finish',{lease:first.lease,result:'rate_limited',retry_seconds:2400,quotes:quotes(done)});
  assert.deepEqual(partial,{status:'rate_limited',updated:2,total:26});
  assert.equal((await status()).cycle_updated,2);
  assert.equal(await scheduled(),null);
  assert.equal((await ask('claim')).status,'cooldown');
  assert.equal((await db.query("select last_success from neo_private.shop_installment_config_v1")).rows[0].last_success,null);
  assert.equal((await db.query("select count(*)::int n from neo_private.shop_installment_cache_v1 where amount_cents=10355")).rows[0].n,1);
  await db.exec("update neo_private.shop_installment_config_v1 set retry_after=now()-interval '1 second'");
  assert.equal(Number(await scheduled()),1);
  const second=await ask('claim');
  assert.equal(second.amounts.length,20);
  assert.ok(second.amounts.every(n=>!done.includes(n)));
  assert.deepEqual(await ask('finish',{lease:second.lease,result:'success',quotes:quotes(second.amounts)}),{status:'running',updated:22,total:26});
  const third=await ask('claim');
  assert.equal(third.amounts.length,4);
  assert.deepEqual(await ask('finish',{lease:third.lease,result:'success',quotes:quotes(third.amounts)}),{status:'success',updated:26,total:26});
  assert.equal((await status()).cycle_pending,0);
  assert.equal(await scheduled(),null);
  await db.exec("update neo_private.shop_installment_config_v1 set auto_enabled=true");
  assert.equal((await ask('claim')).status,'not_due');
  await db.exec("update neo_private.shop_installment_config_v1 set last_attempt=now()-interval '25 hours'");
  assert.equal((await ask('claim')).amounts.length,20);
 }finally{await db.close();}
});


test('leitura autenticada enfileira preço promocional autorizado e preserva cache após corrigir alias',async()=>{
 const db=new PGlite();
 try{
  await db.exec(schema);
  await db.exec(migration);
  const id=(await db.query('select id from neo_private.shop_products where price_cents=11000')).rows[0].id;
  const cached=async()=>(await db.query('select * from neo_private.shop_installment_cache_v1 order by amount_cents')).rows;
  const before=await cached();
  const payload={product_ids:[id,'00000000-0000-4000-8000-000000000002'],amounts:[10355,99999]};
  const read=()=>db.query("select public.neo_shop_installments_v1('read',$1::jsonb) result",[payload]);
  await db.exec('set role authenticated');
  await assert.rejects(read(),error=>error.code==='42702');
  await db.exec('reset role');
  const correction=fs.readFileSync('release/financeiro-01/20261130012000_shop_installment_offer_alias.sql','utf8');
  await db.exec(correction);
  await db.exec(correction);
  await db.exec('set role authenticated');
  const {rows:[{result}]}=await read();
  assert.deepEqual(result.quotes.map(q=>q.amount_cents),[10355]);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select amount_cents from neo_private.shop_installment_queue_v1')).rows,[{amount_cents:10355}]);
  assert.deepEqual(await cached(),before);
 }finally{await db.close();}
});
