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
 const hooks=vm.runInNewContext(declaration+'\n({proposalSummary,reviewConnectOperation,matchesOperationReceipt})',{document,window:{prompt:()=>id}});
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

test('arquivamento e exclusões WhatsApp usam o contrato de rascunhos e validam o alvo',()=>{
 const {proposalSummary,matchesOperationReceipt}=browser();
 const wa={...context,channel:'whatsapp'};
 for(const action of ['wa_archive','wa_delete','wa_delete_publication']){
  const p=proposal(action,action.endsWith('_publication')?{publication_id:publicationId,revision:4}:{});
  const {spec,destructive}=proposalSummary(p,wa,id);
  const receipt={state:spec[2],action,campaign_id:campaignId,...(p.publication_id?{publication_id:publicationId,revision:4}:{})};
  assert.equal(destructive,true);
  assert.match(spec[1],/sem histórico de envio/);
  assert.equal(matchesOperationReceipt(receipt,p,spec),true);
  assert.equal(matchesOperationReceipt({...receipt,action:'app_delete'},p,spec),false);
  assert.equal(matchesOperationReceipt({...receipt,campaign_id:id},p,spec),false);
  if(p.publication_id)assert.equal(matchesOperationReceipt({...receipt,publication_id:id},p,spec),false);
  assert.throws(()=>proposalSummary(p,context,id),/incompatível/);
 }
});

test('séries apresentam efeitos, contagens e datas e exigem recibo da mesma série',()=>{
 const {proposalSummary,matchesOperationReceipt}=browser();
 for(const action of ['app_series_cancel','wa_series_pause','wa_series_cancel']){
  const app=action.startsWith('app_');
  const p=proposal(action,{title:'Série fictícia',series_id:publicationId,dates:['2026-12-10T09:00'],
   ...(app?{occurrence_counts:{closed:2,retained:1},draft_only:true}:{message_counts:{waiting:2,reserved:1,started:1}})});
  const ctx={...context,channel:app?'app':'whatsapp'};
  const {spec,details}=proposalSummary(p,ctx,id);
  assert.ok(details.includes('2026-12-10 09:00 (São Paulo)'));
  assert.ok(details.includes(app?'Preservadas: 1':'Reservadas: 1'));
  if(action==='wa_series_pause')assert.match(spec[1],/Envios iniciados podem terminar.*não restaura automaticamente/);
  if(app)assert.ok(details.includes('Somente rascunhos são afetados.'));
  const receipt={state:spec[2],action,campaign_id:campaignId,series_id:publicationId,affected_count:2,retained_count:1};
  assert.equal(matchesOperationReceipt(receipt,p,spec),true);
  assert.equal(matchesOperationReceipt({state:spec[2]},p,spec),false);
  assert.equal(matchesOperationReceipt({...receipt,series_id:id},p,spec),false);
  assert.equal(matchesOperationReceipt({...receipt,affected_count:-1},p,spec),false);
  assert.throws(()=>proposalSummary({...p,fingerprint:null},ctx,id),/incompleta/);
  assert.throws(()=>proposalSummary({...p,dates:['amanhã']},ctx,id),/impacto/);
 }
});

test('recibos legados preservam compatibilidade e a criação de série exige revisão',async()=>{
 const {proposalSummary,matchesOperationReceipt,reviewConnectOperation,document}=browser();
 const data={id,campaign_id:campaignId,publication_id:publicationId,revision:3,action:'cancel'};
 const {spec}=proposalSummary(data,{...context,channel:'whatsapp'},id);
 assert.equal(matchesOperationReceipt({state:'cancelled',batch_id:id},data,spec),true);
 assert.equal(matchesOperationReceipt({state:'cancelled',publication_id:id},data,spec),false);
 assert.equal(matchesOperationReceipt({state:'cancelled',revision:2},data,spec),false);
 const phases=[];
 const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>{
  phases.push(phase);
  return phase==='status'?{state:'pending'}:proposal('app_series_create',{publication_id:publicationId,revision:1,draft_only:true,new_count:1,dates:['2026-12-10T09:00']});
 }};
 await reviewConnectOperation(cloud,context,document.querySelector('button'));
 assert.deepEqual(phases,['status','review']);
 assert.match(document.querySelector('dialog').textContent,/Criar série App com TOTP/);
 assert.equal(document.querySelectorAll('dialog button').length,2);
});

