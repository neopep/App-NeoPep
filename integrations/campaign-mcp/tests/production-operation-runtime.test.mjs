import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionOperationRuntime} from '../src/production-operation-runtime.mjs';

const read='campaigns:read',publish='campaigns:publish',manage='campaigns:manage';
const id='11111111-1111-1111-1111-111111111111',ownerId='22222222-2222-2222-2222-222222222222';
const campaign_id='33333333-3333-3333-3333-333333333333',publication_id='44444444-4444-4444-4444-444444444444',request_id='55555555-5555-5555-5555-555555555555';
const p={id,ownerId,environment:'production',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:[read,publish,manage]};
const input={action:'publish',campaign_id,publication_id,request_id,guideVersion:'v',guideReceipt:'proof'};
function fixture(overrides={}){
 let gate=true,session=true;
 const calls=[];
 const options={enabled:true,appEnabled:true,publishableKey:'synthetic',guideVersion:'v',
  receipts:{verify:async(p,r)=>r==='proof',issue:async()=>'proof'},
  sessionFor:async(p,required)=>session&&required.every(s=>p.scopes.includes(s))?'fixture':null,
  request:async(url,options)=>{
   const v=JSON.parse(options.body);calls.push(v);
   assert.equal(url,'https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/neo_connect_ai_operation_handoff_v1');
   assert.ok(['capabilities','preview','status'].includes(v.p_phase));
   return {ok:true,json:async()=>v.p_phase==='capabilities'?{publish:gate,manage:gate}:v.p_phase==='preview'?{id:request_id}:{state:'registered',batch_id:request_id}};
  },...overrides};
 return {runtime:createProductionOperationRuntime(options),calls,closeGate:()=>{gate=false},revoke:()=>{session=false}};
}
test('disabled runtime exposes no tools',()=>assert.equal(fixture({enabled:false}).runtime,undefined));
test('catalog scope and environment boundaries',async()=>{
 const {runtime}=fixture();
 const names=async principal=>(await runtime.listTools(principal)).map(t=>t.name);
 assert.equal((await names(p)).length,6);
 assert.equal((await names({...p,scopes:[read]})).length,0);
 const m=await names({...p,scopes:[read,manage]});
 assert.equal(m.length,2);assert.ok(m.every(t=>t.includes('manage')));
 assert.equal((await names({...p,scopes:[read,publish]})).length,4);
 assert.equal((await names({...p,environment:'test'})).length,0);
 assert.equal((await names({...p,expiresAt:0})).length,0);
 assert.equal((await names({...p,revoked:true})).length,0);
 assert.equal((await fixture({appEnabled:false}).runtime.listTools(p)).length,4);
});
test('only preview and status; no confirmation path',async()=>{
 const {runtime,calls}=fixture();
 assert.equal((await runtime.callTool(p,'prepare_app_publish_handoff',input)).preview_id,request_id);
 assert.equal(calls.at(-1).p_data.action,'app_publish');
 await assert.rejects(runtime.callTool(p,'prepare_app_publish_handoff',{...input,action:'confirm'}));
 await assert.rejects(runtime.callTool(p,'prepare_app_publish_handoff',{...input,guideReceipt:'wrong'}));
 await assert.rejects(runtime.callTool({...p,scopes:[read,manage]},'prepare_app_publish_handoff',input));
 assert.equal((await runtime.callTool(p,'get_app_publish_result',{preview_id:request_id})).state,'registered');
 await assert.rejects(runtime.callTool(p,'get_app_publish_result',{preview_id:request_id,phase:'confirm'}));
 assert.ok(calls.every(v=>['capabilities','preview','status'].includes(v.p_phase)));
});
test('closed gates and revoked delegated sessions fail closed',async()=>{
 const a=fixture();a.closeGate();
 assert.equal((await a.runtime.listTools(p)).length,0);
 await assert.rejects(a.runtime.callTool(p,'prepare_app_publish_handoff',input));
 const b=fixture();b.revoke();
 assert.equal((await b.runtime.listTools(p)).length,0);
 await assert.rejects(b.runtime.callTool(p,'prepare_app_publish_handoff',input));
});
