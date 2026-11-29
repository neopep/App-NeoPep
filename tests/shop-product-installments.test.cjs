const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{transformSync}=require('esbuild');
const source=fs.readFileSync('supabase/functions/mercadopago-create/installment-policy.ts','utf8');
const m={exports:{}};new Function('module','exports',transformSync(source,{loader:'ts',format:'cjs',target:'node22'}).code)(m,m.exports);
const {paymentMethodForPolicy,providerPolicyMatches}=m.exports;
test('checkout default stays unchanged; explicit seller cap is per order',()=>{assert.equal(paymentMethodForPolicy({mode:'default'}),undefined);assert.throws(()=>paymentMethodForPolicy({mode:'buyer',free:1}),/buyer_policy_not_homologated/);assert.deepEqual(paymentMethodForPolicy({mode:'seller',free:6}),{max_installments:6,installments:{interest_free:{type:'range',values:[2,6]}}});assert.throws(()=>paymentMethodForPolicy({mode:'seller',free:13}));});
test('does not release checkout if provider fails to confirm financing policy',()=>{const policy={mode:'seller',free:6};assert.equal(providerPolicyMatches(policy,{}),false);assert.equal(providerPolicyMatches(policy,{config:{payment_method:{installments_cost:'seller',...paymentMethodForPolicy(policy)}}}),true);assert.equal(providerPolicyMatches(policy,{config:{payment_method:{installments_cost:'buyer',...paymentMethodForPolicy(policy)}}}),false);assert.equal(providerPolicyMatches({mode:'buyer',free:1},{config:{payment_method:{installments_cost:'buyer'}}}),false);assert.equal(providerPolicyMatches(policy,{config:{payment_method:paymentMethodForPolicy(policy)}}),false);});
test('profit is calculated from separately entered seller fees and recorded unit cost',()=>{const s=fs.readFileSync('dist/shop.js','utf8');const fn=new Function(s.slice(s.indexOf(' function estimateInstallmentMargin('),s.indexOf(' async function mountProductInstallment('))+'return estimateInstallmentMargin')();assert.deepEqual(fn(60000,30000,4,6),{fees:6000,net:54000,profit:24000});assert.equal(fn(60000,30000,60,50),null);});
test('SQL defaults disabled, mixed carts never inherit seller financing, no client access to order terms',()=>{const s=fs.readFileSync('release/pendencias-campanhas-20261127/shop-product-installments.candidate.sql','utf8');assert.match(s,/enabled boolean not null default false/);assert.match(s,/seller_count=n/);assert.match(s,/min\(x.free_installments\)/);assert.match(s,/revoke all on function public.neo_shop_order_installments_v1\(uuid,uuid\) from public,anon,authenticated,service_role/);assert.match(s,/grant execute on function public.neo_shop_order_installments_v1\(uuid,uuid\) to service_role/);});

test('máximo total de 12 parcelas preserva a faixa sem juros até 6',()=>{
 const policy={mode:'seller',max:12,free:6};
 const method=paymentMethodForPolicy(policy);
 assert.deepEqual(method,{max_installments:12,installments:{interest_free:{type:'range',values:[2,6]}}});
 assert.equal(providerPolicyMatches(policy,{config:{payment_method:method}}),false);
 assert.equal(providerPolicyMatches(policy,{config:{payment_method:{...method,installments_cost:'seller'}}}),true);
 assert.equal(providerPolicyMatches(policy,{config:{payment_method:{...method,installments_cost:'seller',max_installments:6}}}),false);
 assert.throws(()=>paymentMethodForPolicy({...policy,max:5}),/installment_policy_invalid/);
});

test('admin reference simulates the discounted price and marks financing beyond the selected limit',()=>{
 const shop=fs.readFileSync('dist/shop.js','utf8');
 const table=new Function('C','e',shop.slice(shop.indexOf(' function estimateInstallmentMargin('),shop.indexOf(' async function mountProductInstallment('))+'return sellerReferenceTable')({money:String},String);
 const html=table(10000,5000);
 assert.match(html,/<td>10x<\/td><td>16,82%<\/td><td>299<\/td><td>1682<\/td><td>8019<\/td><td>3019/);
 assert.match(html,/18x · fora do limite atual/);
 assert.equal((html.match(/<tbody>/g)||[]).length,1);
 assert.match(table(10000,null),/Custo não informado/);
});
