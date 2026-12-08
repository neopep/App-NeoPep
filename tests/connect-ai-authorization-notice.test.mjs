import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../dist/admin/admin-connect-ai.js',import.meta.url),'utf8');
const context=vm.createContext({window:{location:{origin:'https://app.neopep.com.br'}},Date,Set});
vm.runInContext(source.replace('return {mount};','return {mount,collectPendingAssisted};'),context);
const collect=context.window.NeoAdminConnectAI.collectPendingAssisted;
const c='11111111-1111-4111-8111-111111111111',g='22222222-2222-4222-8222-222222222222',r='33333333-3333-4333-8333-333333333333';
function fixture(){
 const calls=[];const cloud={user:{id:'owner'},connectAIAvailable:true,verifyConnectAISchedulingAdmin:async()=>true,connectAIConnections:async()=>[{id:c,expires_at:'2099-01-01',scopes:['campaigns:publish']}],connectAISchedulingOptions:async()=>({state:'ok',options:[{id:c,state:'eligible',assisted:true}]}),assistedScheduleBrowser:async()=>({enabled:true,rpc:async(name,args)=>{calls.push([name,args]);return name==='neo_campaign_assisted_native_v1'?{data:[{id:g,channel:'whatsapp',expires_at:'2099-01-01'}]}:{data:{state:'ok',channel:'whatsapp',items:[{request_id:r,title:'Campanha',state:'pending'},{request_id:r,title:'Campanha',state:'pending'},{request_id:c,title:'Antiga',state:'expired'}]}};}})};
 return {cloud,calls};
}
test('notices deduplicate exact server requests and only read',async()=>{const {cloud,calls}=fixture();const out=await collect(cloud);assert.equal(out.length,1);assert.equal(out[0].connectionId,c);assert.equal(out[0].grantId,g);assert.equal(out[0].requestId,r);assert.equal(calls.length,2);assert.equal(calls[0][1].p_phase,'list');assert.equal(calls[1][1].p_grant,g);});
test('unlinked device does not receive notices or bypass server eligibility',async()=>{const {cloud,calls}=fixture();cloud.connectAISchedulingOptions=async()=>({state:'ok',options:[{id:c,state:'browser_unlinked',assisted:true}]});assert.equal((await collect(cloud)).length,0);assert.equal(calls.length,0);});
test('account change discards pending notices',async()=>{const {cloud}=fixture();const old=cloud.assistedScheduleBrowser;cloud.assistedScheduleBrowser=async()=>{const b=await old();cloud.user={id:'other'};return b;};assert.equal((await collect(cloud)).length,0);});
test('unknown connection option fails closed',async()=>{const {cloud,calls}=fixture();cloud.connectAISchedulingOptions=async()=>({state:'ok',options:[{id:g,state:'eligible',assisted:true}]});assert.equal((await collect(cloud)).length,0);assert.equal(calls.length,0);});
