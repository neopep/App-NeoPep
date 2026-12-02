const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8');
const method=source.slice(source.indexOf(' function mountConsent('),source.indexOf(' function mountKnowledge('));
assert.ok(method.includes('function mountConsent'));
function fixture({scope,env='production',duplicate=false,proof=true}){
 const origin=env==='production'?'https://app.neopep.com.br':'https://teste.app.neopep.com.br';
 const query=new URLSearchParams({scope,client_id:'fixture'});
 if(duplicate)query.append('scope',scope);
 const u=new URL(origin);u.searchParams.set('connectAiRequest',query.toString());
 if(proof)u.searchParams.set('connectAiCsrf','synthetic');
 u.searchParams.set('connectAiExpires','123');
 let click,close;const calls=[],redirects=[],history=[];
 const status={},scopeNode={},client={},approve={disabled:false,addEventListener:(_n,fn)=>{click=fn},focus:()=>{}};
 const panel={hidden:true,querySelector:s=>s==='button'?approve:s==='[role=status]'?status:s==='[data-consent-scope]'?scopeNode:client};
 const dialog={querySelector:()=>panel,addEventListener:(_n,fn)=>{close=fn},showModal:()=>{}};
 const window={location:{href:u.href,assign:s=>redirects.push(s)},history:{state:null,replaceState:(_s,_t,url)=>history.push(url)}};
 const cloud={connectAIAvailable:true,approveConnectAI:async(...args)=>{calls.push(args);return 'https://fixture.invalid'}};
 vm.runInNewContext(method+'\nmountConsent(dialog,cloud);',{URL,URLSearchParams,window,localEnvironment:env,environmentNames:{production:'Produção',test:'Teste'},dialog,cloud});
 return {approve,scopeNode,client,panel,calls,redirects,history,click,close};
}
test('interface de consentimento: ação exata, descrição crítica e recusa de solicitações inválidas',async()=>{
 const cases=[
 {scope:'campaigns:read',action:'approve'},
 {scope:'campaigns:read campaigns:drafts',action:'approve_drafts',env:'test'},
 {scope:'campaigns:read campaigns:drafts campaigns:media campaigns:app-drafts campaigns:manage campaigns:publish connect:control',action:'approve_critical'},
 {scope:'campaigns:read campaigns:publish',action:'approve_critical'},
 {scope:'campaigns:read campaigns:publish',env:'test',reject:true},
 {scope:'campaigns:read campaigns:media',reject:true},
 {scope:'campaigns:read',duplicate:true,reject:true},
 {scope:'campaigns:read',proof:false,reject:true}
 ];
 for(const c of cases){
  const f=fixture(c);assert.equal(f.approve.disabled,Boolean(c.reject),c.scope);
  await f.click();
  if(c.reject){assert.equal(f.calls.length,0);assert.equal(f.redirects.length,0);}
  else{assert.equal(f.calls.length,1);assert.equal(f.calls[0][3],c.action);assert.equal(f.redirects.length,1);}
  if(c.action==='approve_critical')assert.match(f.scopeNode.textContent,/confirmação separada/);
  f.close();assert.equal(f.panel.hidden,true);assert.equal(new URL(f.history[0]).searchParams.has('connectAiRequest'),false);
 }
});
