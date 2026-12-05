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
export function mountCampaignManagement(container,{rpc,challengeTotp,connectionId,enabled}){
 const root=make('section'),input=make('input'),review=make('button','Revisar operação'),
  status=make('button','Consultar recibo'), confirm=make('button','Confirmar com autenticador'),
  details=make('pre'),notice=make('p'),heading=make('h3','Gerenciamento de campanhas');
 root.className='monitor-block';notice.setAttribute('role','status');
 input.placeholder='Código da proposta ou ID da solicitação';input.setAttribute('aria-label',input.placeholder);
 input.autocomplete='off';confirm.hidden=true;
 for(const b of [review,status,confirm])b.type='button';
 root.append(heading,input,review,status,confirm,notice,details);container.append(root);
 if(!enabled)notice.textContent='Em homologação: as alterações ainda não estão liberadas.';
 let reviewed=null;
 const current=()=>root.isConnected;
 const clear=()=>{reviewed=null;confirm.hidden=true;details.textContent='';};
 const busy=value=>{input.disabled=status.disabled=value;review.disabled=confirm.disabled=value||!enabled;};
 const call=async(phase,data)=>{
  if(!current()||phase!=='status'&&!enabled)throw Error('management_disabled');
  const {data:value,error}=await rpc('neo_campaign_management_v82',{p_phase:phase,p_data:data});
  if(error||!current())throw Error('management_rpc_failed');return value;
 };
 const key=()=>{const value=input.value.trim();if(!uuid.test(value))throw Error('invalid_code');return value;};
 input.oninput=clear;busy(false);
 review.onclick=async()=>{
  clear();busy(true);
  try{
   const id=key(),r=await call('review',{id});
   if(r?.id!==id||!Object.hasOwn(labels,r.action))throw Error('invalid_review');
   details.textContent=JSON.stringify(r,null,2);
   notice.textContent=[labels[r.action],impact[r.action]].filter(Boolean).join(' · ');
   reviewed={id,action:r.action};confirm.hidden=false;
  }catch{notice.textContent='Proposta indisponível. Confira o código e a validade.';}
  finally{busy(false);}
 };
 status.onclick=async()=>{
  clear();busy(true);
  try{
   const value=key();
   let r;
   try{r=await call('status',{id:value});}
   catch{r=await call('status',{connection_id:connectionId,request_id:value});}
   details.textContent=JSON.stringify(r,null,2);
   notice.textContent='Confira o resultado registrado pelo servidor.';
  }catch{notice.textContent='Recibo indisponível.';}
  finally{busy(false);}
 };
 confirm.onclick=async()=>{
  if(!reviewed||!window.confirm(labels[reviewed.action]+'? '+(impact[reviewed.action]||'')))return;
  const {id}=reviewed;busy(true);
  try{
   if((await call('arm',{id}))?.state!=='armed'||await challengeTotp()!==true)return;
   const r=await call('confirm',{id});clear();details.textContent=JSON.stringify(r,null,2);
   notice.textContent='Confira o resultado registrado pelo servidor.';
  }catch{clear();notice.textContent='Resultado incerto. Consulte o recibo antes de tentar novamente.';}
  finally{busy(false);}
 };
 return ()=>root.remove();
}
