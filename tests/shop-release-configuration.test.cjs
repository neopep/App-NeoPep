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