const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {checkReleaseReports}=new Function(fs.readFileSync('supabase/functions/shop-integrations/seller-release-check.js','utf8').replace(/export /g,'')+'return {checkReleaseReports}')();
test('configuração inicial só após 404 e reserva explícita; preserva configuração existente',async()=>{
 let configured=false,posts=[],reservations=0;const columns='DATE SOURCE_ID EXTERNAL_REFERENCE RECORD_TYPE DESCRIPTION GROSS_AMOUNT NET_CREDIT_AMOUNT NET_DEBIT_AMOUNT MP_FEE_AMOUNT FINANCING_FEE_AMOUNT INSTALLMENTS PAYMENT_METHOD SHIPPING_FEE_AMOUNT TAXES_AMOUNT COUPON_AMOUNT'.split(' ').map(key=>({key}));
 const res=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const f=async(url,opt)=>{if(url.endsWith('/users/me'))return res({id:12});if(url.endsWith('/list'))return res([]);if(url.endsWith('/config')){if(opt.method==='POST'){posts.push(JSON.parse(opt.body));configured=true;return res({},201)}return configured?res({columns}):res({},404)}throw Error('unexpected');};
 const cfg={mode:'production',collector:'12',access:'fixture'},e=[{order_id:'fixture'}],reserve=async()=>{reservations++;return {status:'reserved'}};
 assert.equal((await checkReleaseReports(cfg,e,f,async()=>({status:'already_requested'}),reserve)).status,'report_pending');
 assert.equal(posts.length,1);assert.equal(posts[0].frequency.type,'daily');assert.equal(posts[0].notification_email_list,undefined);assert.equal(posts[0].sftp_info,undefined);
 await checkReleaseReports(cfg,e,f,async()=>({status:'already_requested'}),reserve);
 assert.equal(posts.length,1);assert.equal(reservations,1);
});
test('diagnóstico sanitizado diferencia falha de criação e limitação na leitura posterior', async t => {
 const warn=t.mock.method(console,'warn',()=>{});
 const cfg={mode:'production',collector:'12',access:'fixture'};
 for(const [createStatus,readStatus,stage,httpStatus,result] of [
  [403,404,'create',403,'configuration_unavailable'],
  [201,429,'read_after_create',429,'rate_limited']
 ]){
  let posted=false;
  const fetcher=async (url,opt)=>{
   if(url.endsWith('/users/me'))return Response.json({id:12});
   if(url.endsWith('/list'))return Response.json([]);
   assert.ok(url.endsWith('/config'));
   if(opt.method==='POST'){
    assert.equal(posted,false);
    posted=true;
    return new Response('fixture sensitive body',{status:createStatus});
   }
   return new Response('fixture sensitive body',{status:posted?readStatus:404});
  };
  const status=await checkReleaseReports(cfg,[{}],fetcher,()=>assert.fail('geração indevida'),async()=>({status:'reserved'}));
  assert.equal(status.status,result);
  assert.deepEqual(warn.mock.calls.at(-1).arguments,['mercadopago_release_configuration',stage,httpStatus]);
 }
});

test('consulta isolada usa somente GET e retorna status sem corpo do provedor',async()=>{
 const source=fs.readFileSync('supabase/functions/shop-integrations/seller-release-check.js','utf8');
 const read=new Function(source.replace(/export /g,'')+'return readReleaseConfiguration')();
 const calls=[];
 const diagnostic=await read({mode:'production',collector:'12',access:'fixture'},async(url,options)=>{
  calls.push([url,options.method]);
  return url.endsWith('/users/me')?Response.json({id:12}):new Response('fixture private',{status:404});
 });
 assert.deepEqual(diagnostic,{status:'configuration_unavailable',http_status:404});
 assert.deepEqual(calls,[
  ['https://api.mercadopago.com/users/me','GET'],
  ['https://api.mercadopago.com/v1/account/release_report/config','GET']
 ]);
});
