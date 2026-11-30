const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{transformSync}=require('esbuild');
const root='supabase/functions/shop-installment-admin/',edge=fs.readFileSync(root+'index.ts','utf8'),worker=fs.readFileSync(root+'installment-sync.ts','utf8'),normalize=fs.readFileSync(root+'installments.ts','utf8');
function load(source,require){const m={exports:{}};new Function('module','exports','require','Deno',transformSync(source,{loader:'ts',format:'cjs',target:'node22'}).code)(m,m.exports,require,{env:{get:()=> 'https://cpslafpzjtbpmoxxysaa.supabase.co'}});return m.exports}
const normal=load(normalize,()=>{}),w=load(worker,p=>p.includes('installments')?normal:{decryptKey:async()=> 'fixture-not-a-real-credential-1234'});
test('only read-only administrative production worker; no mutation endpoints',()=>{assert.match(edge,/neo_shop_financial_admin_v1/);assert.match(edge,/role.data!==true/);assert.match(edge,/body.environment!=='production'/);assert.match(worker,/if\(!manual\|\|environment!=='production'\)/);assert.doesNotMatch(worker,/\/v1\/orders|\/v1\/payments|method:\s*['"]POST|qnuluspq/);});
test('real quote path uses only GET requests, exact amount and verified collector',async()=>{const calls=[],admin={rpc:async(name,args)=>{if(name==='neo_shop_payment_credentials')return {data:{environment:'production',encrypted_access:{},validated_at:'2026-11-28',collector_id:'123'}};if(args.p_action==='claim')return {data:{status:'claimed',amounts:[99700],collector:'123',lease:'fixture'}};assert.equal(args.p_action,'finish');assert.equal(args.p_payload.result,'success');assert.equal(args.p_payload.quotes[0].amount_cents,99700);assert.equal(args.p_payload.quotes[0].rows.length,2);return {data:{status:'success'}};}};
const fetcher=async(url,opt)=>{calls.push(String(url));assert.ok(!opt.method||opt.method==='GET');if(String(url).endsWith('/users/me'))return new Response(JSON.stringify({id:123}));const u=new URL(url),method=u.searchParams.get('payment_method_id');assert.equal(u.searchParams.get('amount'),'997.00');return new Response(JSON.stringify([{payment_method_id:method,payer_costs:[{installments:1,installment_rate:0,installment_amount:997,total_amount:997}]}]));};
assert.equal((await w.syncInstallments(admin,'production',true,fetcher)).status,'success');assert.equal(calls.length,3);await assert.rejects(w.syncInstallments(admin,'production',false,fetcher));});
test('lote de 20 usa as duas bandeiras e entrega todas as cotações ao RPC',async()=>{
 const amounts=Array.from({length:20},(_,i)=>64500+i*100), seen=[];
 let finish;
 const db={rpc:async(name,{p_action,p_payload})=>{
  if(name==='neo_shop_payment_credentials')return {data:{environment:'production',encrypted_access:{},validated_at:'2026-11-28',collector_id:'123'}};
  assert.equal(name,'neo_shop_installment_batch_v2');
  if(p_action==='claim')return {data:{status:'claimed',amounts,collector:'123',lease:'fixture'}};
  finish=p_payload;return {data:{status:'running',updated:20,total:25}};
 }};
 const api=async url=>{
  if(String(url).endsWith('/users/me'))return Response.json({id:123});
  const method=url.searchParams.get('payment_method_id'),amount=Number(url.searchParams.get('amount'));
  seen.push([method,amount]);
  return Response.json([{payment_method_id:method,payer_costs:[{installments:2,installment_rate:0,installment_amount:amount/2,total_amount:amount}]}]);
 };
 assert.deepEqual(await w.syncInstallments(db,'production',true,api),{status:'running',updated:20,total:25});
 assert.equal(new Set(seen.map(JSON.stringify)).size,40);
 assert.equal(finish.quotes.length,20);
 assert.ok(finish.quotes.every(quote=>quote.rows.length===2));
});
test('HTTP 429 preserva valores completos e registra Retry-After para retomar',async()=>{
 let finish;
 const db={rpc:async(name,{p_action,p_payload})=>{
  if(name==='neo_shop_payment_credentials')return {data:{environment:'production',encrypted_access:{},validated_at:'2026-11-28',collector_id:'123'}};
  if(p_action==='claim')return {data:{status:'claimed',amounts:[64500,65000],collector:'123',lease:'fixture'}};
  finish=p_payload;return {data:{status:'rate_limited'}};
 }};
 const api=async url=>{
  if(String(url).endsWith('/users/me'))return Response.json({id:123});
  if(url.searchParams.get('amount')==='650.00')return new Response('',{status:429,headers:{'Retry-After':'2400'}});
  const method=url.searchParams.get('payment_method_id');
  return Response.json([{payment_method_id:method,payer_costs:[{installments:2,installment_rate:0,installment_amount:322.5,total_amount:645}]}]);
 };
 await w.syncInstallments(db,'production',true,api);
 assert.equal(finish.result,'rate_limited');
 assert.equal(finish.retry_seconds,2400);
 assert.deepEqual(finish.quotes.map(quote=>quote.amount_cents),[64500]);
});