test('prévia App em lote apresenta horários e revisões e rejeita lotes incompletos',()=>{
 const {proposalSummary}=browser();
 const publications=Array.from({length:30},(_,index)=>({
  publication_id:'00000000-0000-4000-8000-'+String(index+10).padStart(12,'0'),
  title:'Publicação '+index,revision:index+1,planned_local:'2026-12-10T09:00',
  settings:{audience:'all'},blocks:[{type:'text',text:'Conteúdo sintético'}]
 }));
 const data=proposal('app_schedule_batch',{items:publications,publication_count:30,affected_publication_count:30});
 const result=proposalSummary(data,context,id);
 assert.ok(result.details.includes('Publicação 29 · 2026-12-10 09:00 (São Paulo) · Revisão: 30'));
 const first=publications[0];
 const {matchesOperationReceipt}=browser();
 const receipts=publications.map((item,index)=>({...item,state:'registered',
  batch_id:'00000000-0000-4000-8000-'+String(index+100).padStart(12,'0')}));
 const receipt={state:'registered',action:data.action,campaign_id:campaignId,publication_count:30,publications:receipts};
 assert.equal(matchesOperationReceipt(receipt,data,result.spec),true);
 for(const altered of [{revision:99},{batch_id:receipts[1].batch_id},{planned_local:'2026-12-11T10:00'}]){
  assert.equal(matchesOperationReceipt({...receipt,publications:[{...receipts[0],...altered},...receipts.slice(1)]},data,result.spec),false);
 }
 assert.equal(matchesOperationReceipt({...receipt,publications:receipts.slice(1)},data,result.spec),false);
 assert.throws(()=>proposalSummary(data,{...context,publicationId:first.publication_id,revision:2},id),/versão/);
 for(const changed of [{planned_local:'2026-02-30T09:00'},{revision:null},{publication_id:publications[1].publication_id}]){
  assert.throws(()=>proposalSummary({...data,items:[{...first,...changed},...publications.slice(1)]},context,id),/horários e revisões/);
 }
 assert.throws(()=>proposalSummary({...data,items:[...publications,first]},context,id),/horários e revisões/);
});

test('revisão de foto mostra legenda, grupo e horário antes de pedir TOTP',async()=>{
 for(const action of ['schedule','publish']){
  const {reviewConnectOperation,document,Event}=browser();
  const phases=[];
  const data={...proposal(action,{publication_id:publicationId,revision:2,title:'Foto sintética',
   messages:['image · Legenda anexada à foto sintética'],destinations:['Grupo fictício']}),
   ...(action==='schedule'?{planned_local:'2026-12-10T09:00'}:{})};
  const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>{
   phases.push(phase);
   return phase==='status'?{state:'pending'}:data;
  },confirmCampaignOperation:async (key,channel,current)=>{
   assert.equal(key,id);
   assert.equal(channel,'whatsapp');
   assert.equal(current(),true);
   phases.push('confirm');
   return {state:'registered',action,campaign_id:campaignId,publication_id:publicationId,revision:2,batch_id:id};
  }};
  await reviewConnectOperation(cloud,{...context,channel:'whatsapp',publicationId,revision:2},document.querySelector('button'));
  const dialog=document.querySelector('dialog');
  assert.match(dialog.textContent,/image · Legenda anexada à foto sintética/);
  assert.match(dialog.textContent,/Grupo fictício/);
  if(action==='schedule')assert.match(dialog.textContent,/2026-12-10 09:00 \(São Paulo\)/);
  assert.deepEqual(phases,['status','review']);
  const confirm=dialog.querySelector('button');
  assert.match(confirm.textContent,/TOTP/);
  confirm.dispatchEvent(new Event('click'));
  await tick();
  assert.deepEqual(phases,['status','review','confirm']);
  assert.equal(document.querySelector('dialog'),null);
 }
});

test('operações cumulativas só confirmam após revisão e exigem recibo do alvo exato',async()=>{
 const newDate='2026-12-11T10:00',oldDate='2026-12-10T09:00';
 const common={publication_id:publicationId,revision:3};
 const series={...common,series_id:campaignId,dates:[newDate],previous_dates:[oldDate]};
 const cases=[
  ['app_schedule_cancel',{...common,batch_id:id,planned_local:oldDate},{batch_id:id,revision:3}],
  ['app_schedule_replace',{...common,batch_id:publicationId,planned_local:oldDate,new_local:newDate},
   {batch_id:id,previous_batch_id:publicationId,previous_revision:3,revision:4,planned_local:newDate}],
  ['app_series_create',{...common,dates:[newDate],draft_only:true,new_count:1},
   {series_id:id,new_series_id:id,created_count:1,affected_count:0,retained_count:0}],
  ['app_series_replace',{...series,draft_only:true,new_count:1,occurrence_counts:{closed:2,retained:1}},
   {series_id:campaignId,new_series_id:id,created_count:1,affected_count:2,retained_count:1}],
  ['wa_series_replace',{...series,message_counts:{waiting:1,started:1},messages:['Texto'],destinations:['Grupo fictício']},
   {series_id:campaignId,new_series_id:id,created_count:1,affected_count:1,
    publications:[{publication_id:publicationId,batch_id:id,state:'registered'}]}]
 ];
 for(const [action,extra,receipt] of cases){
  const {proposalSummary,matchesOperationReceipt,reviewConnectOperation,document,Event}=browser();
  const p=proposal(action,extra);
  const channel=action.startsWith('wa_')?'whatsapp':'app';
  const {spec}=proposalSummary(p,{...context,channel},id);
  const result={action,state:spec[2],campaign_id:campaignId,publication_id:publicationId,...receipt};
  assert.equal(matchesOperationReceipt(result,p,spec),true,action);
  assert.equal(matchesOperationReceipt({...result,publication_id:id},p,spec),false,action);
  for(const field of Object.keys(receipt))assert.equal(matchesOperationReceipt({...result,[field]:null},p,spec),false,action+' '+field);
  const phases=[];
  let saved=0;
  const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>{
   phases.push(phase);
   return phase==='status'?{state:'pending'}:p;
  },confirmCampaignOperation:async(key,selected,valid)=>{
   assert.equal(key,p.id);
   assert.equal(selected,channel);
   assert.equal(valid(),true);
   phases.push('confirm');
   return result;
  }};
  await reviewConnectOperation(cloud,{...context,channel,onSaved:()=>saved++},document.querySelector('button'));
  assert.deepEqual(phases,['status','review']);
  const confirm=document.querySelector('dialog button');
  confirm.dispatchEvent(new Event('click'));
  confirm.dispatchEvent(new Event('click'));
  await tick();
  assert.deepEqual(phases,['status','review','confirm'],action);
  assert.equal(saved,1,action);
  assert.equal(document.querySelector('dialog'),null,action);
 }
});

