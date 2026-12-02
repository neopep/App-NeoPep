const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('src/cloud.js','utf8');
const method=source.match(/^ async approveConnectAI\([^\n]*\n[\s\S]*?^ \},\n/m)?.[0];assert.ok(method);
function fixture({available=true,origin='https://connect.neopep.com.br',wrongOwner=false,error=false}={}){
 const requests=[],logins=[],clients=[];
 const context={URL,api:{connectAIAvailable:true,connectAIDedicatedAvailable:available},identityVersion:1,user:{id:'fixture',email:'fixture@example.invalid'},need:()=>({auth:{getSession:async()=>({session:{user:{id:'fixture'},access_token:'browser-access'}})}}),ok:x=>x,connectAIHost:()=>origin,config:{captchaRequired:true,supabaseUrl:'https://fixture.invalid',supabasePublishableKey:'public-fixture'},
 createClient:(url,key,options)=>{clients.push(options);return {auth:{signInWithPassword:async args=>{logins.push(args);return error?{error:Error('fixture')}:{data:{session:{user:{id:wrongOwner?'other':'fixture'},access_token:'dedicated-access',refresh_token:'dedicated-refresh'}}}}}}},
 fetch:async(url,opts)=>{requests.push({url:String(url),opts});return {ok:true,json:async()=>({redirect:'https://fixture.invalid'})}},validateConnectAIReturn:(_target,redirect)=>redirect};
 return {approve:vm.runInNewContext('({'+method+'}).approveConnectAI',context),requests,logins,clients};
}
test('login dedicado exige CAPTCHA, mantém sessão independente e envia apenas credenciais ao host oficial',async()=>{
 const f=fixture(),query='scope=campaigns%3Aread';
 await assert.rejects(()=>f.approve(query,'proof','expiry','approve','fixture-password'));
 assert.equal(f.logins.length,0);
 await f.approve(query,'proof','expiry','approve','fixture-password','fixture-captcha');
 assert.equal(f.logins[0].options.captchaToken,'fixture-captcha');
 const auth=f.clients[0].auth;assert.equal(auth.persistSession,false);assert.equal(auth.autoRefreshToken,false);assert.equal(auth.detectSessionInUrl,false);
 const req=f.requests[0];assert.match(req.url,/^https:\/\/connect\.neopep\.com\.br\/oauth\/authorize\?/);assert.equal(req.opts.redirect,'error');
 assert.equal(req.opts.headers.Authorization,'Bearer browser-access');assert.equal(req.opts.headers['X-Neo-Session-Mode'],'dedicated');
 assert.deepEqual(JSON.parse(req.opts.body),{accessToken:'dedicated-access',refreshToken:'dedicated-refresh'});
 assert.ok(!JSON.stringify(req).includes('fixture-password'));assert.ok(!JSON.stringify(req).includes('fixture-captcha'));
});
test('login dedicado recusa titular diferente, falha, flag fechada e mantém opção legada',async()=>{
 const q='scope=campaigns%3Aread';
 for(const options of [{wrongOwner:true},{error:true},{available:false},{origin:'https://fixture.invalid',available:false}]){
  const f=fixture(options);await assert.rejects(()=>f.approve(q,'proof','expiry','approve','fixture-password','fixture-captcha'));assert.equal(f.requests.length,0);
 }
 const f=fixture();await f.approve(q,'proof','expiry');assert.equal(f.logins.length,0);assert.equal(f.requests[0].opts.body,undefined);assert.equal(f.requests[0].opts.headers['X-Neo-Session-Mode'],undefined);
});
test('CAPTCHA oficial no admin e opt-in separado da autorização legada',()=>{
 const html=fs.readFileSync('dist/admin/index.html','utf8'),ui=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8');
 assert.match(html,/script-src 'self' https:\/\/challenges\.cloudflare\.com/);
 assert.match(html,/frame-src 'self' https:\/\/challenges\.cloudflare\.com/);
 assert.match(ui,/choice\.checked=false/);assert.match(ui,/args\.push\(password\.value,token\)/);assert.match(ui,/window\.turnstile\.remove\(widget\)/);
});
