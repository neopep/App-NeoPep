const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('src/cloud.js','utf8');
const method=source.match(/^ async approveConnectAI\([^\n]*\n[\s\S]*?^ \},\n/m)?.[0];
assert.ok(method);
function fixture(origin='https://connect.neopep.com.br',critical=false){
 const requests=[];
 const official=origin==='https://connect.neopep.com.br';
 const context={URL,official,location:{origin:official?'https://app.neopep.com.br':'https://teste.app.neopep.com.br'},window:{NEO_CONFIG:{campaignCriticalOAuthConsent:critical}},api:{connectAIAvailable:true},identityVersion:1,user:{id:'fixture'},need:()=>({auth:{getSession:async()=>({session:{user:{id:'fixture'},access_token:'synthetic'}})}}),ok:x=>x,connectAIHost:()=>origin,fetch:async(url,opts)=>{requests.push({url:URL.prototype.toString.call(url),opts});return {ok:true,json:async()=>({redirect:'https://fixture.invalid'})}},validateConnectAIReturn:(_target,redirect)=>redirect};
 const approve=vm.runInNewContext('({'+method+'}).approveConnectAI',context);
 return {approve,requests};
}
test('Connect AI consentimento: leitura e rascunhos são explícitos e não intercambiáveis',async()=>{
 const f=fixture(), read='scope=campaigns%3Aread', drafts='scope=campaigns%3Aread+campaigns%3Adrafts';
 await f.approve(read,'proof','expiry');
 assert.equal(f.requests[0].opts.headers['X-Neo-Consent'],'approve');
 await f.approve(drafts,'proof','expiry','approve_drafts');
 assert.equal(f.requests[1].opts.headers['X-Neo-Consent'],'approve_drafts');
 await assert.rejects(()=>f.approve(drafts,'proof','expiry'));
 await assert.rejects(()=>f.approve(read,'proof','expiry','approve_drafts'));
 await assert.rejects(()=>f.approve('scope=campaigns%3Apublish','proof','expiry','approve_drafts'));
 assert.equal(f.requests.length,2);
 const foreign=fixture('https://fixture.invalid');
 await assert.rejects(()=>foreign.approve(drafts,'proof','expiry','approve_drafts'));
 assert.equal(foreign.requests.length,0);
});

test('mídia exige consentimento explícito e origem de Produção, sem ampliar rascunhos',async()=>{
 const f=fixture(),media='scope=campaigns%3Aread+campaigns%3Adrafts+campaigns%3Amedia',drafts='scope=campaigns%3Aread+campaigns%3Adrafts';
 await assert.rejects(()=>f.approve(media,'proof','expiry'));
 await assert.rejects(()=>f.approve(media,'proof','expiry','approve_drafts'));
 await assert.rejects(()=>f.approve(drafts,'proof','expiry','approve_media'));
 await assert.rejects(()=>f.approve('scope=campaigns%3Amedia','proof','expiry','approve_media'));
 assert.equal(f.requests.length,0);
 await f.approve(media,'proof','expiry','approve_media');
 assert.equal(f.requests[0].opts.headers['X-Neo-Consent'],'approve_media');
 assert.equal(f.requests[0].opts.redirect,'error');
 const staging=fixture('https://connect-teste.neopep.com.br');
 await assert.rejects(()=>staging.approve(media,'proof','expiry','approve_media'));
 assert.equal(staging.requests.length,0);
 await staging.approve(drafts,'proof','expiry','approve_drafts');
 assert.equal(staging.requests.length,1);
});

test('App and App plus media require the exact Production consent action',async()=>{
 const f=fixture(),app='scope=campaigns%3Aread+campaigns%3Adrafts+campaigns%3Aapp-drafts';
 const combined='scope=campaigns%3Aread+campaigns%3Adrafts+campaigns%3Amedia+campaigns%3Aapp-drafts';
 await assert.rejects(()=>f.approve(combined,'proof','expiry','approve_app_drafts'));
 await assert.rejects(()=>f.approve(app,'proof','expiry','approve_app_media'));
 await f.approve(app,'proof','expiry','approve_app_drafts');
 await f.approve(combined,'proof','expiry','approve_app_media');
 assert.deepEqual(f.requests.map(x=>x.opts.headers['X-Neo-Consent']),['approve_app_drafts','approve_app_media']);
 const staging=fixture('https://connect-teste.neopep.com.br');
 await assert.rejects(()=>staging.approve(combined,'proof','expiry','approve_app_media'));
 assert.equal(staging.requests.length,0);
});

test('critical consent requires the explicit action and the Production pilot gate',async()=>{
 const critical='scope='+encodeURIComponent('campaigns:read campaigns:manage campaigns:publish connect:control');
 const disabled=fixture();
 await assert.rejects(()=>disabled.approve(critical,'proof','expiry','approve_critical'));
 const testEnvironment=fixture('https://connect-teste.neopep.com.br',true);
 await assert.rejects(()=>testEnvironment.approve(critical,'proof','expiry','approve_critical'));
 const enabled=fixture(undefined,true);
 await assert.rejects(()=>enabled.approve(critical,'proof','expiry','approve'));
 await enabled.approve(critical,'proof','expiry','approve_critical');
 assert.deepEqual(enabled.requests.map(x=>x.opts.headers['X-Neo-Consent']),['approve_critical']);
});
