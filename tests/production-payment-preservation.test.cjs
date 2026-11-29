const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const shop=fs.readFileSync('dist/shop.js','utf8'),cloud=fs.readFileSync('src/cloud.js','utf8');
test('release de Produção preserva o cliente financeiro ativo e bloqueia novas operações',()=>{
 const preserved=cloud.replace(/ \/\/ BEGIN isolated (?:administrative quote|customer quote|seller tariff|private catalog backup|private review status|commercial checkout|installment demand) adapter\n[\s\S]*? \/\/ END isolated (?:administrative quote|customer quote|seller tariff|private catalog backup|private review status|commercial checkout|installment demand) adapter\n/g,'');
 const blob=crypto.createHash('sha1').update('blob '+Buffer.byteLength(preserved)+'\0').update(preserved).digest('hex');
 assert.equal(blob,'0964ce9e6cab7b7b845ccf03d2799533bfd01914');
 assert.match(shop,/const newFinancialFeatures=false;/);
 assert.doesNotMatch(cloud,/neo_commercial_order|neo_enroll_commercial_account/);
 assert.doesNotMatch(fs.readFileSync('dist/config.js','utf8'),/commercialCheckoutEnabled|publicStoreEnabled/);
 assert.doesNotMatch(preserved,/neo_shop_customer_notices_v1|neo_shop_installments_v1|neo_shop_product_installments_v1|renew:true/);
 for(const name of ['readProductInstallments','readShopNoticeSettings','readShopNoticeList','readInstallmentAdmin','changeInstallmentAdmin','mountProductInstallment','productPaymentHint','cartPaymentHint','productInstallmentEditor','shopNoticePanel','shopCustomerNoticePanel','installmentPanel','installmentSyncPanel']){
  const i=shop.indexOf('function '+name+'(');assert.ok(i>=0,name);assert.ok(shop.slice(i,i+180).includes('if(!newFinancialFeatures)return'),name);
 }
 assert.match(shop,/if\(renew&&!newFinancialFeatures\)throw Error/);
 assert.match(shop,/window\.NeoCloud\.shopPayment\(id\)/);
 assert.match(shop,/newFinancialFeatures&&manage&&o\.status==='awaiting_payment'/);
 assert.match(shop,/newFinancialFeatures&&!manage&&o\.status==='expired'/);
});

test('isolated admin adapter has no payment mutation',()=>{const a=cloud.slice(cloud.indexOf('// BEGIN isolated administrative quote adapter'),cloud.indexOf('// END isolated administrative quote adapter'));assert.match(a,/shop-installment-admin/);assert.match(a,/payload.environment!=='production'/);assert.doesNotMatch(a,/mercadopago-create|mercadopago-webhook|shopPaymentIntegration/);});

test('customer quote path is read-only and keeps other financial gates closed',()=>{assert.match(cloud,/p_action:'read',p_payload:payload/);assert.match(shop,/if\(!newFinancialFeatures\)return installmentDisplay/);assert.match(shop,/shop-installment-highlight/);});

test('novo adaptador de cotação invoca somente o endpoint de consulta',()=>{
 const block=cloud.split('// BEGIN isolated installment demand adapter')[1].split('// END isolated installment demand adapter')[0];
 assert.match(block,/invoke\('shop-integrations'/);
 assert.match(block,/action:'installment_demand'/);
 assert.doesNotMatch(block,/mercadopago-create|mercadopago-webhook|shopPayment\(/);
});
