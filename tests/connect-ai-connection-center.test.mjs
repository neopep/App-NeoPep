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
async function setup(t){
 const {document,window}=parseHTML('<html><body><dialog open><h2 id="neoConnectAITitle"></h2><details open data-connect-ai-connections><summary>Minhas conexões</summary><p role="status"></p><ul></ul></details></dialog></body></html>');
 // linkedom exposes select.value as getter-only; model the browser's native selection setter.
 const proto=Object.getPrototypeOf(document.createElement('select')),descriptor=Object.getOwnPropertyDescriptor(proto,'value');
 if(descriptor&&!descriptor.set)Object.defineProperty(proto,'value',{configurable:true,get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';},set(value){for(const o of this.options){if(o.value===String(value))o.setAttribute('selected','');else o.removeAttribute('selected');}}});
 const root=document.querySelector('dialog'),panel=root.querySelector('details');panel.open=true;
 window.confirm=()=>true;
 const ctx=vm.createContext({window,document,Date,Map,Set,Promise});vm.runInContext(code,ctx);
 const api=window.NeoAdminConnectAI,requests=[];
 const cloud={connectAIAvailable:true,user:{id:'owner',email:'fixture@example.test'},connectAIConnections:async(action,id)=>{requests.push([action,id]);return action==='list'?fixtures.map(x=>({...x})):true;},verifyConnectAISchedulingAdmin:async()=>true,connectAISchedulingOptions:async ids=>({state:'ok',options:ids.map(id=>({id,state:'eligible',autonomous:true}))})};
 api.mountConnections(root,cloud);panel.dispatchEvent(new window.Event('toggle'));await pause();await pause();
 const click=(label,within=root)=>[...within.querySelectorAll('button')].find(b=>b.textContent===label)?.onclick();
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
