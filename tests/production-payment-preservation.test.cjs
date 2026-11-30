const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const shop=fs.readFileSync('dist/shop.js','utf8'),cloud=fs.readFileSync('src/cloud.js','utf8');
test('produção preserva byte a byte o cliente publicado, fora do adaptador financeiro isolado',()=>{
 const timeout="client.rpc('neo_shop_installments_v1',{p_action:'read',p_payload:payload}).abortSignal(AbortSignal.timeout(6000))";
 assert.ok(cloud.includes(timeout));
 const preserved=cloud.replace(timeout,timeout.split('.abortSignal')[0]).replace(/ \/\/ BEGIN isolated installment demand adapter\n[\s\S]*? \/\/ END isolated installment demand adapter\n/,'');
 const blob=crypto.createHash('sha1').update('blob '+Buffer.byteLength(preserved)+'\0').update(preserved).digest('hex');
 assert.equal(blob,'ee5814f0042b77a78d73e0ae2a13676ca27430d2');
 assert.match(shop,/const newFinancialFeatures=false;/);
 assert.match(shop,/policy\?\.enabled&&/);
 for(const name of ['readInstallmentAdmin','changeInstallmentAdmin','installmentPanel','installmentSyncPanel']){
  const i=shop.indexOf('function '+name+'(');assert.ok(i>=0,name);assert.ok(shop.slice(i,i+220).includes('if(!newFinancialFeatures)return'),name);
 }
 assert.match(shop,/if\(renew&&!newFinancialFeatures\)throw Error/);
 assert.match(shop,/window\.NeoCloud\.shopPayment\(id\)/);
 assert.match(shop,/newFinancialFeatures&&manage&&o\.status==='awaiting_payment'/);
 assert.match(shop,/newFinancialFeatures&&!manage&&o\.status==='expired'/);
});
test('adaptador administrativo existente permanece isolado',()=>{const a=cloud.slice(cloud.indexOf('// BEGIN isolated administrative quote adapter'),cloud.indexOf('// END isolated administrative quote adapter'));assert.match(a,/shop-installment-admin/);assert.match(a,/payload.environment!=='production'/);assert.doesNotMatch(a,/mercadopago-create|mercadopago-webhook|shopPaymentIntegration/);});
test('cotação sob demanda e avisos usam apenas endpoints próprios',()=>{const block=cloud.split('// BEGIN isolated installment demand adapter')[1].split('// END isolated installment demand adapter')[0];assert.match(block,/invoke\('shop-integrations'/);assert.match(block,/action:'installment_demand'/);assert.match(block,/neo_shop_customer_notices_v1/);assert.match(block,/neo_shop_product_installments_v1/);assert.doesNotMatch(block,/mercadopago-create|mercadopago-webhook|shopPayment\(/);});
