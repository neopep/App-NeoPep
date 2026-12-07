import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {mountAutonomousScheduleAdmin,matchesFutureScopeReceipt} from '../dist/admin/autonomous-schedule-admin.mjs';
const conn='22222222-2222-4222-8222-222222222222',id='11111111-1111-4111-8111-111111111111',grantId='33333333-3333-4333-8333-333333333333';
const target=conn+':120000000000@g.us';
const pause=()=>new Promise(resolve=>setImmediate(resolve));
const local=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
async function scenario(t,{capability,alterReceipt=false,enabled=true,records=[]}={}){
 const {document,window}=parseHTML('<html><body><main></main></body></html>');
 globalThis.document=document;globalThis.window=window;
 t.after(()=>{delete globalThis.document;delete globalThis.window;});
 let cap=capability;const calls=[];let prepare=0,complete=0;
 const main=document.querySelector('main');
 const dispose=mountAutonomousScheduleAdmin(main,{enabled,connectionId:conn,allowApp:true,allowFutureCampaigns:true,
 listOptions:async ch=>({campaigns:[{campaign_id:id,title:'Campanha existente'}],targets:[{id:ch==='app'?'all':target,name:'Teste'}]}),
 rpc:async(name,{p_phase,p_data})=>{
  calls.push({phase:p_phase,data:p_data});
  if(p_phase==='list')return {data:records};
  if(p_phase==='scope_capabilities'){if(cap instanceof Error)return {error:cap};return {data:cap};}
  if(p_phase==='grant_arm')return {data:{state:'armed',id:grantId,terms:alterReceipt?{...p_data.terms,max:60}:p_data.terms}};
  if(p_phase==='grant_confirm')return {data:{state:'active',id:grantId}};
  throw Error('unexpected RPC');
 },
 biometric:{cancel(){},ready:async()=>true,prepare:async()=>{prepare++;},complete:async()=>{complete++;return grantId;}},
 challengeTotp:async()=>false});
 t.after(dispose);await pause();await pause();
 const button=text=>[...main.querySelectorAll('button')].find(b=>b.textContent===text);
 const field=text=>[...main.querySelectorAll('fieldset')].find(f=>f.querySelector('legend')?.textContent===text);
 const select=(el)=>{el.checked=true;el.onchange();};
 const begin=()=>button('Nova autorização').onclick();
 const next=()=>button('Continuar').onclick();
 const setTimes=()=>{const inputs=main.querySelectorAll('input[type="datetime-local"]');inputs[0].value=local(Date.now()+3600000);inputs[1].value=local(Date.now()+7200000);main.querySelector('input[type="number"]').value='2';};
 return {main,dispose,calls,button,field,select,begin,next,setTimes,setCapability:v=>cap=v,prepared:()=>prepare,completed:()=>complete};
}
const good={contract:'future_campaigns_v1',future_campaigns:true};
test('old server, closed or unavailable: no future option; normal campaign still advances',async t=>{
 for(const cap of [undefined,{contract:'future_campaigns_v1',future_campaigns:false},new Error('unavailable')])await t.test(String(cap),async t=>{
  const s=await scenario(t,{capability:cap});s.begin();assert.equal(s.field('Campanhas futuras').hidden,true);
  s.select(s.field('Campanhas').querySelector('input[type=checkbox]'));s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();
  assert.equal(s.main.querySelector('h4').textContent,'Período e limite');assert.equal(s.calls.filter(x=>x.phase==='grant_arm').length,0);
 });
});
test('explicit future scope without existing campaign requires destination and review, then gesture',async t=>{
 const s=await scenario(t,{capability:good});s.begin();assert.equal(s.field('Campanhas futuras').hidden,false);
 const future=s.field('Campanhas futuras').querySelector('input');assert.equal(Boolean(future.checked),false);
 s.select(future);s.next();assert.equal(s.main.querySelector('h4').textContent,'Escopo');
 s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();s.setTimes();s.next();
 assert.equal(s.main.querySelector('h4').textContent,'Revisão');assert.match(s.main.textContent,/Novas campanhas criadas por esta conexão após a autorização/);
 s.next();s.main.querySelector('form').onsubmit({preventDefault(){}});await pause();await pause();
 const arm=s.calls.find(x=>x.phase==='grant_arm');assert.deepEqual(arm.data.terms.future_campaigns,['whatsapp']);assert.deepEqual(arm.data.terms.whatsapp,[]);assert.equal(s.prepared(),1);assert.equal(s.completed(),0);assert.equal(s.calls.filter(x=>x.phase==='grant_confirm').length,0);
 await s.button('Confirmar com Face ID / biometria').onclick();
 assert.equal(s.completed(),1);assert.equal(s.calls.filter(x=>x.phase==='grant_confirm').length,1);
});
test('gate closure on refresh clears future selection; mismatched receipt never prepares Face ID',async t=>{
 await t.test('refresh',async t=>{const s=await scenario(t,{capability:good});s.begin();s.select(s.field('Campanhas futuras').querySelector('input'));s.setCapability({contract:'future_campaigns_v1',future_campaigns:false});s.dispose.refresh();await pause();await pause();assert.equal(s.field('Campanhas futuras').hidden,true);assert.equal(Boolean(s.field('Campanhas futuras').querySelector('input').checked),false);});
 await t.test('receipt',async t=>{const s=await scenario(t,{capability:good,alterReceipt:true});s.begin();s.select(s.field('Campanhas futuras').querySelector('input'));s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();s.setTimes();s.next();s.next();s.main.querySelector('form').onsubmit({preventDefault(){}});await pause();await pause();assert.equal(s.prepared(),0);assert.equal(s.completed(),0);assert.equal(s.calls.filter(x=>x.phase==='grant_confirm').length,0);});
});
test('receipt compares all terms independent of object-key order',()=>{const expected={future_campaigns:['app'],app:[],targets:{app:['all']},max:1,from:'x',until:'y'};assert.equal(matchesFutureScopeReceipt(expected,{until:'y',from:'x',max:1,targets:{app:['all']},app:[],future_campaigns:['app']}),true);for(const altered of [{max:2},{targets:{app:['plan:other']}},{until:'z'},{app:[id]}])assert.equal(matchesFutureScopeReceipt(expected,{...expected,...altered}),false);});

