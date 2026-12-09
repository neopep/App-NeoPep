const make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el;};
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const labels={
 app_pause:'Pausar campanha App',app_resume:'Reativar campanha App',app_archive:'Arquivar campanha App',
 app_delete:'Excluir campanha App',app_delete_publication:'Excluir publicação App',app_series_cancel:'Cancelar série App',
 app_series_create:'Criar série de rascunhos App',app_series_replace:'Substituir série de rascunhos App',
 app_schedule_cancel:'Cancelar agenda App',app_schedule_replace:'Reprogramar App',app_schedule_batch:'Agendar lote App',
 wa_archive:'Arquivar campanha WhatsApp',wa_delete:'Excluir campanha WhatsApp',wa_delete_publication:'Excluir publicação WhatsApp',
 wa_series_pause:'Pausar série WhatsApp',wa_series_cancel:'Cancelar série WhatsApp',wa_series_replace:'Substituir série WhatsApp',
 cancel:'Cancelar agendamento WhatsApp',pause:'Pausar campanha WhatsApp',resume:'Reativar campanha WhatsApp',
 replace_schedule:'Reprogramar WhatsApp',retry:'Recuperar falha do destino WhatsApp'
};
const impact={
 app_resume:'A reativação pode retomar entregas já autorizadas.',resume:'A reativação pode retomar entregas já autorizadas.',
 wa_series_pause:'As mensagens aguardando são canceladas. Entregas já iniciadas podem terminar.',
 wa_series_cancel:'Entregas já iniciadas podem terminar.',
 wa_series_replace:'Revise as datas antigas e as novas. Entregas já iniciadas podem terminar.',
 retry:'Revise o destino e as mensagens autorizadas para esta recuperação.'
};
const localTime=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
 const [date,time]=value.split('T');return date.split('-').reverse().join('/')+' às '+time;
};
export function contentReviewLines(r){
 if(!Object.hasOwn(r,'content_changes'))return [];
 const changes=r.content_changes;
 if(!['app_schedule_replace','replace_schedule'].includes(r.action)||!Array.isArray(changes)||changes.length<1||changes.length>13)throw Error('content_review_invalid');
 const ids=new Set();
 const lines=[];
 for(const c of changes){
  if(!c||!['title','text'].includes(c.field)||typeof c.before!=='string'||typeof c.after!=='string'||c.before===c.after||c.before.length>4000||c.after.length>4000||(c.field==='title'&&(!c.after.trim()||c.after.length>120))||(c.field==='text'&&!uuid.test(c.id||'')))throw Error('content_review_invalid');
  const key=c.field==='title'?'title':c.id;
  if(ids.has(key))throw Error('content_review_invalid');ids.add(key);
  lines.push(c.field==='title'?'Alteração de título':'Alteração de texto', 'Antes: '+c.before,'Depois: '+c.after);
 }
 return lines;
}
export function scheduleReviewLines(r){
 if(!['app_schedule_replace','replace_schedule','app_schedule_cancel','cancel','app_series_replace','wa_series_replace','app_schedule_batch'].includes(r?.action))return [];
 const out=[];
 const edits=contentReviewLines(r);
 const prior=localTime(r.planned_local),next=localTime(r.new_local);
 if(['app_schedule_replace','replace_schedule'].includes(r.action)){
  if(!prior||!next||prior===next&&!edits.length)throw Error('schedule_review_incomplete');
  out.push('Horário atual: '+prior,prior===next?'Horário mantido: '+next:'Novo horário: '+next,...edits);
 }else if(prior)out.push('Horário atual: '+prior);
 if(typeof r.publication_title==='string')out.push('Publicação: '+r.publication_title);
 else if(typeof r.title==='string'&&r.title!==r.campaign_title)out.push('Publicação: '+r.title);
 if(Array.isArray(r.previous_dates)&&r.previous_dates.length)out.push('Datas anteriores: '+r.previous_dates.map(v=>localTime(v)||String(v)).join(' · '));
 if(Array.isArray(r.dates)&&r.dates.length)out.push('Novas datas: '+r.dates.map(v=>localTime(v)||String(v)).join(' · '));
 if(Array.isArray(r.destinations)&&r.destinations.every(v=>typeof v==='string'))out.push('Destinos: '+r.destinations.join(', '));
 if(Number.isSafeInteger(r.pending_count))out.push('Mensagens pendentes: '+r.pending_count);
 if(Array.isArray(r.items))for(const item of r.items){const time=localTime(item.planned_local);if(time)out.push((item.title||'Publicação')+': '+time);}
 out.push('Fuso horário: Brasília (America/Sao_Paulo)');
 return out;
}
export function mountCampaignManagement(container,{rpc,challengeTotp,biometric,listOptions,connectionId,enabled}){
 const root=make('section'),input=make('input'),review=make('button','Revisar operação'),
  status=make('button','Consultar recibo'), confirm=make('button','Confirmar com autenticador'), face=make('button','Confirmar com Face ID / biometria'), prepare=make('button','Preparar Face ID / biometria'),
  details=make('div'),notice=make('p'),heading=make('h3','Gerenciamento de campanhas');
 root.className='monitor-block';notice.setAttribute('role','status');
 input.placeholder='Código da proposta ou ID da solicitação';input.setAttribute('aria-label',input.placeholder);
 input.autocomplete='off';confirm.hidden=true;
 for(const b of [review,status,confirm,face,prepare])b.type='button';
 const pending=make('div'),history=make('details'),list=make('div'),more=make('button','Mais propostas'),refresh=make('button','Atualizar propostas'),manual=make('details');
 pending.className=list.className='neo-ux-records';
 history.append(make('summary','Histórico de propostas'),list);manual.append(make('summary','Consulta por código'),input,status);
 more.type=refresh.type='button';more.hidden=true;review.hidden=true;
 const filters=make('div');filters.className='neo-ux-choices';filters.setAttribute('role','group');filters.setAttribute('aria-label','Canal da proposta');
 let channelFilter='';
 const channelOf=action=>action.startsWith('app_')?'app':'wa';
 const filterRows=()=>{for(const row of [...pending.children,...list.children])if(row.dataset.channel)row.hidden=Boolean(channelFilter)&&row.dataset.channel!==channelFilter;};
 for(const [key,text] of [['','Todas'],['app','App'],['wa','WhatsApp']]){
  const filter=make('button',text);filter.type='button';filter.setAttribute('aria-pressed',String(key===''));
  filter.onclick=()=>{channelFilter=key;for(const item of filters.children)item.setAttribute('aria-pressed',String(item===filter));filterRows();};filters.append(filter);
 }
 const alternate=make('details');alternate.append(make('summary','Usar autenticador'),confirm);
 const cards=make('div');cards.className='neo-ux-actions';cards.append(prepare,face);
 root.append(heading,refresh,filters,pending,more,history,manual,review,notice,details,cards,alternate);container.append(root);
 if(!enabled)notice.textContent='Em homologação: as alterações ainda não estão liberadas.';
 let reviewed=null,operationBusy=false,inboxReady=false;
 const canReview=()=>enabled&&inboxReady;
 const current=()=>root.isConnected;
 let cursor=null,loading=false,items=[];const seen=new Set();
 let armedId=null;
 const clear=()=>{biometric?.cancel();armedId=null;reviewed=null;alternate.hidden=true;confirm.hidden=prepare.hidden=face.hidden=true;details.textContent='';};
 clear();
 const busy=value=>{operationBusy=value;input.disabled=status.disabled=value;review.disabled=confirm.disabled=face.disabled=prepare.disabled=value||!canReview();for(const button of root.querySelectorAll('[data-management-choice]'))button.disabled=value||button.dataset.requiresReview==='true'&&!canReview();};
 const call=async(phase,data)=>{
  if(!current()||phase!=='status'&&!canReview())throw Error('management_disabled');
  const {data:value,error}=await rpc('neo_campaign_management_v82',{p_phase:phase,p_data:data});
  if(error||!current())throw Error('management_rpc_failed');return value;
 };
 const key=()=>{const value=input.value.trim();if(!uuid.test(value))throw Error('invalid_code');return value;};
 input.oninput=()=>{clear();review.hidden=false;};busy(false);
 review.onclick=async()=>{
  if(operationBusy||!canReview()||!current())return;
  clear();busy(true);
  try{
   const id=key(),r=await call('review',{id});
   if(r?.id!==id||!Object.hasOwn(labels,r.action))throw Error('invalid_review');
   details.textContent=[r.campaign_title,labels[r.action],impact[r.action],
    Number.isSafeInteger(r.affected_publication_count)?r.affected_publication_count+' publicação(ões)':null,...scheduleReviewLines(r)].filter(Boolean).join('\n');
   details.style.whiteSpace='pre-line';
   notice.textContent='Revise os dados antes de confirmar.';
   reviewed={id,action:r.action};prepare.hidden=!biometric;confirm.hidden=false;alternate.hidden=false;alternate.open=!biometric;
  }catch{notice.textContent='Proposta indisponível. Confira o código e a validade.';}
  finally{busy(false);}
 };
 status.onclick=async()=>{
  if(operationBusy||!current())return;
  clear();busy(true);
  try{
   const value=key();
   let r;
   try{r=await call('status',{id:value});}
   catch{r=await call('status',{connection_id:connectionId,request_id:value});}
   const receipt=make('details'),raw=make('pre');
   raw.textContent=JSON.stringify(r,null,2);
   receipt.append(make('summary','Detalhes técnicos'),raw);
   details.replaceChildren(make('p',receiptMessage(r)),receipt);
   notice.textContent='Confira o resultado registrado pelo servidor.';
  }catch{notice.textContent='Recibo indisponível.';}
  finally{busy(false);}
 };
 const receiptMessage=r=>({
  confirmed:'Operação confirmada pelo servidor.',completed:'Operação concluída.',
  recorded:'Recibo registrado pelo servidor.',registered:'Agendamento registrado pelo servidor.',pending:'A operação ainda está pendente.',
  expired:'O prazo da proposta expirou.'
 }[r?.state]||'Consulte os detalhes do recibo registrado pelo servidor.');
 const finish=async(id,proof)=>{
  const r=await call('confirm',{id,...(proof?{biometric_proof_id:proof}:{})});
  clear();details.textContent=[receiptMessage(r),localTime(r?.planned_local)?'Horário registrado: '+localTime(r.planned_local):null,typeof r?.batch_id==='string'?'Recibo: '+r.batch_id:null].filter(Boolean).join('\n');
  notice.textContent='';
 };
 prepare.onclick=async()=>{
  if(operationBusy||!reviewed||!biometric)return;
  const {id}=reviewed;busy(true);
  try{
   if(!await biometric.ready(id)){notice.textContent='Biometria indisponível nesta sessão. Você pode escolher o autenticador.';return;}
   if((await call('arm',{id}))?.state!=='armed')throw Error('management_not_armed');
   await biometric.prepare(id);
   armedId=id;face.hidden=false;prepare.hidden=true;
   notice.textContent='Toque em Confirmar com Face ID / biometria.';
  }catch{clear();notice.textContent='Não foi possível preparar a biometria. Consulte a proposta novamente.';}
  finally{busy(false);}
 };
 face.onclick=async()=>{
  if(operationBusy||!armedId||!current())return;
  const id=armedId;armedId=null;face.hidden=true;busy(true);
  try{const proof=await biometric.complete();await finish(id,proof);}
  catch{clear();notice.textContent='Confirmação não concluída. Consulte o recibo antes de repetir.';}
  finally{busy(false);if(!reviewed)void load(true);}
 };
 confirm.onclick=async()=>{
  if(operationBusy||!canReview()||!current()||!reviewed||!window.confirm(labels[reviewed.action]+'? '+(impact[reviewed.action]||'')))return;
  const {id}=reviewed;biometric?.cancel();armedId=null;face.hidden=true;busy(true);
  try{
   if((await call('arm',{id}))?.state!=='armed'||await challengeTotp()!==true)return;
   await finish(id);
  }catch{clear();notice.textContent='Resultado incerto. Consulte o recibo antes de tentar novamente.';}
  finally{busy(false);if(!reviewed)void load(true);}
 };
 async function load(reset=false){
  if(loading||operationBusy||!current()||typeof listOptions!=='function')return;
  loading=true;refresh.disabled=more.disabled=true;
  try{
   const page=await listOptions({connection_id:connectionId,after:reset?null:cursor});
   if(!current())return;
   if(page?.state==='disabled'){inboxReady=false;clear();items=[];seen.clear();cursor=null;list.replaceChildren();pending.textContent='Novas propostas ainda não estão liberadas.';more.hidden=true;busy(operationBusy);return;}
   if(page?.state!=='ok'||!Array.isArray(page.items)||page.items.length>30||page.items.some(p=>!uuid.test(p.id)||!uuid.test(p.request_id)||!Object.hasOwn(labels,p.action)||!['pending','recorded','expired'].includes(p.state))||page.next!=null&&!uuid.test(page.next))throw Error('invalid_inbox');
   inboxReady=true;busy(operationBusy);
   if(reset){items=[];seen.clear();}
   for(const p of page.items)if(!seen.has(p.id)){seen.add(p.id);items.push(p);}
   cursor=page.next;pending.replaceChildren();list.replaceChildren();
   for(const p of items){
    const row=make('div'),action=make('strong',labels[p.action]),label=make('p',p.state==='pending'?'Aguardando revisão':p.state==='recorded'?'Registrada':'Expirada');
    const choose=make('button',p.state==='pending'?'Revisar proposta':'Consultar recibo');choose.type='button';choose.setAttribute('data-management-choice','');choose.dataset.requiresReview=String(p.state==='pending');choose.disabled=operationBusy||p.state==='pending'&&!canReview();
    choose.onclick=()=>{if(operationBusy||choose.disabled||!current())return;input.value=p.id;if(p.state==='pending')void review.onclick();else void status.onclick();};
    row.dataset.channel=channelOf(p.action);
    if(typeof p.campaign_title==='string'&&p.campaign_title.trim())row.append(make('strong',p.campaign_title));
    row.append(action,label,choose);(p.state==='pending'?pending:list).append(row);
   }
   if(!items.some(p=>p.state==='pending'))pending.append(make('p','Nenhuma proposta pendente.'));
   filterRows();more.hidden=!cursor;
  }catch{if(current()){inboxReady=false;clear();busy(operationBusy);pending.textContent='Não foi possível consultar as propostas. Atualize a lista.';}}
  finally{loading=false;if(current())refresh.disabled=more.disabled=false;}
 }
 refresh.onclick=()=>void load(true);more.onclick=()=>void load(false);
 void load(true);
 const timer=setInterval(()=>{if(!current())clearInterval(timer);else if(!reviewed&&!operationBusy&&!cursor)void load(true);},30000);timer.unref?.();
 return ()=>{clearInterval(timer);biometric?.cancel();root.remove();};
}
