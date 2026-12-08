import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../dist/admin/admin-connect-ai.js',import.meta.url),'utf8');
const a='return {mount};';assert.equal(source.split(a).length,2);
const code=source.replace(a,'return {mount,mountConnections,connectionPlatform,helpLabel};');
const fixtures=[{id:'11111111-1111-4111-8111-111111111111',client_id:'https://chatgpt.com/oauth/client.json',label:'Principal',scopes:['campaigns:read','campaigns:publish'],expires_at:'2099-01-01T00:00:00Z'},{id:'22222222-2222-4222-8222-222222222222',client_id:'https://chatgpt.com/oauth/codex/client.json',label:'Desenvolvimento',scopes:['campaigns:read'],expires_at:'2099-01-01T00:00:00Z'},{id:'33333333-3333-4333-8333-333333333333',client_id:'unknown',label:'Claude (apelido não comprovado)',scopes:['campaigns:read'],expires_at:'2099-01-01T00:00:00Z',revoked_at:'2026-12-01T00:00:00Z'}];
const pause=()=>new Promise(resolve=>setImmediate(resolve));
async function setup(t,withProfile=false,loaders){
 const {document,window}=parseHTML('<html><body><dialog open><h2 id="neoConnectAITitle"></h2><details open data-connect-ai-connections><summary>Minhas conexões</summary><p role="status"></p><ul></ul></details></dialog></body></html>');
 // linkedom exposes select.value as getter-only; model the browser's native selection setter.
 const proto=Object.getPrototypeOf(document.createElement('select')),descriptor=Object.getOwnPropertyDescriptor(proto,'value');
 if(descriptor&&!descriptor.set)Object.defineProperty(proto,'value',{configurable:true,get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},set(value){for(const o of this.options){if(o.value===String(value))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
 const root=document.querySelector('dialog'),panel=root.querySelector('details');panel.open=true;
 window.confirm=()=>true;
 const ctx=vm.createContext({window,document,Date,Map,Set,Promise});vm.runInContext(code,ctx);
 const api=window.NeoAdminConnectAI,requests=[];
 const cloud={connectAIAvailable:true,user:{id:'owner',email:'fixture@example.test'},connectAIConnections:async(action,id)=>{requests.push([action,id]);return action==='list'?fixtures.map(x=>({...x})):true;},verifyConnectAISchedulingAdmin:async()=>true,connectAISchedulingOptions:async ids=>({state:'ok',options:ids.map(id=>({id,state:'eligible',autonomous:true}))})};
 if(withProfile)cloud.connectAIConnectionProfile=async(action,id,p)=>{requests.push(['profile:'+action,id,p]);return action==='list'?{contract:'connection_display_profile_v1',profiles:[{connection_id:fixtures[0].id,display_name:'Meu GPT',account_alias:'Pessoal',device_alias:'iPhone',revision:1}]}:{contract:'connection_display_profile_v1',profile:{connection_id:id,...p,revision:p.revision+1}};};
 api.mountConnections(root,cloud,loaders);panel.dispatchEvent(new window.Event('toggle'));await pause();await pause();
 const click=(label,within=root)=>[...within.querySelectorAll('button')].find(b=>b.textContent===label||b.getAttribute('aria-label')===label)?.onclick();
 const cards=()=>[...panel.querySelector('ul').children];
 return {root,panel,api,cloud,requests,click,cards,window};
}
test('cards show explicit provider identity and honest unknown account/device',async t=>{
 const s=await setup(t);assert.equal(s.cards().length,2);
 assert.match(s.cards()[0].textContent,/ChatGPT/);assert.match(s.cards()[1].textContent,/Codex/);
 assert.equal(s.api.connectionPlatform(fixtures[2]).name,'Cliente externo');
 assert.match(s.cards()[0].textContent,/fixture@example.test/);assert.match(s.cards()[0].textContent,/Não informad[ao] pelo cliente/);
 const info=s.cards()[0].querySelector('button.neo-ai-help');assert.equal(info.getAttribute('aria-expanded'),'false');info.onclick();assert.equal(info.getAttribute('aria-expanded'),'true');assert.equal(info.nextElementSibling.hidden,false);
});
test('manage each connection without repeated selection; read-only scopes never leak between cards',async t=>{
 const s=await setup(t);
 s.click('Gerenciar conexão',s.cards()[0]);await pause();s.click('Permissões');await pause();
 let detail=s.panel.querySelector('.neo-ai-connection-detail');assert.match(detail.textContent,/Principal/);assert.match(detail.textContent,/Publicar e agendar.*Concedida/);
 s.click('‹ Minhas conexões');s.click('Gerenciar conexão',s.cards()[1]);await pause();s.click('Permissões');await pause();
 detail=s.panel.querySelector('.neo-ai-connection-detail');assert.match(detail.textContent,/Desenvolvimento/);assert.doesNotMatch(detail.textContent,/Principal/);assert.match(detail.textContent,/Publicar e agendar.*Não concedida/);
 assert.equal(s.requests.filter(([a])=>a==='revoke').length,0);
});
test('inactive filters and owner change never revoke the wrong connection',async t=>{
 const s=await setup(t);const filter=s.panel.querySelector('select');filter.value='inactive';filter.onchange();assert.equal(s.cards().length,1);assert.match(s.cards()[0].textContent,/Revogada/);
 filter.value='active';filter.onchange();s.click('Gerenciar conexão',s.cards()[0]);await pause();
 s.cloud.user={id:'different',email:'other@example.test'};s.click('Revogar conexão');await pause();
 assert.equal(s.requests.filter(([a])=>a==='revoke').length,0);
});

test('profile aliases are labeled as user supplied; editing one profile never changes provider or scope',async t=>{const s=await setup(t,true);assert.match(s.cards()[0].textContent,/Meu GPT/);assert.match(s.cards()[0].textContent,/Pessoal · informada por você/);assert.match(s.cards()[0].textContent,/iPhone · informado por você/);s.click('Gerenciar conexão',s.cards()[0]);await pause();s.click('Editar identificação');const d=s.panel.querySelector('.neo-ai-connection-detail');d.querySelector('input[aria-label="Nome da conexão"]').value='Meu GPT 2';await s.click('Salvar identificação');await pause();assert.match(d.textContent,/Meu GPT 2/);const calls=s.requests.filter(x=>x[0]==='profile:save');assert.equal(calls.length,1);assert.equal(calls[0][1],fixtures[0].id);assert.deepEqual(Object.keys(calls[0][2]).sort(),['account_alias','device_alias','display_name','revision']);assert.match(d.textContent,/ChatGPT/);});

test('modules use the selected ID and stale async mounts are discarded',async t=>{
 const mounted=[],disposed=[];
 const f=(kind)=>(root,opts)=>{mounted.push([kind,opts.connectionId]);root.textContent=kind;return ()=>disposed.push([kind,opts.connectionId]);};
 let resolveAuto;
 const delayed=new Promise(resolve=>{resolveAuto=resolve;});
 const s=await setup(t,false,{devices:async()=>({mountSchedulingDevices:f('devices')}),assisted:async()=>({mountAssistedScheduleAdmin:f('assisted')}),autonomous:()=>delayed,management:async()=>({mountCampaignManagement:f('management')})});
 Object.assign(s.cloud,{schedulingDevicesBrowser:async()=>({}),autonomousScheduleBrowser:async()=>({enabled:true}),assistedScheduleBrowser:async()=>({enabled:true}),campaignManagementV82Browser:async()=>({enabled:true}),stage04Biometric:async()=>null});
 s.click('Gerenciar conexão',s.cards()[0]);await pause();s.click('Autorizações');await pause();await pause();
 s.click('‹ Minhas conexões');s.click('Gerenciar conexão',s.cards()[1]);await pause();s.click('Dispositivos');await pause();await pause();
 resolveAuto({mountAutonomousScheduleAdmin:f('autonomous')});await pause();await pause();
 assert.deepEqual(mounted,[['devices',fixtures[1].id]]);
 s.click('Operações');await pause();await pause();assert.deepEqual(mounted.at(-1),['management',fixtures[1].id]);
 s.click('‹ Minhas conexões');assert.deepEqual(disposed,[['management',fixtures[1].id]]);
});

test('explicit operational filter separates unavailable sessions without hiding them by default, revoking or merging',async t=>{
 const s=await setup(t);
 s.cloud.connectAISchedulingOptions=async ids=>({state:'ok',options:ids.map(id=>({id,state:'dedicated_unavailable'}))});
 s.click('Atualizar conexões');await pause();await pause();
 assert.equal(s.cards().length,2);
 const filter=s.panel.querySelector('select');filter.value='ready';filter.onchange();assert.equal(s.cards().length,1);assert.match(s.cards()[0].textContent,/Codex/);
 filter.value='attention';filter.onchange();
 assert.equal(s.cards().length,1);assert.match(s.cards()[0].textContent,/Principal/);assert.match(s.cards()[0].textContent,/OAuth vigente/);
 s.click('Gerenciar conexão',s.cards()[0]);await pause();
 const d=s.panel.querySelector('.neo-ai-connection-detail');assert.match(d.textContent,/validade OAuth e a sessão dedicada são independentes/);assert.match(d.textContent,/não são transferidos automaticamente/);
 assert.equal(s.requests.filter(([a])=>a==='revoke').length,0);
});

test('browser profile continuity differentiates session and stored permissions, rejects incomplete or foreign rows',async t=>{
 const s=await setup(t,true);
 const diagnostic=fixtures.map((f,i)=>({connection_id:f.id,oauth_state:i===2?'revoked':'valid',session_state:i===0?'renewal_needed':i===1?'access_valid':'inactive',stored_autonomous_grants:i===0?1:0,pending_stored_tickets:i===0?6:0}));
 let rows=diagnostic;
 const original=s.cloud.connectAIConnectionProfile;
 s.cloud.connectAIConnectionProfile=async(...args)=>({...await original(...args),continuity_contract:'connection_continuity_v1',continuity:rows});
 s.click('Atualizar conexões');await pause();await pause();
 assert.match(s.cards()[0].textContent,/Precisa de renovação/);
 assert.match(s.cards()[0].textContent,/Autorizações autônomas registradas.*1Tickets armazenados/);
 assert.match(s.cards()[0].textContent,/Tickets armazenados sem publicação.*6Gerenciar conexão/);
 assert.match(s.cards()[1].textContent,/Acesso válido/);
 const filter=s.panel.querySelector('select');filter.value='ready';filter.onchange();assert.equal(s.cards().length,1);
 filter.value='active';filter.onchange();
 rows=[...diagnostic.slice(0,2),{...diagnostic[2],connection_id:'foreign'}];
 s.click('Atualizar conexões');await pause();await pause();assert.doesNotMatch(s.cards()[0].textContent,/Tickets armazenados sem publicação/);
 assert.equal(s.requests.filter(([a])=>a==='revoke').length,0);
});

test('renewal is explicit, tied to selected connection and never revokes or creates another',async t=>{
 const s=await setup(t,true);
 const profile=s.cloud.connectAIConnectionProfile;
 s.cloud.connectAIConnectionProfile=async(...args)=>({...await profile(...args),continuity_contract:'connection_continuity_v1',continuity:fixtures.map((f,i)=>({connection_id:f.id,oauth_state:i===2?'revoked':'valid',session_state:i===0?'renewal_needed':i===1?'access_valid':'inactive',stored_autonomous_grants:i===0?1:0,pending_stored_tickets:i===0?6:0}))});
 const recovered=[];s.cloud.recoverConnectAIConnection=async id=>{recovered.push(id);return {state:'renewed',connectionId:id}};
 s.click('Atualizar conexões');await pause();await pause();
 s.click('Gerenciar conexão',s.cards()[0]);await pause();
 assert.equal(recovered.length,0);
 await s.click('Renovar sessão existente');await pause();
 assert.deepEqual(recovered,[fixtures[0].id]);assert.match(s.panel.textContent,/Sessão renovada/);
 assert.equal(s.requests.filter(([a])=>a==='revoke').length,0);
});