test('indefinite option requires explicit live capability and real confirmation gesture',async t=>{
 const s=await scenario(t,{capability:{...good,indefinite_duration:true}});s.begin();s.select(s.field('Campanhas futuras').querySelector('input'));s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();
 const option=s.button('Indeterminado · até revogar');assert.equal(option.hidden,false);option.onclick();s.next();
 assert.equal(s.main.querySelector('h4').textContent,'Revisão');assert.match(s.main.textContent,/Indeterminado — até revogar ou esgotar a cota/);
 s.next();s.main.querySelector('form').onsubmit({preventDefault(){}});await pause();await pause();
 const arm=s.calls.find(x=>x.phase==='grant_arm');assert.equal(arm.data.terms.duration_mode,'until_revoked');assert.equal(arm.data.terms.until,'infinity');assert.equal(arm.data.terms.max,1);assert.equal(s.prepared(),1);assert.equal(s.completed(),0);
 await s.button('Confirmar com Face ID / biometria').onclick();assert.equal(s.completed(),1);
});
test('without explicit capability indefinite stays hidden',async t=>{const s=await scenario(t,{capability:good});s.begin();s.select(s.field('Campanhas').querySelector('input[type=checkbox]'));s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();assert.equal(s.button('Indeterminado · até revogar').hidden,true);});

test('renewable option is reviewed before Face ID; no grant without explicit opt-in',async t=>{const s=await scenario(t,{capability:{...good,indefinite_duration:true,weekly_renewable_quota:true}});s.begin();s.select(s.field('Campanhas futuras').querySelector('input'));s.select(s.field('Destinos').querySelector('input[type=checkbox]'));s.next();s.button('Indeterminado · até revogar').onclick();const label=[...s.main.querySelectorAll('label')].find(x=>x.textContent==='Renovar a cota a cada 7 dias');assert.equal(label.hidden,false);const input=label.querySelector('input');assert.equal(Boolean(input.checked),false);s.select(input);s.next();assert.match(s.main.textContent,/ocorrências por semana, sem acumular saldo/);s.next();s.main.querySelector('form').onsubmit({preventDefault(){}});await pause();await pause();assert.equal(s.calls.find(x=>x.phase==='grant_arm').data.terms.quota_mode,'weekly_renewable');assert.equal(s.prepared(),1);assert.equal(s.completed(),0);});

test('editing an active grant preselects its scope, cancels safely and confirms only after Face ID',async t=>{
 const old='44444444-4444-4444-8444-444444444444',expiry=new Date(Date.now()+3600000).toISOString();
 const row={id:old,connection_id:conn,activated_at:new Date().toISOString(),expires_at:expiry,remaining:1,terms:{whatsapp:[id],targets:{whatsapp:[target]},from:new Date().toISOString(),until:expiry,max:2}};
 const x=await scenario(t,{capability:{...good,replace_authorization:true},records:[row]});
 x.button('Editar autorização').onclick();await pause();await pause();
 assert.equal(x.field('Campanhas').querySelector('input[type=checkbox]').checked,true);
 assert.equal(x.field('Destinos').querySelector('input[type=checkbox]').checked,true);
 x.button('Cancelar').onclick();assert.equal(x.calls.filter(r=>r.phase==='revoke'||r.phase==='grant_arm').length,0);
 x.button('Editar autorização').onclick();await pause();await pause();x.next();x.next();
 assert.equal(x.main.querySelector('h4').textContent,'Revisão');assert.match(x.main.textContent,/revogada somente após a nova confirmação/);
 x.next();x.main.querySelector('form').onsubmit({preventDefault(){}});await pause();await pause();
 const arm=x.calls.find(r=>r.phase==='grant_arm');assert.equal(arm.data.terms.replaces_grant_id,old);assert.equal(x.prepared(),1);assert.equal(x.completed(),0);
 await x.button('Confirmar com Face ID / biometria').onclick();assert.equal(x.completed(),1);assert.equal(x.calls.filter(r=>r.phase==='revoke').length,0);
});
