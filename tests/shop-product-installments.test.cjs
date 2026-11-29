const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{transformSync}=require('esbuild');
const source=fs.readFileSync('supabase/functions/mercadopago-create/installment-policy.ts','utf8');
const m={exports:{}};new Function('module','exports',transformSync(source,{loader:'ts',format:'cjs',target:'node22'}).code)(m,m.exports);
const {paymentMethodForPolicy,providerPolicyMatches}=m.exports;
test('checkout default stays unchanged; explicit seller cap is per order',()=>{assert.equal(paymentMethodForPolicy({mode:'default'}),undefined);assert.throws(()=>paymentMethodForPolicy({mode:'buyer',free:1}),/buyer_policy_not_homologated/);assert.deepEqual(paymentMethodForPolicy({mode:'seller',free:6}),{max_installments:6,installments:{interest_free:{type:'range',values:[2,6]}}});assert.throws(()=>paymentMethodForPolicy({mode:'seller',free:13}));});
test('does not release checkout if provider fails to confirm financing policy',()=>{const policy={mode:'seller',free:6};assert.equal(providerPolicyMatches(policy,{}),false);assert.equal(providerPolicyMatches(policy,{config:{payment_method:{installments_cost:'seller',...paymentMethodForPolicy(policy)}}}),true);assert.equal(providerPolicyMatches(policy,{config:{payment_method:{installments_cost:'buyer',...paymentMethodForPolicy(policy)}}}),false);assert.equal(providerPolicyMatches({mode:'buyer',free:1},{config:{payment_method:{installments_cost:'buyer'}}}),false);assert.equal(providerPolicyMatches(policy,{config:{payment_method:paymentMethodForPolicy(policy)}}),true);});
test('profit is calculated from separately entered seller fees and recorded unit cost',()=>{const s=fs.readFileSync('dist/shop.js','utf8');const fn=new Function(s.slice(s.indexOf(' function estimateInstallmentMargin('),s.indexOf(' async function mountProductInstallment('))+'return estimateInstallmentMargin')();assert.deepEqual(fn(60000,30000,4,6),{fees:6000,net:54000,profit:24000});assert.equal(fn(60000,30000,60,50),null);});
test('SQL defaults disabled, mixed carts never inherit seller financing, no client access to order terms',()=>{const s=fs.readFileSync('release/pendencias-campanhas-20261127/shop-product-installments.candidate.sql','utf8');assert.match(s,/enabled boolean not null default false/);assert.match(s,/seller_count=n/);assert.match(s,/min\(x.free_installments\)/);assert.match(s,/revoke all on function public.neo_shop_order_installments_v1\(uuid,uuid\) from public,anon,authenticated,service_role/);assert.match(s,/grant execute on function public.neo_shop_order_installments_v1\(uuid,uuid\) to service_role/);});

test('order snapshot inherits general policy, preserves independent caps and checks provider echo',async()=>{
 const {PGlite}=require('@electric-sql/pglite');
 const db=new PGlite();
 try{
  await db.exec(`
   create schema neo_private;
   create table neo_private.shop_installment_general_v2(environment text,policy text,max_installments int,free_installments int);
   create table neo_private.shop_product_installment_v1(product_id uuid,policy text,max_installments int,free_installments int);
   create table neo_private.shop_interest_free_gate_v1(environment text,enabled boolean,verified_revision text,verified_max int);
   create function neo_private.shop_installment_revision_v1(text) returns text language sql as $$select 'synthetic'$$;
   insert into neo_private.shop_installment_general_v2 values ('test','seller',10,4);
   insert into neo_private.shop_interest_free_gate_v1 values ('test',false,'synthetic',12);
  `);
  const sql=fs.readFileSync('release/pendencias-campanhas-20261127/shop-installment-general-v2.candidate.sql','utf8');
  await db.exec(sql.slice(sql.indexOf('create function neo_private.shop_installment_configured_v2'),sql.indexOf('CREATE OR REPLACE FUNCTION public.neo_shop_product_installments_v1'))
   .replace(/^revoke .*;$/gm,''));
  const resolver=fs.readFileSync('release/pendencias-campanhas-20261127/shop-order-installment-inheritance.candidate.sql','utf8');
  await db.exec(resolver.replace(/^revoke .*;$/gm,''));
  const id='90200000-0000-4000-8000-000000000001';
  const resolve=async()=>(await db.query("select neo_private.shop_interest_free_effective_v1('test',$1::jsonb) terms",[JSON.stringify([{product_id:id}])])).rows[0].terms;
  assert.equal((await resolve()).enabled,false);
  await db.exec('update neo_private.shop_interest_free_gate_v1 set enabled=true');
  const inherited=await resolve();
  assert.equal(inherited.max,10);
  assert.equal(inherited.free,4);
  const method=paymentMethodForPolicy(inherited);
  assert.equal(method.max_installments,10);
  assert.equal(providerPolicyMatches(inherited,{config:{payment_method:method}}),true);
  assert.equal(providerPolicyMatches(inherited,{config:{payment_method:{...method,max_installments:4}}}),false);
  await db.query("insert into neo_private.shop_product_installment_v1 values ($1,'seller',8,3)",[id]);
  assert.equal((await resolve()).max,8);
  assert.equal((await resolve()).free,3);
 }finally{await db.close();}
});
