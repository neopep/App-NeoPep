const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('src/cloud.js','utf8');
const method=source.match(/^ async approveConnectAI\([^\n]*\n[\s\S]*?^ \},\n/m)?.[0];
assert.ok(method);
function fixture(origin='https://connect.neopep.com.br'){
 const requests=[];
 const context={URL,api:{connectAIAvailable:true},identityVersion:1,user:{id:'fixture'},need:()=>({auth:{getSession:async()=>({session:{user:{id:'fixture'},access_token:'synthetic'}})}}),ok:x=>x,connectAIHost:()=>origin,fetch:async(url,opts)=>{requests.push({url:URL.prototype.toString.call(url),opts});return {ok:true,json:async()=>({redirect:'https://fixture.invalid'})}},validateConnectAIReturn:(_target,redirect)=>redirect};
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

test('consentimento integral: todas as combinações canônicas, ações exatas e isolamento de ambiente',async()=>{
 const order=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts','campaigns:manage','campaigns:publish','connect:control'];
 const prod=fixture(),stage=fixture('https://connect-teste.neopep.com.br'),foreign=fixture('https://fixture.invalid');
 let accepted=0;
 for(let mask=0;mask<64;mask++){
  const s=[order[0],...order.slice(1).filter((_,i)=>mask&(1<<i))],q=new URLSearchParams({scope:s.join(' ')}).toString();
  const [read,drafts,media,app,manage,publish,control]=order.map(x=>s.includes(x));
  const critical=manage||publish||control, valid=(!(media||app)||drafts);
  const action=critical?'approve_critical':app?(media?'approve_app_media':'approve_app_drafts'):media?'approve_media':drafts?'approve_drafts':'approve';
  if(valid){await prod.approve(q,'proof','expiry',action);accepted++;assert.equal(prod.requests.at(-1).opts.headers['X-Neo-Consent'],action);}
  else await assert.rejects(()=>prod.approve(q,'proof','expiry',action));
  await assert.rejects(()=>prod.approve(q,'proof','expiry',action==='approve'?'approve_critical':'approve'));
  if(valid&&!critical&&!media&&!app)await stage.approve(q,'proof','expiry',action);
  else await assert.rejects(()=>stage.approve(q,'proof','expiry',action));
  await assert.rejects(()=>foreign.approve(q,'proof','expiry',action));
 }
 assert.equal(accepted,40);assert.equal(prod.requests.length,40);assert.equal(stage.requests.length,2);assert.equal(foreign.requests.length,0);
 for(const scope of ['campaigns:read campaigns:read','campaigns:read unknown','campaigns:drafts campaigns:read','campaigns:read  campaigns:drafts','campaigns:publish']){
  await assert.rejects(()=>prod.approve(new URLSearchParams({scope}).toString(),'proof','expiry','approve_critical'));
 }
 await assert.rejects(()=>prod.approve('scope=campaigns%3Aread&scope=campaigns%3Aread','proof','expiry','approve'));
 assert.equal(prod.requests.length,40);
});
