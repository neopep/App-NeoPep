const {test}=require('node:test'),assert=require('node:assert/strict');
const id='a5100000-2026-4000-8000-000000000001',conn='a5100000-2026-4000-8000-000000000002';
async function fixture({cancel=false,wrong=false,detach=false,receipt='linked'}={}){
 const {createDeviceBiometric}=await import('../dist/admin/biometric-pilot.mjs');
 const calls=[],bytes=new Uint8Array([1]).buffer;let active=true;
 const credential={id:'AQ',rawId:bytes,type:'public-key',response:{clientDataJSON:bytes,authenticatorData:bytes,signature:bytes},getClientExtensionResults:()=>({})};
 const api=createDeviceBiometric({connectionId:conn,current:()=>active,platform:{location:{origin:'https://app.neopep.com.br'},isSecureContext:true,PublicKeyCredential:{isUserVerifyingPlatformAuthenticatorAvailable:async()=>true},navigator:{credentials:{get:async()=>{calls.push(['native']);if(detach)active=false;return cancel?null:credential;}}}},call:async(action,payload)=>{calls.push([action,payload]);return action==='device_begin'?{id,connection_id:wrong?id:conn,options:{rpId:'app.neopep.com.br',challenge:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',userVerification:'required',allowCredentials:[{id:'AQ',type:'public-key'}]}}:{state:receipt,id,connection_id:conn};}});
 return {api,calls};
}
test('device proof is connection-specific, requires explicit second click and cannot replay',async()=>{const {api,calls}=await fixture();assert.equal(await api.prepare(),'armed');assert.deepEqual(calls.map(c=>c[0]),['device_begin']);assert.equal((await api.complete()).state,'linked');assert.deepEqual(calls.map(c=>c[0]),['device_begin','native','device_finish']);assert.equal(calls[2][1].connection_id,conn);await assert.rejects(api.complete());});
test('wrong connection, cancellation, detached panel or generic test receipt cannot link',async()=>{for(const x of [{wrong:true},{cancel:true},{detach:true},{receipt:'verified_test'}]){const {api,calls}=await fixture(x);if(x.wrong)await assert.rejects(api.prepare());else{await api.prepare();await assert.rejects(api.complete());}if(x.cancel||x.detach||x.wrong)assert.equal(calls.some(c=>c[0]==='device_finish'),false);}});

test('missing device RPC never exposes biometric preparation',async()=>{
 const {parseHTML}=require('linkedom');
 const {mountSchedulingDevices}=await import('../dist/admin/assisted-schedule-admin.mjs');
 const {document}=parseHTML('<html><body><main></main></body></html>');
 const previous=global.document;
 global.document=document;
 try{
  let prepared=0;
  const root=document.querySelector('main');
  await mountSchedulingDevices(root,{connectionId:conn,rpc:async()=>({error:{code:'PGRST202'}}),
   deviceBiometric:()=>({cancel(){},async prepare(){prepared++;}})});
  const bind=[...root.querySelectorAll('button')].find(button=>button.textContent==='Vincular este aparelho');
  assert.equal(bind.hidden,true);
  assert.match(root.textContent,/ainda não disponível/);
  await bind.onclick();
  assert.equal(prepared,0);
 }finally{global.document=previous;}
});
