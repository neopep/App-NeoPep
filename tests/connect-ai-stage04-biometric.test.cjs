const {test}=require('node:test');
const assert=require('node:assert/strict');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function fixture(purpose,changes={}){
 const {createStage04Biometric}=await import('../dist/admin/biometric-pilot.mjs');
 const calls=[];
 const buffer=new Uint8Array([1]).buffer;
 const platform={location:{origin:'https://app.neopep.com.br'},isSecureContext:true,navigator:{credentials:{
  get:async()=>{calls.push(['gesture']);return {id:'AQ',rawId:buffer,type:'public-key',
   response:{clientDataJSON:buffer,authenticatorData:buffer,signature:buffer},getClientExtensionResults:()=>({})};}
 }}};
 const api=createStage04Biometric({connectionId:id(1),purpose,current:()=>true,platform,call:async(action,data)=>{
  calls.push([action,data]);
  const identity={purpose,connection_id:id(1),target_id:id(2)};
  if(action==='stage04_ready')return {state:'ready'};
  if(action==='stage04_begin')return {...identity,id:id(3),options:{
   rpId:'app.neopep.com.br',challenge:'AQ',userVerification:'required',allowCredentials:[{id:'AQ',type:'public-key'}]}};
  return {...identity,state:'verified',proof_id:id(4),...changes};
 }});
 return {api,calls};
}
for(const purpose of ['autonomous_grant','management_confirmation']){
 test(purpose+' binds readiness, challenge and proof to the operation',async()=>{
  const {api,calls}=await fixture(purpose);
  assert.equal(await api.ready(purpose==='autonomous_grant'?undefined:id(2)),true);
  if(purpose==='autonomous_grant')assert.equal('target_id' in calls[0][1],false);
  await api.prepare(id(2));
  assert.deepEqual(calls.map(([stage])=>stage),['stage04_ready','stage04_begin']);
  assert.equal(await api.complete(),id(4));
  await assert.rejects(api.complete(),/expired/);
  assert.equal(calls.at(-1)[1].id,id(3));
  assert.equal(calls.at(-1)[1].purpose,purpose);
 });
}
test('cancellation and mismatched receipt stop confirmation',async()=>{
 const {api,calls}=await fixture('management_confirmation',{connection_id:id(9)});
 await api.prepare(id(2));api.cancel();
 await assert.rejects(api.complete(),/expired/);
 assert.ok(!calls.some(([stage])=>stage==='gesture'));
 await api.prepare(id(2));
 await assert.rejects(api.complete(),/receipt_invalid/);
});