test('confirmação de cancelamento App falha fechada com revisão alterada ou sessão revogada',async()=>{
 for(const fault of ['review','revoked','expired']){
  const {reviewConnectOperation,document,Event}=browser();
  const data=proposal('app_schedule_cancel',{publication_id:publicationId,revision:fault==='review'?4:3,
   batch_id:id,planned_local:'2026-12-10T09:00'});
  let current=true,attempts=0;
  const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>
   phase==='status'?{state:'pending'}:data,
  confirmCampaignOperation:async()=>{attempts++;throw Error('Unexpected confirmation');}};
  const run=()=>reviewConnectOperation(cloud,{...context,current:()=>current,publicationId,revision:3},
   document.querySelector('button'));
  if(fault==='expired')data.expires_at='2000-01-01T00:00:00Z';
  if(fault==='revoked'){
   await run();
   current=false;
   document.querySelector('dialog button').dispatchEvent(new Event('click'));
   await tick();
  }else{
   await assert.rejects(run(),fault==='expired'?/expirada/:/versão/);
   assert.equal(document.querySelector('dialog'),null);
  }
  assert.equal(attempts,0);
 }
});

test('consulta recibo após expiração ocorrida durante a confirmação e mantém consumo único',async()=>{
 const {reviewConnectOperation,document,Event}=browser();
 const deadline=new Date(Date.now()+120000).toISOString();
 const p=proposal('app_schedule_cancel',{publication_id:publicationId,revision:3,batch_id:id,
  expires_at:deadline,planned_local:'2026-12-10T09:00'});
 let checks=0,attempts=0,saved=0;
 const cloud={campaignOperationAvailable:()=>true,campaignOperationBrowser:async phase=>{
  if(phase==='review')return p;
  return ++checks===1?{state:'pending'}:{state:'cancelled',action:p.action,campaign_id:campaignId,
   publication_id:publicationId,batch_id:id,revision:3};
 },confirmCampaignOperation:async()=>{
  attempts++;
  throw Error('Resposta perdida');
 }};
 await reviewConnectOperation(cloud,{...context,publicationId,revision:3,onSaved:()=>saved++},document.querySelector('button'));
 const confirm=document.querySelector('dialog button');
 confirm.dispatchEvent(new Event('click'));
 const now=Date.now;
 try{
  Date.now=()=>Date.parse(deadline)+1;
  confirm.dispatchEvent(new Event('click'));
  await tick();
 }finally{Date.now=now;}
 assert.deepEqual({checks,attempts,saved},{checks:2,attempts:1,saved:1});
});

test('foto só pode ser aprovada com grupos, conteúdo, horário e recibo válidos',()=>{
 const {proposalSummary,matchesOperationReceipt}=browser();
 const wa={...context,channel:'whatsapp',publicationId,revision:4};
 const p=proposal('schedule',{publication_id:publicationId,revision:4,
  planned_local:'2026-12-09T14:00',destinations:['Grupo fictício'],
  messages:['[image/jpeg · SHA-256 '+ 'a'.repeat(64) +'] Legenda fictícia']});
 const review=proposalSummary(p,wa,id);
 assert.ok(review.details.includes('Grupo: Grupo fictício'));
 assert.ok(review.details.some(line=>line.startsWith('Mensagem 1: [image/jpeg')));
 for(const invalid of [{destinations:[]},{messages:['  ']},{planned_local:'2026-02-30T09:00'},
  {publication_id:null},{revision:null}]){
  assert.throws(()=>proposalSummary({...p,...invalid},wa,id),/publicação|grupos|versão/);
 }
 assert.equal(matchesOperationReceipt({state:'registered'},p,review.spec),false);
 assert.equal(matchesOperationReceipt({state:'registered',batch_id:id},p,review.spec),true);
});
