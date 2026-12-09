const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const source=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8');
assert.equal(source.split('return {mount};').length,2);
async function setup(states,{error=false}={}){
 const {document,window}=parseHTML('<html><body><dialog open><h2 id="neoConnectAITitle"></h2><details open data-connect-ai-connections><summary>Minhas conexões</summary><p></p><ul></ul></details></dialog></body></html>');
 const dialog=document.querySelector('dialog'),details=dialog.querySelector('details');details.open=true;
 const proto=Object.getPrototypeOf(document.createElement('select')),descriptor=Object.getOwnPropertyDescriptor(proto,'value');
 if(descriptor&&!descriptor.set)Object.defineProperty(proto,'value',{configurable:true,get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},set(value){for(const o of this.options){if(o.value===String(value))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
 const rows=states.map((state,i)=>({id:'a5100000-2026-4000-8000-'+String(i+1).padStart(12,'0'),client_id:'https://chatgpt.com/oauth/client.json',label:'Fixture '+i,created_at:'2026-12-02T10:00:00Z',expires_at:'2099-01-01T00:00:00Z',scopes:['campaigns:publish']}));
 const calls=[],cloud={user:{id:'owner'},connectAIAvailable:true,connectAIConnections:async phase=>{calls.push(phase);return rows;},verifyConnectAISchedulingAdmin:async()=>true,connectAISchedulingOptions:async ids=>error?{state:'unavailable'}:{state:'ok',options:ids.map(id=>({id,state:states[rows.findIndex(r=>r.id===id)]}))},schedulingDevicesBrowser:async()=>({})};
 const loaders={devices:async()=>({mountSchedulingDevices:async(body,args)=>{calls.push(args.connectionId);body.textContent='Vincular este aparelho';}})};
 vm.runInNewContext(source.replace('return {mount};','return {mount,mountConnections};')+';window.NeoAdminConnectAI.mountConnections(dialog,cloud,loaders);',{document,window,cloud,dialog,loaders,Date,Set,Map,Promise});
 const pause=()=>new Promise(resolve=>setImmediate(resolve));
 details.dispatchEvent(new window.Event('toggle'));await pause();await pause();
 const click=(label,root=details)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label||b.getAttribute('aria-label')===label)?.onclick();
 return {details,calls,rows,click,pause,cards:()=>[...details.querySelectorAll('li.neo-ai-compact-row')]};
}
test('individual connection cards never bind automatically; devices mount only for the explicitly selected ID',async()=>{const f=await setup(['dedicated_unavailable','browser_unlinked','dedicated_unavailable']);assert.equal(f.cards().length,3);assert.deepEqual(f.calls,['list']);f.click('Gerenciar conexão',f.cards()[1]);await f.pause();f.click('Dispositivos');await f.pause();await f.pause();assert.equal(f.calls.filter(x=>x===f.rows[1].id).length,1);assert.equal(f.calls.includes(f.rows[0].id),false);assert.equal(f.calls.includes('revoke'),false);});
test('ambiguous or unavailable eligibility never selects a connection automatically',async()=>{for(const f of [await setup(['eligible','browser_unlinked']),await setup(['eligible'],{error:true})]){assert.equal(f.cards().length,f.rows.length);assert.equal(f.details.querySelector('.neo-ai-connection-detail').hidden,true);assert.deepEqual(f.calls,['list']);}});

test('eligible publishing is visible first, other connections remain accessible without automatic selection',async()=>{const f=await setup(['browser_unlinked','eligible','dedicated_unavailable']);assert.equal(f.cards().length,3);const fold=f.details.querySelector('.neo-ai-other-connections');assert.ok(fold);assert.equal(fold.hasAttribute('open'),false);assert.equal(fold.querySelectorAll('li.neo-ai-compact-row').length,2);assert.match(f.cards()[0].textContent,/Fixture 1/);assert.equal(f.details.querySelector('.neo-ai-connection-detail').hidden,true);assert.deepEqual(f.calls,['list']);});
