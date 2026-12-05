const {test}=require('node:test'),assert=require('node:assert/strict'),{parseHTML}=require('linkedom');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('pending proposal loads automatically, review prepares, only final explicit tap confirms',async()=>{
 const {mountAssistedScheduleAdmin}=await import('../dist/admin/assisted-schedule-admin.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');
 const old={document:global.document,window:global.window};global.document=document;global.window=window;
 window.confirm=()=>{throw Error('unexpected redundant dialog')};
 try{
 const root=document.querySelector('#root'),calls=[];
 const row={id:uid(4),campaign_id:uid(5),channel:'whatsapp',expires_at:new Date(Date.now()+3600000).toISOString()};
 const proposal={request_id:uid(6),title:'Campanha de teste',state:'pending',planned_local:'2099-01-01T10:00'};
 const expired={request_id:uid(11),title:'Proposta anterior',state:'expired'};
 mountAssistedScheduleAdmin(root,{connectionId:uid(3),enabled:true,listCampaigns:async()=>[],challengeTotp:async()=>{throw Error('unexpected TOTP')},
 nativeBiometric:(c,t)=>({prepare:async()=>{calls.push('prepare');return 'armed'},complete:async()=>{calls.push('native');return{purpose:'native_confirmation',connection_id:c,target_id:t,proof_id:uid(9)}},cancel(){}}),
 rpc:async(name,args)=>{
 if(name==='neo_campaign_assisted_requests_v82'){calls.push('proposals');return{data:{state:'ok',channel:'whatsapp',items:[expired,proposal],next:null}}}
 const {p_phase,p_data}=args;calls.push(p_phase);
 if(p_phase==='list')return{data:[row]};
 if(p_phase==='review'){assert.equal(p_data.request_id,uid(6));return{data:{id:uid(8),action:'schedule',publication_id:uid(7),title:proposal.title,planned_local:proposal.planned_local,destinations:['Teste'],messages:['Legenda de teste']}}}
 if(p_phase==='arm')return{data:{state:'armed'}};
 if(p_phase==='confirm'){assert.equal(p_data.biometric_proof_id,uid(9));return{data:{state:'registered',batch_id:uid(8)}}}
 throw Error('unexpected RPC '+p_phase)
 }});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,['list','proposals']);
 const find=text=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
 const history=[...root.querySelectorAll('details')].find(d=>d.querySelector('summary')?.textContent==='Histórico de propostas');
 assert.ok(history.textContent.includes('Proposta anterior'));assert.notEqual(history.open,true);
 assert.ok(find('Revisar agendamento'));
 await find('Revisar agendamento').onclick();
 assert.deepEqual(calls,['list','proposals','review','arm','prepare']);
 assert.match(root.textContent,/Legenda de teste/);assert.match(root.textContent,/Teste/);
 const face=find('Confirmar agendamento com Face ID / biometria');assert.equal(face.hidden,false);
 assert.equal(calls.includes('confirm'),false);
 await face.onclick();assert.deepEqual(calls,['list','proposals','review','arm','prepare','native','confirm']);
 assert.match(root.textContent,/Agendamento registrado/);
 }finally{global.document=old.document;global.window=old.window}
});
