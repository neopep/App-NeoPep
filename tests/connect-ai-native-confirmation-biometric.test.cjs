const {test}=require('node:test'),assert=require('node:assert/strict'),{parseHTML}=require('linkedom');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('native proof requires review, arm, explicit native assertion and exact proof before confirm',async()=>{
 const {mountAssistedScheduleAdmin}=await import('../dist/admin/assisted-schedule-admin.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');const old={document:global.document,window:global.window};global.document=document;global.window=window;window.confirm=()=>true;
 try{
  const root=document.querySelector('#root'),calls=[];
  const row={id:uid(4),channel:'whatsapp',expires_at:new Date(Date.now()+3600000).toISOString()};
  mountAssistedScheduleAdmin(root,{connectionId:uid(3),enabled:true,listCampaigns:async()=>[],challengeTotp:async()=>{throw Error('TOTP not allowed')},nativeBiometric:(c,t)=>{assert.equal(c,uid(3));assert.equal(t,uid(8));return{prepare:async()=>{calls.push('prepare');return 'armed';},complete:async()=>{calls.push('native');return {purpose:'native_confirmation',connection_id:c,target_id:t,proof_id:uid(9)};},cancel(){}};},rpc:async(_,args)=>{calls.push(args.p_phase);if(args.p_phase==='list')return {data:[row]};if(args.p_phase==='review')return{data:{id:uid(8),action:'schedule',publication_id:uid(7),planned_local:'2099-01-01T10:00',destinations:['fixture'],messages:['fixture']}};if(args.p_phase==='arm')return{data:{state:'armed'}};if(args.p_phase==='confirm'){assert.equal(args.p_data.biometric_proof_id,uid(9));return{data:{state:'registered'}};}throw Error('unexpected');}});
  await new Promise(r=>setImmediate(r));const review=[...root.querySelectorAll('details')].find(n=>n.textContent.includes('Revisar uma proposta'));review.open=true;
  const find=t=>[...review.querySelectorAll('button')].find(b=>b.textContent===t);
  review.querySelector('input').value=uid(6);await find('Consultar e revisar').onclick();
  await find('Preparar confirmação biométrica').onclick();assert.deepEqual(calls,['list','review','arm','prepare']);
  await find('Confirmar agendamento com Face ID / biometria').onclick();assert.deepEqual(calls,['list','review','arm','prepare','native','confirm']);
 }finally{global.document=old.document;global.window=old.window;}
});
