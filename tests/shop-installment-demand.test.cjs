const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

test('consulta sob demanda só reserva o total da conta e deduplica a execução',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role service_role;create role anon;create role authenticated;
   create schema auth;create schema neo_private;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create table neo_private.shop_products(id uuid primary key,active boolean,deleted_at timestamptz,stock int,price_cents int);
   create table neo_private.shop_settings(singleton boolean,payment_environment text,payments_ready boolean);
   insert into neo_private.shop_settings values(true,'test',true);
   create table neo_private.shop_installment_config_v1(environment text,show_enabled boolean,auto_enabled boolean,retry_after timestamptz,lease_until timestamptz,lease_id uuid,lease_revision text,lease_amounts bigint[]);
   insert into neo_private.shop_installment_config_v1(environment,show_enabled,auto_enabled) values('test',true,true);
   create table neo_private.shop_installment_cache_v1(environment text,account_revision text,amount_cents bigint,expires_at timestamptz);
   create table neo_private.shop_installment_queue_v1(environment text,amount_cents bigint,seen_at timestamptz,attempted_at timestamptz,primary key(environment,amount_cents));
   create table neo_private.shop_payment_environments(environment text,collector_id text);
   insert into neo_private.shop_payment_environments values('test','fixture');
   create function neo_private.shop_installment_revision_v1(text) returns text language sql as $$select 'revision-fixture'$$;
   create function neo_private.take_limit(text,int,int) returns boolean language sql as $$select true$$;
   create function neo_private.shop_product_blocked(uuid,uuid) returns boolean language sql as $$select false$$;
   create function neo_private.shop_catalog_offer_v1(uuid,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
   create function public.neo_shop(text,jsonb) returns jsonb language sql as $$
    select jsonb_build_object('total_cents',case when $2->>'state'='SP' then 23400 else 20000 end,'items',jsonb_build_array(jsonb_build_object('quantity',2)),'shipping_ready',true)
   $$;
  `);
  await db.exec(fs.readFileSync('release/financeiro-01/20261129191000_shop_installment_demand.sql','utf8'));
  const id='11111111-2222-4333-8444-555555555555';
  const claim=async(amount,env='test')=>(await db.query('select public.neo_shop_installment_demand_edge_v1($1,$2,$3,null,$4) as result',[id,env,amount,'SP'])).rows[0].result;
  await db.exec('set role authenticated');
  await assert.rejects(claim(23400),/permission/);
  await db.exec('set role service_role');
  await assert.rejects(claim(23400,'production'),/environment/);
  await assert.rejects(claim(20000),/cart_changed/);
  const first=await claim(23400);
  assert.deepEqual(first.amounts,[23400]);
  assert.equal(first.environment,'test');
  assert.equal(first.status,'claimed');
  assert.equal((await claim(23400)).status,'cooldown');
  await db.exec("reset role;insert into neo_private.shop_installment_cache_v1 values('test','revision-fixture',23400,now()+interval '1 minute');set role service_role");
  assert.equal((await claim(23400)).status,'cached');
 }finally{await db.close();}
});
