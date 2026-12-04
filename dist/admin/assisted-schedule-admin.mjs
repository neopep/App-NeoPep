// Browser-only preparation consent. All mutations remain in the existing native RPC.
const isId=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const button=(text)=>{const b=node('button',text);b.type='button';b.className='secondary';return b;};
const option=(value,label)=>{const e=node('option',label);e.value=value;return e;};
function reviewLines(preview){
 const rows=Array.isArray(preview?.publications)?preview.publications:[preview];
 if(!rows.length||rows.some(x=>!x||!['schedule','app_schedule'].includes(x.action)||!x.planned_local||!isId(x.publication_id)))throw Error('invalid_review');
 return rows.map(x=>({title:x.title||'Publicação',date:x.planned_local,revision:x.revision,details: x.action==='app_schedule'?{configuracao:x.settings,conteudo:x.blocks}: {destinos:x.destinations,conteudo:x.messages}}));
}
export function mountAssistedScheduleAdmin(container,{rpc,challengeTotp,listCampaigns,connectionId,enabled=false,allowApp=true}){
 if(!isId(connectionId))throw Error('invalid_connection');
 const root=node('section');root.className='monitor-block';
 root.append(node('h3','Agendamento assistido'),node('p','Autorize a IA a preparar o agendamento de uma campanha por até 1 hora. A confirmação continua no NeoPep, com revisão e autenticador.'));
 if(!enabled)root.append(node('p','Em homologação. A concessão e a confirmação serão habilitadas após a validação das autorizações.'));
 const form=node('form'),channel=node('select'),campaign=node('select'),more=button('Carregar mais campanhas'),grant=node('button','Conceder acesso por 1 hora'),status=node('p'),list=node('ul');
 status.setAttribute('role','status');channel.setAttribute('aria-label','Canal');campaign.setAttribute('aria-label','Campanha');
 channel.append(option('whatsapp','WhatsApp'));
 if(allowApp)channel.append(option('app','App'));
 grant.type='submit';grant.disabled=true;campaign.required=true;
 const label=(text,control)=>{const l=node('label',text);l.append(control);return l;};
 form.append(label('Canal',channel),label('Campanha',campaign),more,grant);root.append(form,status,list);container.append(root);
 let offset=0,epoch=0,loading=false,grantBusy=false;const selected=new Map();
 const active=()=>root.isConnected;
 const call=async(phase,data={},connection=true)=>{
  if(!active())throw Error('detached');
  if(!enabled&&phase!=='list')throw Error('assisted_disabled');
  const {data:value,error}=await rpc('neo_campaign_assisted_native_v1',{p_phase:phase,p_data:connection?{connection_id:connectionId,...data}:data});
  if(error||!active())throw Error('assisted_request_failed');return value;
 };
 async function load(reset=false){
  if(loading&&!reset)return;const token=++epoch;loading=true;more.disabled=true;grant.disabled=true;
  if(reset){offset=0;selected.clear();campaign.replaceChildren(option('','Selecione uma campanha'));}
  const lane=channel.value;
  try{
   const rows=await listCampaigns(lane,offset);
   if(!active()||token!==epoch)return;
   if(!Array.isArray(rows)||rows.length>50)throw Error('invalid_campaigns');
   for(const row of rows){if(!isId(row.campaign_id)||typeof row.title!=='string'||(row.status==='archived'||row.archived_at)||selected.has(row.campaign_id))continue;selected.set(row.campaign_id,row.title);campaign.append(option(row.campaign_id,row.title));}
   offset+=rows.length;more.hidden=rows.length<50;
  }catch{if(active()&&token===epoch)status.textContent='Não foi possível consultar as campanhas.';}
  finally{if(token===epoch){loading=false;more.disabled=grantBusy;grant.disabled=!enabled||grantBusy||!selected.has(campaign.value);}}
 }
 channel.onchange=()=>{void load(true);};campaign.onchange=()=>{grant.disabled=!enabled||loading||grantBusy||!selected.has(campaign.value);};more.onclick=()=>{void load(false);};
 const grantRows=async()=>{
  const rows=await call('list');if(!Array.isArray(rows))throw Error('invalid_grants');
  list.replaceChildren(...rows.map(row=>{
   const item=node('li');const open=!row.revoked_at&&Date.parse(row.expires_at)>Date.now();
   item.append(node('p',(row.channel==='app'?'App':'WhatsApp')+' · '+(row.revoked_at?'Revogada':open?'Ativa':'Expirada')+' · '+new Date(row.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})));
   item.append(node('small','Autorização: '+row.id));
   if(open&&enabled){
    const copy=button('Copiar autorização');copy.onclick=async()=>{try{await navigator.clipboard.writeText(row.id);status.textContent='Identificador da autorização copiado.';}catch{status.textContent='Selecione e copie o identificador exibido.';}};
    const revoke=button('Revogar');revoke.onclick=async()=>{if(!window.confirm('Revogar esta autorização de preparação?'))return;revoke.disabled=true;try{await call('revoke',{id:row.id});await grantRows();}catch{status.textContent='Não foi possível confirmar a revogação. Atualize a lista.';revoke.disabled=false;}};
    const review=node('details'),summary=node('summary','Revisar uma proposta'),request=node('input'),read=button('Consultar e revisar'),check=button('Consultar recibo'),out=node('div'),confirm=button('Confirmar agendamento');
    request.placeholder='ID da solicitação da IA';request.setAttribute('aria-label','ID da solicitação');request.autocomplete='off';confirm.hidden=true;
    let reviewed=null,reviewBusy=false;const clear=()=>{reviewed=null;confirm.hidden=true;out.replaceChildren();};
    request.oninput=clear;
    const args=()=>{const key=request.value.trim();if(!isId(key)||!isId(row.id))throw Error('invalid_request');return {grant_id:row.id,request_id:key};};
    const setBusy=value=>{reviewBusy=value;read.disabled=check.disabled=confirm.disabled=request.disabled=value;};
    read.onclick=async()=>{if(reviewBusy)return;clear();setBusy(true);try{const keys=args(),preview=await call('review',keys,false);const lines=reviewLines(preview);for(const x of lines){const card=node('article');card.append(node('h4',x.title),node('p','Data e horário: '+x.date.replace('T',' ')+' (Brasília)'),node('p','Revisão: '+String(x.revision??'')),node('pre',JSON.stringify(x.details,null,2)));out.append(card);}reviewed=keys;confirm.hidden=false;}catch{status.textContent='Não foi possível revisar. Confira o ID e a validade da proposta.';}finally{setBusy(false);}};
    check.onclick=async()=>{if(reviewBusy)return;clear();setBusy(true);try{const value=await call('status_browser',args(),false);out.append(node('pre',JSON.stringify(value,null,2)));}catch{status.textContent='Recibo indisponível.';}finally{setBusy(false);}};
    confirm.onclick=async()=>{if(reviewBusy||!reviewed)return;const keys=reviewed;if(!window.confirm('Confirmar o agendamento exatamente como exibido?'))return;setBusy(true);try{const armed=await call('arm',keys,false);if(armed?.state!=='armed')throw Error('not_armed');if(await challengeTotp()!==true)return;const receipt=await call('confirm',keys,false);clear();out.append(node('pre',JSON.stringify(receipt,null,2)));status.textContent='Confira o recibo do agendamento.';}catch{status.textContent='Não foi possível confirmar o resultado. Consulte o recibo antes de repetir.';clear();}finally{setBusy(false);}};
    review.append(summary,label('Solicitação',request),read,check,out,confirm);item.append(copy,revoke,review);
   }return item;
  }));
 };
 form.onsubmit=async event=>{
  event.preventDefault();if(!enabled||grantBusy||loading||!selected.has(campaign.value))return;
  const chosen={channel:channel.value,campaign_id:campaign.value};const name=selected.get(chosen.campaign_id);
  if(!window.confirm('Autorizar preparação por 1 hora para '+name+'? Nenhuma publicação será disparada.'))return;
  grantBusy=true;grant.disabled=channel.disabled=campaign.disabled=more.disabled=true;
  try{const armed=await call('grant_arm',chosen);if(armed?.campaign_id!==chosen.campaign_id||armed.channel!==chosen.channel||armed.connection_id!==connectionId||!isId(armed.id))throw Error('grant_mismatch');if(await challengeTotp()!==true)return;const issued=await call('grant_confirm',{id:armed.id});status.textContent=issued?.state==='active'?'Autorização criada. Copie o identificador na lista.':'Autorização não está ativa.';await grantRows();}
  catch{status.textContent='Não foi possível confirmar a autorização. Confira a lista antes de tentar novamente.';}
  finally{grantBusy=false;channel.disabled=campaign.disabled=more.disabled=false;grant.disabled=!enabled||loading||!selected.has(campaign.value);}
 };
 const refresh=button('Atualizar autorizações');refresh.onclick=()=>{void grantRows().catch(()=>{status.textContent='Autorizações indisponíveis.';});};root.append(refresh);
 void load(true);void grantRows().catch(()=>{status.textContent='Autorizações indisponíveis.';});
 return ()=>root.remove();
}
export function assistedBrowserCallbacks({client,accountId,current,listCampaigns,askCode,enabled=false}){
 const sameAccount=async()=>{if(!current())return false;const {data,error}=await client.auth.getSession();return !error&&current()&&data.session?.user?.id===accountId;};
 const guard=async()=>{if(!await sameAccount())throw Error('browser_account_changed');};
 return {
  enabled,
  async rpc(name,args){if(name!=='neo_campaign_assisted_native_v1'||(!enabled&&args?.p_phase!=='list'))throw Error('invalid_rpc');await guard();const result=await client.rpc(name,args);await guard();return result;},
  async listCampaigns(channel,offset){await guard();if(!['app','whatsapp'].includes(channel)||!Number.isSafeInteger(offset)||offset<0)throw Error('invalid_list');const result=await listCampaigns(channel,offset);await guard();return result;},
  async challengeTotp(){if(!enabled)throw Error('assisted_disabled');await guard();const {data,error}=await client.auth.mfa.listFactors();const factor=!error&&data?.totp?.find(x=>x.status==='verified');if(!factor)throw Error('browser_totp_unavailable');const code=await askCode();if(!code)return false;if(!/^\d{6}$/.test(code))throw Error('browser_totp_invalid');await guard();const {error:failure}=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code});if(failure)throw Error('browser_totp_invalid');await guard();return true;}
 };
}
export {reviewLines};
