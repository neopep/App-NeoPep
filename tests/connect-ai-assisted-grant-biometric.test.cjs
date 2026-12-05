const {test}=require('node:test'),assert=require('node:assert/strict'),{parseHTML}=require('linkedom');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('biometric grant requires explicit second action and exact proof; no TOTP or schedule',async()=>{
 const {mountAssistedScheduleAdmin}=await import('../dist/admin/assisted-schedule-admin.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');const previous={document:global.document,window:global.window};global.document=document;global.window=window;window.confirm=()=>true;
 try{
  const root=document.querySelector('#root'),calls=[];let verified=false;
  mountAssistedScheduleAdmin(root,{connectionId:uid(3),enabled:true,listCampaigns:async()=>[{campaign_id:uid(4),title:'Fixture'}],challengeTotp:async()=>{throw Error('TOTP must not be used')},grantBiometric:(c,t)=>{assert.equal(c,uid(3));assert.equal(t,uid(5));return {prepare:async()=>{calls.push('prepare');return 'armed';},complete:async()=>{calls.push('native');verified=true;return {target_id:t,connection_id:c,purpose:'assisted_grant',proof_id:uid(6)};},cancel(){}}},rpc:async(_,args)=>{calls.push(args.p_phase);if(args.p_phase==='list')return {data:[]};if(args.p_phase==='grant_arm')return{data:{id:uid(5),connection_id:uid(3),campaign_id:uid(4),channel:args.p_data.channel}};if(args.p_phase==='grant_confirm'){assert.equal(verified,true);assert.equal(args.p_data.biometric_proof_id,uid(6));return{data:{state:'active',id:uid(5)}};}throw Error('unexpected mutation');}});
  await new Promise(r=>setImmediate(r));const form=root.querySelector('form'),select=form.querySelectorAll('select')[1];select.querySelectorAll('option')[1].selected=true;select.onchange();
  await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,['list','grant_arm','prepare']);const face=[...form.querySelectorAll('button')].find(b=>b.textContent.includes('Face ID'));assert.equal(face.hidden,false);await face.onclick();assert.deepEqual(calls,['list','grant_arm','prepare','native','grant_confirm','list']);assert.match(root.textContent,/Nenhum agendamento foi executado/);
 }finally{global.document=previous.document;global.window=previous.window;}
});
