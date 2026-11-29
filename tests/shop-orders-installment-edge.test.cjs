const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {buildSync}=require('esbuild');
const base='supabase/functions/mercadopago-create/';
const source=fs.readFileSync(base+'index.ts','utf8').replace(/^import (?!.*installment-policy).*$/gm,'');
const bundled=buildSync({stdin:{contents:source,resolveDir:base,loader:'ts'},bundle:true,write:false,format:'cjs'}).outputFiles[0].text;
const orderId='10000000-0000-4000-8000-000000000001';

async function run(mode,enabled,acknowledged,storedMatches=true,policy={mode:'seller',max:12,free:6},providerId='ORDTST01234567890'){
 const calls=[];
 const env={SHOP_APP_URL:'https://app.example.test/',MP_ACCESS_TOKEN:'fixture',MP_COLLECTOR_ID:'12',MP_MODE:mode,
  SHOP_SANDBOX_ORDER_INSTALLMENTS:String(enabled)};
 const admin={auth:{getUser:async()=>({data:{user:{id:'fixture-buyer'}}})},rpc:async(name,args)=>{
  calls.push([name,args]);
  if(name==='neo_shop_payment_claim_v2')return {data:{id:orderId,environment:mode,total_cents:1200,discount_cents:0,shipping_cents:0,email:'buyer@example.test',items:[{name:'Caderno fictício',quantity:1,unit_price_cents:1200}]}};
  if(name==='neo_shop_order_installments_v1')return {data:policy};
  return {data:true};
 }};
 const fetcher=async(url,options)=>{
  if(url.endsWith('/users/me'))return Response.json({id:12});
  if(url.endsWith('/'+providerId)){
   calls.push(['lookup']);
   const [,body]=calls.find(([name])=>name==='provider');
   return Response.json({id:providerId,external_reference:storedMatches?orderId:'another-order',
    config:{payment_method:{...body.config.payment_method,installments_cost:'seller'}}});
  }
  const body=JSON.parse(options.body);
  calls.push(['provider',body,options.headers['X-Idempotency-Key']]);
  const payment_method={...body.config.payment_method,...(acknowledged?{installments_cost:'seller'}:{})};
  return Response.json({id:providerId,external_reference:orderId,checkout_url:'https://sandbox.mercadopago.com.br/checkout',config:{payment_method}});
 };
 let handler;
 const Deno={env:{get:key=>env[key]},serve:fn=>{handler=fn}};
 new Function('Deno','createClient','fetch','module',bundled)(Deno,()=>admin,fetcher,{exports:{}});
 const response=await handler(new Request('https://edge.example.test/',{method:'POST',headers:{Origin:'https://app.example.test',Authorization:'Bearer fixture'},body:JSON.stringify({order_id:orderId})}));
 return {response,calls};
}

test('sandbox sends the server snapshot and persists only confirmed financing',async()=>{
 for(const acknowledged of [true,false]){
  const {response,calls}=await run('test',true,acknowledged);
  const [,body,key]=calls.find(([name])=>name==='provider');
  assert.deepEqual(body.config.payment_method,{max_installments:12,installments:{interest_free:{type:'range',values:[2,6]}}});
  assert.equal(key,orderId+'-installments-v1');
  assert.equal(response.status,acknowledged?200:422);
  assert.equal(calls.some(([name])=>name==='neo_shop_payment_link'),acknowledged);
 }
});

test('production and disabled sandbox retain the existing Orders payload',async()=>{
 for(const [mode,enabled] of [['production',true],['test',false]]){
  const {response,calls}=await run(mode,enabled,false);
  assert.equal(response.status,200);
  assert.equal(calls.some(([name])=>name==='neo_shop_order_installments_v1'),false);
  assert.equal(calls.find(([name])=>name==='provider')[1].config.payment_method,undefined);
 }
});

test('requires the persisted order to match before providing a payment link',async()=>{
 const {response,calls}=await run('test',true,true,false);
 assert.equal(response.status,422);
 assert.ok(calls.some(([name])=>name==='lookup'));
 assert.equal(calls.some(([name])=>name==='neo_shop_payment_link'),false);
});

test('sandbox exercises 2x, 6x, 10x and 18x total, and refuses buyer and mixed modes',async()=>{
 for(const [max,free] of [[2,2],[6,6],[10,10],[18,6]]){
  const {response,calls}=await run('test',true,true,true,{mode:'seller',max,free});
  assert.equal(response.status,200);
  assert.deepEqual(calls.find(([name])=>name==='provider')[1].config.payment_method,
   {max_installments:max,installments:{interest_free:{type:'range',values:[2,free]}}});
 }
 for(const mode of ['buyer','mixed']){
  const {response,calls}=await run('test',true,true,true,{mode,max:10,free:1});
  assert.equal(response.status,502);
  assert.equal(calls.some(([name])=>name==='provider'),false);
 }
});


test('sandbox inheritance omits payment_method and verifies the test order identity',async()=>{
 const {response,calls}=await run('test',true,false,true,{mode:'default'});
 assert.equal(response.status,200);
 assert.equal(calls.find(([name])=>name==='provider')[1].config.payment_method,undefined);
 assert.ok(calls.some(([name])=>name==='lookup'));
});

test('sandbox cannot deliver a checkout link for a live provider order',async()=>{
 const {response,calls}=await run('test',true,true,true,{mode:'seller',max:10,free:10},'ORD01234567890');
 assert.equal(response.status,422);
 assert.equal(calls.some(([name])=>name==='lookup'||name==='neo_shop_payment_link'),false);
});
