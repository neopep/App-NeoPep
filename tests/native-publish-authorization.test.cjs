const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseHTML}=require('linkedom');
const modulePromise=import('../dist/admin/native-publish-authorization.mjs');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const wait=()=>new Promise(resolve=>setImmediate(resolve));
async function setup(options={}){
 const {mountNativePublicationAuthorization}=await modulePromise;
 const {document}=parseHTML('<html><body><div id="root"></div></body></html>');
 const root=document.querySelector('#root');
 let ctx={campaignId:id(1),publicationId:id(2),revision:4,plannedLocal:'',key:'r4'},active=true;
 const calls=[];const receipt={state:'registered',batch_id:id(8)};
 const pending={state:'pending',id:id(3),action:'publish',expires_at:new Date(Date.now()+240000).toISOString(),requires_media_integrity:true,biometric_state:'eligible',connection_id:id(4),...options.pending};
 const review={id:id(3),action:'publish',campaign_id:id(1),publication_id:id(2),revision:4,title:'Homologação',planned_local:null,destinations:['Teste'],messages:['JPEG técnico'],jpeg_execution_ready:true,...options.review};
 const browser={pending,
  review:async()=>{calls.push('review');return review;},
  arm:async()=>{calls.push('arm');return {state:'armed'};},
  biometric:()=>({prepare:async()=>{calls.push('prepare');return 'armed';},complete:async()=>{calls.push('complete');return {purpose:'native_confirmation',target_id:id(3),connection_id:id(4),proof_id:id(5),...options.proof};},cancel:()=>calls.push('cancel')}),
  confirm:async()=>{calls.push('confirm');if(options.fail)throw Error('transport');return receipt;},
  status:async()=>{calls.push('status');return options.status||receipt;}
 };
 const ui=mountNativePublicationAuthorization(root,{load:async()=>browser,context:()=>ctx,active:()=>active,onRegistered:()=>calls.push('registered')});
 await ui.refresh();
 const find=text=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
 return {ui,root,calls,find,mutate:()=>{ctx={...ctx,revision:5,key:'r5'};},deactivate:()=>{active=false;}};
}
test('review and arm cannot publish; one user interaction uses verified proof',async()=>{
 const t=await setup();
 assert.deepEqual(t.calls,['review','arm','prepare']);assert.match(t.root.textContent,/Destino: Teste/);assert.equal(t.ui.blocksManual(),true);
 const btn=t.find('Autorizar com Face ID / biometria');
 assert.ok(btn);const a=btn.onclick(),b=btn.onclick();await Promise.all([a,b]);await wait();
 assert.equal(t.calls.filter(x=>x==='confirm').length,1);assert.equal(t.calls.filter(x=>x==='registered').length,1);
});
test('closed media gate and expired native biometric gate prevent arm and confirm',async()=>{
 for(const options of [{review:{jpeg_execution_ready:false}},{pending:{biometric_state:'disabled',connection_id:null}},{pending:{biometric_state:'unlinked',connection_id:null}}]){
  const t=await setup(options);assert.deepEqual(t.calls,['review']);assert.equal(t.find('Autorizar com Face ID / biometria'),undefined);
 }
});
test('expired, ambiguous and absent proposal never arm or publish',async()=>{
 for(const state of ['expired','ambiguous','none','unavailable']){
  const t=await setup({pending:{state}});assert.deepEqual(t.calls,[]);assert.equal(t.find('Autorizar com Face ID / biometria'),undefined);
  if(state==='none')assert.equal(t.root.hidden,true);
 }
});
test('mismatched server review and altered local draft fail closed',async()=>{
 const wrong=await setup({review:{revision:5}});assert.deepEqual(wrong.calls,['review']);
 const t=await setup();t.mutate();await t.find('Autorizar com Face ID / biometria').onclick();assert.ok(!t.calls.includes('complete'));assert.ok(!t.calls.includes('confirm'));
});
test('wrong proof cannot confirm; ambiguous transport is read-only reconciliation',async()=>{
 const t=await setup({proof:{target_id:id(9)}});await t.find('Autorizar com Face ID / biometria').onclick();assert.ok(!t.calls.includes('confirm'));
 const u=await setup({fail:true});await u.find('Autorizar com Face ID / biometria').onclick();assert.equal(u.calls.filter(x=>x==='confirm').length,1);assert.ok(u.calls.includes('status'));assert.ok(u.calls.includes('registered'));
 const v=await setup({fail:true,status:{state:'pending'}});await v.find('Autorizar com Face ID / biometria').onclick();await v.find('Consultar recibo').onclick();assert.equal(v.calls.filter(x=>x==='confirm').length,1);assert.ok(!v.calls.includes('registered'));
});
