const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {parseHTML}=require('linkedom');
const id='00000000-0000-4000-8000-000000000002';
const campaignId='00000000-0000-4000-8000-000000000001';
const publicationId='00000000-0000-4000-8000-000000000003';
const source=readFileSync('dist/admin/campaign-editor.js','utf8');
const declaration=source.slice(source.indexOf(' const operationLabels='),source.indexOf(' function open({cloud'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function browser(){
 const {document,Event}=parseHTML('<html><body><button>Revisar</button></body></html>');
 const showModal=function(){this.open=true;};
 const close=function(){this.open=false;this.dispatchEvent(new Event('close'));};
 const create=document.createElement.bind(document);
 document.createElement=(tag)=>{
  const node=create(tag);
  if(tag==='dialog')Object.assign(node,{showModal,close});
  return node;
 };
 const hooks=vm.runInNewContext(declaration+'\n({proposalSummary,reviewConnectOperation})',{document,window:{prompt:()=>id}});
 return {...hooks,document,Event};
}
const proposal=(action,extra={})=>({id,action,campaign_id:campaignId,campaign_title:'Campanha <fictícia>',
 expires_at:new Date(Date.now()+300000).toISOString(),fingerprint:'a'.repeat(64),
 expected_state:'Rascunho',affected_publication_count:2,...extra});
const context={channel:'app',campaignId,current:()=>true};

test('revisa as cinco operações App, expiração, revisão e escopo do registro',()=>{
 const {proposalSummary}=browser();
 for(const [action,label] of Object.entries({app_pause:'Pausar',app_resume:'Retomar',app_archive:'Arquivar',
  app_delete:'Excluir campanha',app_delete_publication:'Excluir publicação'})){
  const p=proposal(action,action.endsWith('_publication')?{publication_id:publicationId,revision:4,title:'Publicação fictícia'}:{});
  const result=proposalSummary(p,context,id);
  assert.ok(result.spec[0].startsWith(label));
  assert.ok(result.details.includes('Publicações afetadas: 2'));
  assert.ok(result.details.includes('Estado esperado: Rascunho'));
  if(action==='app_resume')assert.match(result.spec[1],/reativar entregas/);
  if(action==='app_delete_publication'){
   assert.ok(result.details.includes('Revisão: 4'));
   assert.throws(()=>proposalSummary(p,{...context,publicationId,revision:3},id),/versão/);
  }
 }
 assert.throws(()=>proposalSummary(proposal('app_pause',{expires_at:'2000-01-01'}),context,id),/expirada/);
 assert.throws(()=>proposalSummary(proposal('app_pause',{fingerprint:null}),context,id),/incompleta/);
 assert.throws(()=>proposalSummary(proposal('app_pause',{affected_publication_count:null}),context,id),/impacto/);
 assert.throws(()=>proposalSummary(proposal('app_pause',{campaign_id:publicationId}),context,id),/incompatível/);
});

test('diálogo escapa títulos, impede confirmação concorrente e consulta o recibo após resposta perdida',async()=>{
 const {reviewConnectOperation,document,Event}=browser();
 const phases=[];
 let complete,confirmed=0,refreshed=0,statusCalls=0;
 const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>{
  phases.push(phase);
  if(phase==='review')return proposal('app_resume');
  return ++statusCalls===1?{state:'pending'}:{state:'resumed'};
 },confirmCampaignOperation:()=>{confirmed++;return new Promise((_,reject)=>{complete=reject;});}};
 await reviewConnectOperation(cloud,{...context,onSaved:()=>refreshed++},document.querySelector('button'));
 const dialog=document.querySelector('dialog');
 assert.match(dialog.textContent,/Campanha <fictícia>/);
 assert.match(dialog.innerHTML,/&lt;fictícia&gt;/);
 const confirm=dialog.querySelector('button');
 confirm.dispatchEvent(new Event('click'));
 confirm.dispatchEvent(new Event('click'));
 assert.equal(confirmed,1);
 complete(Error('Resposta perdida'));
 await tick();
 assert.deepEqual(phases,['status','review','status']);
 assert.equal(refreshed,1);
 assert.equal(document.querySelector('dialog'),null);
});

test('troca de conta depois do arm e TOTP inválido impedem confirm',async()=>{
 const src=readFileSync('src/cloud.js','utf8');
 const methods=src.slice(src.indexOf(' async confirmCampaignOperation('),src.indexOf(' async campaignEditor('));
 for(const [mode,code] of [['session','123456'],['invalid','123'],['valid','123456']]){
  const phases=[];
  const sandbox={identityVersion:1,user:{id},window:{prompt:()=>code},ok:r=>r.data,
   need:()=>({auth:{mfa:{listFactors:async()=>({data:{totp:[{id,status:'verified'}]}}),
    challengeAndVerify:async()=>{phases.push('TOTP');return {data:{}};}}}}),
   api:{campaignOperationBrowser:async phase=>{
    phases.push(phase);
    if(mode==='session')sandbox.identityVersion++;
    return {state:'armed'};
   }}};
  const api=vm.runInNewContext('({'+methods+'})',sandbox);
  const result=api.confirmCampaignOperation(id,'app',()=>true);
  if(mode==='valid'){
   await result;
   assert.deepEqual(phases,['arm','TOTP','confirm']);
  }else{
   await assert.rejects(result,/alterada|inválido/);
   assert.deepEqual(phases,['arm']);
  }
 }
});

test('WhatsApp apresenta datas exatas e limita a revisão ao canal e à publicação',()=>{
 const {proposalSummary}=browser();
 const wa={channel:'whatsapp',campaignId,publicationId,revision:3};
 const data={id,campaign_id:campaignId,publication_id:publicationId,revision:3,
  title:'Publicação sintética',planned_local:'2026-12-10T09:00',messages:['Conteúdo'],destinations:['Grupo fictício']};
 const next='2026-12-11T10:00';
 const replace=proposalSummary({...data,action:'replace_schedule',new_local:next},wa,id);
 assert.ok(replace.details.includes('Novo horário: 2026-12-11 10:00 (São Paulo)'));
 const recurrence=proposalSummary({...data,action:'recurrence',weekly_dates:[next]},wa,id);
 assert.ok(recurrence.details.includes('2026-12-11 10:00 (São Paulo)'));
 assert.throws(()=>proposalSummary({...data,action:'cancel',revision:2},wa,id),/versão/);
 assert.throws(()=>proposalSummary(proposal('app_resume'),wa,id),/incompatível/);
});
