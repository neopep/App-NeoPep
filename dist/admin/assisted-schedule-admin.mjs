// Browser-only preparation consent. All mutations remain in the existing native RPC.
const isId=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const button=(text)=>{const b=node('button',text);b.type='button';b.className='secondary';return b;};
const option=(value,label)=>{const e=node('option',label);e.value=value;return e;};
const messages={
 browser_reauth_required:'Entre novamente na conta para cadastrar o autenticador.',
 browser_totp_missing:'Cadastre um autenticador e reinicie a confirmação.',
 browser_totp_invalid:'Código inválido ou vencido. Use o código atual.',
 browser_session_expired:'Sua sessão expirou. Entre novamente.',
 browser_session_renewing:'A sessão está sendo renovada. Aguarde e tente novamente.',
 browser_session_unlinked:'Este navegador precisa ser vinculado à conexão antes de continuar.',
 browser_account_changed:'A conta mudou. Abra o painel novamente.',
 campaign_operation_media_execution_unverified:'O Connect Windows ainda não está pronto para executar esta publicação com mídia verificada. Nenhum agendamento foi registrado.'
};
const errorMessage=(error,fallback)=>Object.hasOwn(messages,error?.message)?messages[error.message]:fallback;
function authError(error,fallback){
 if(error?.message==='campaign_operation_media_execution_unverified')return Error(error.message);
 const code=error?.code||error?.message;
 if(['session_not_found','refresh_token_not_found','refresh_token_already_used','bad_jwt','jwt_expired'].includes(code))
  return Error('browser_session_expired');
 if(['session_renewing','refresh_in_progress','dedicated_session_renewing'].includes(code))
  return Error('browser_session_renewing');
 if(['browser_required','browser_not_linked','session_not_linked'].includes(code))
  return Error('browser_session_unlinked');
 return Error(fallback);
}
function reviewLines(preview){
 const rows=Array.isArray(preview?.publications)?preview.publications:[preview];
 if(!rows.length||rows.some(x=>!x||!['schedule','app_schedule'].includes(x.action)||!x.planned_local||!isId(x.publication_id)))throw Error('invalid_review');
 if(new Set(rows.map(x=>x.publication_id)).size!==rows.length)throw Error('invalid_review');
 return rows.map(x=>({title:x.title||'Publicação',date:x.planned_local,revision:x.revision,details: x.action==='app_schedule'?{configuracao:x.settings,conteudo:x.blocks}: {destinos:x.destinations,conteudo:x.messages}}));
}
// User-facing review: render the complete server snapshot as text, never HTML.
const reviewLabels={destinos:'Destinos',conteudo:'Conteúdo',configuracao:'Configuração',name:'Nome',label:'Nome',title:'Título',text:'Texto',caption:'Legenda',type:'Tipo',kind:'Tipo',group_name:'Grupo',group_names:'Grupos',filename:'Arquivo',mime:'Formato',audience:'Público',settings:'Configuração',blocks:'Conteúdo',messages:'Mensagens'};
function appendReviewValue(parent,value,depth=0){
 if(depth>12){parent.append(node('p','Consulte os detalhes completos abaixo.'));return;}
 if(value==null)return;
 if(Array.isArray(value)){const items=node('ul');for(const child of value){const li=node('li');appendReviewValue(li,child,depth+1);items.append(li);}parent.append(items);return;}
 if(typeof value==='object'){for(const [key,child] of Object.entries(value)){if(child==null||/^(?:id|.*_id|.*Id|fingerprint|selector|jid|.*_path|.*_url|url)$/i.test(key))continue;const group=node('div');group.append(node('strong',reviewLabels[key]||key.replaceAll('_',' ')));appendReviewValue(group,child,depth+1);parent.append(group);}return;}
 parent.append(node('p',typeof value==='boolean'?(value?'Sim':'Não'):String(value)));
}
function appendReadableReceipt(parent,value){
 const states={registered:'Agendamento registrado',pending:'Aguardando confirmação',expired:'Proposta expirada',cancelled:'Agendamento cancelado',paused:'Pausado',resumed:'Retomado'};
 parent.append(node('h4',states[value?.state]||'Consulte o resultado no histórico'));
 const detail=node('details');detail.append(node('summary','Detalhes do recibo'),node('pre',JSON.stringify(value,null,2)));parent.append(detail);
}
export function mountAssistedScheduleAdmin(container,{rpc,challengeTotp,authenticator,listCampaigns,connectionId,enabled=false,allowApp=true,grantBiometric,nativeBiometric}){
 if(!isId(connectionId))throw Error('invalid_connection');
 const root=node('section');root.className='monitor-block';
 root.append(node('h3','Agendamento assistido'),node('p','Confira as propostas da IA e confirme somente quando conteúdo, destino e horário estiverem corretos.'));
 if(!enabled)root.append(node('p','Em homologação. A concessão e a confirmação serão habilitadas após a validação das autorizações.'));
 const form=node('form'),channel=node('select'),campaign=node('select'),more=button('Carregar mais campanhas'),grant=node('button','Conceder acesso por 1 hora'),status=node('p'),list=node('ul');
 status.setAttribute('role','status');channel.setAttribute('aria-label','Canal');campaign.setAttribute('aria-label','Campanha');
 channel.append(option('whatsapp','WhatsApp'));
 if(allowApp)channel.append(option('app','App'));
 grant.type='submit';grant.disabled=true;campaign.required=true;
 const label=(text,control)=>{const l=node('label',text);l.append(control);return l;};
 const face=button('Confirmar concessão com Face ID / biometria'),cancelGrant=button('Cancelar confirmação');face.hidden=cancelGrant.hidden=true;
 form.append(label('Canal',channel),label('Campanha',campaign),more,grant,face,cancelGrant);const authorization=node('details');authorization.append(node('summary','Autorizar outra campanha'),form);authorization.open=true;
 const tabs=node('div');tabs.className='neo-ux-choices';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Agendamento assistido');
 list.classList.add('neo-ux-records');
 for(const [key,name] of [['pending','Pendentes'],['authorizations','Autorizações'],['history','Histórico']]){
  const tab=button(name);tab.dataset.assistedView=key;tab.setAttribute('aria-pressed',String(key==='pending'));
  tab.onclick=()=>{
   list.dataset.assistedView=key;authorization.hidden=key!=='authorizations';
   for(const child of tabs.children)child.setAttribute('aria-pressed',String(child===tab));
  };
  tabs.append(tab);
 }
 list.dataset.assistedView='pending';authorization.hidden=true;
 root.append(tabs,status,list,authorization);container.append(root);
 if(authenticator)mountAuthenticator(root,authenticator);
 let offset=0,epoch=0,loading=false,grantBusy=false;const selected=new Map();
 const active=()=>root.isConnected&&!root.closest('details:not([open])');
 let pendingGrant=null;
 const clearGrant=()=>{pendingGrant?.bio.cancel();pendingGrant=null;face.hidden=cancelGrant.hidden=true;};
 const lockGrant=value=>{grantBusy=value;channel.disabled=campaign.disabled=more.disabled=value;grant.disabled=value||!enabled||loading||!selected.has(campaign.value);};
 const call=async(phase,data={},connection=true)=>{
  if(!active())throw Error('detached');
  if(!enabled&&phase!=='list')throw Error('assisted_disabled');
  const {data:value,error}=await rpc('neo_campaign_assisted_native_v1',{p_phase:phase,p_data:connection?{connection_id:connectionId,...data}:data});
  if(error||!active())throw authError(error,'assisted_request_failed');return value;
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
  const activeRows=rows.filter(row=>!row.revoked_at&&Date.parse(row.expires_at)>Date.now());authorization.open=activeRows.length===0;const ordered=[...activeRows,...rows.filter(row=>!activeRows.includes(row))];const history=node('details');history.append(node('summary','Autorizações encerradas'));const historyList=node('ul');history.className='neo-ux-assist-history';history.append(historyList);let first=true;const auto=[];
  list.replaceChildren(...ordered.map(row=>{
   const item=node('li');const open=!row.revoked_at&&Date.parse(row.expires_at)>Date.now();
   item.append(node('p',(row.channel==='app'?'App':'WhatsApp')+' · '+(row.revoked_at?'Revogada':open?'Ativa':'Expirada')+' · '+new Date(row.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})));
   const technical=node('details');technical.append(node('summary','Detalhes da autorização'),node('small','Autorização: '+row.id));item.append(technical);
   if(open&&enabled){
    const copy=button('Copiar autorização');copy.onclick=async()=>{try{await navigator.clipboard.writeText(row.id);status.textContent='Identificador da autorização copiado.';}catch{status.textContent='Selecione e copie o identificador exibido.';}};
    const revoke=button('Revogar');revoke.onclick=async()=>{if(!window.confirm('Revogar esta autorização de preparação?'))return;revoke.disabled=true;try{await call('revoke',{id:row.id});await grantRows();}catch{status.textContent='Não foi possível confirmar a revogação. Atualize a lista.';revoke.disabled=false;}};
    const review=node('details'),summary=node('summary','Revisar uma proposta'),request=node('input'),read=button('Consultar e revisar'),check=button('Consultar recibo'),out=node('div'),confirm=button(nativeBiometric?'Preparar confirmação biométrica':'Confirmar agendamento'),faceConfirm=button('Confirmar agendamento com Face ID / biometria'),cancelConfirmation=button('Cancelar confirmação');faceConfirm.hidden=cancelConfirmation.hidden=true;
    request.placeholder='ID da solicitação da IA';request.setAttribute('aria-label','ID da solicitação');request.autocomplete='off';confirm.hidden=true;
    let reviewed=null,reviewBusy=false,pendingNative=null;const discardNative=()=>{pendingNative?.bio.cancel();pendingNative=null;faceConfirm.hidden=cancelConfirmation.hidden=true;};const clear=()=>{discardNative();reviewed=null;confirm.hidden=true;out.replaceChildren();};
    request.oninput=clear;
    const args=()=>{const key=request.value.trim();if(!isId(key)||!isId(row.id))throw Error('invalid_request');return {grant_id:row.id,request_id:key};};
    const setBusy=value=>{reviewBusy=value;read.disabled=check.disabled=confirm.disabled=request.disabled=faceConfirm.disabled=cancelConfirmation.disabled=value;};
    read.onclick=async()=>{if(reviewBusy)return;clear();setBusy(true);try{const keys=args(),preview=await call('review',keys,false);const lines=reviewLines(preview);for(const x of lines){const card=node('article');card.append(node('h4',x.title),node('p','Data e horário: '+x.date.replace('T',' ')+' (Brasília)'),node('p','Revisão: '+String(x.revision??'')));appendReviewValue(card,x.details);const technical=node('details');technical.append(node('summary','Detalhes completos da prévia'),node('pre',JSON.stringify(x.details,null,2)));card.append(technical);out.append(card);}if(!isId(preview?.id))throw Error('invalid_review');reviewed={keys,targetId:preview.id};confirm.hidden=false;}catch{status.textContent='Não foi possível revisar. Confira o ID e a validade da proposta.';}finally{setBusy(false);}};
    check.onclick=async()=>{if(reviewBusy)return;clear();setBusy(true);try{const value=await call('status_browser',args(),false);appendReadableReceipt(out,value);}catch{status.textContent='Recibo indisponível.';}finally{setBusy(false);}};
    const stillActive=()=>active()&&review.isConnected&&review.open===true;
    const prepareConfirmation=async(fromProposal=false)=>{
     if(reviewBusy||!reviewed||pendingNative||!stillActive())return;
     const selection=reviewed,keys=selection.keys;
     if((!nativeBiometric||!fromProposal)&&!window.confirm('Confirmar o agendamento exatamente como exibido?'))return;
     setBusy(true);
     try{
      if(!nativeBiometric&&authenticator&&!await authenticator.status())throw Error('browser_totp_missing');
      const armed=await call('arm',keys,false);
      if(armed?.state!=='armed'||!stillActive()||reviewed!==selection)throw Error('not_armed');
      if(nativeBiometric){
       const bio=nativeBiometric(connectionId,selection.targetId,stillActive);
       if(await bio.prepare()!=='armed'||!stillActive()||reviewed!==selection)throw Error('native_biometric_unavailable');
       pendingNative={bio,selection};confirm.hidden=true;faceConfirm.hidden=cancelConfirmation.hidden=false;faceConfirm.className='primary';
       status.textContent='Tudo pronto. Confira a prévia e confirme com Face ID.';return;
      }
      if(await challengeTotp()!==true)return;
      const receipt=await call('confirm',keys,false);clear();appendReadableReceipt(out,receipt);status.textContent='Confira o recibo do agendamento.';
     }catch(error){status.textContent=errorMessage(error,'Não foi possível confirmar o resultado. Consulte o recibo antes de repetir.');clear();}
     finally{setBusy(false);if(pendingNative){read.disabled=check.disabled=request.disabled=true;}}
    };
    confirm.onclick=()=>prepareConfirmation(false);
    faceConfirm.onclick=async()=>{
     if(reviewBusy||!pendingNative||!stillActive())return;
     const p=pendingNative;setBusy(true);
     try{
      const proof=await p.bio.complete();
      if(!stillActive()||pendingNative!==p||reviewed!==p.selection||proof?.purpose!=='native_confirmation'||proof.target_id!==p.selection.targetId||proof.connection_id!==connectionId||!isId(proof.proof_id))throw Error('native_biometric_mismatch');
      const receipt=await call('confirm',{...p.selection.keys,biometric_proof_id:proof.proof_id},false);
      if(!receipt||typeof receipt!=='object')throw Error('invalid_receipt');
      clear();appendReadableReceipt(out,receipt);status.textContent=receipt.state==='registered'?'Agendamento confirmado com biometria.':'Confira o recibo do agendamento.';
     }catch(error){if(stillActive())status.textContent=errorMessage(error,'Não foi possível confirmar o resultado. Consulte o recibo antes de repetir.');clear();}
     finally{setBusy(false);}
    };
    cancelConfirmation.onclick=()=>{if(reviewBusy)return;discardNative();setBusy(false);confirm.hidden=!reviewed;status.textContent='Confirmação cancelada. Revise antes de tentar novamente.';};
    review.addEventListener('toggle',()=>{if(!review.open){clear();setBusy(false);}});
    const proposals=node('ul'),browse=button('Atualizar propostas'),older=node('details'),olderList=node('ul'),moreProposals=button('Carregar mais propostas');older.className='neo-ux-assist-receipts';older.append(node('summary','Histórico de propostas'),olderList);moreProposals.hidden=true;
    let cursor=null,browsing=false,loaded=false;
    const loadProposals=async(reset=false)=>{
     if(browsing||reviewBusy||pendingNative||!active())return;
     if(reset){cursor=null;loaded=false;proposals.replaceChildren();olderList.replaceChildren();}
     browsing=true;browse.disabled=moreProposals.disabled=true;
     try{
      const {data,error}=await rpc('neo_campaign_assisted_requests_v82',{
       p_connection:connectionId,p_grant:row.id,p_after:cursor,p_limit:20});
      if(error||!active()||!review.isConnected||data?.state!=='ok'||data.channel!==row.channel||
       !Array.isArray(data.items)||data.items.length>20||(data.next!==null&&(!isId(data.next)||data.next===cursor))||
       data.items.some(x=>!isId(x?.request_id)||typeof x.title!=='string'||!['pending','recorded','expired'].includes(x.state)))
       throw Error('invalid_proposals');
      for(const proposal of data.items){
       const entry=node('li');entry.append(node('span',proposal.title+' · '+
        (proposal.state==='recorded'?'Registrada':proposal.state==='expired'?'Expirada':'Pendente')+
        (typeof proposal.planned_local==='string'?' · '+proposal.planned_local.replace('T',' ')+' (Brasília)':'')));
       if(proposal.state!=='expired'){
        const pick=button(proposal.state==='recorded'?'Abrir recibo':'Revisar agendamento');
        pick.onclick=async()=>{if(reviewBusy||pendingNative||!review.isConnected)return;clear();request.value=proposal.request_id;
         if(proposal.state==='recorded')return check.onclick();
         await read.onclick();if(nativeBiometric&&reviewed&&stillActive())await prepareConfirmation(true);};
        entry.append(pick);
       }
       if(proposal.state==='expired'){
        entry.append(node('p','Esta proposta venceu e não pode ser confirmada. Peça à IA uma nova proposta com horário futuro. Se a autorização ainda estiver ativa, não é preciso concedê-la novamente.'));
        entry.classList.add('neo-ux-assist-expired');
       }
       (proposal.state==='recorded'?olderList:proposals).append(entry);
      }
      if(!loaded&&!data.items.some(x=>x.state==='pending'||x.state==='expired'))proposals.append(node('li','Nenhum agendamento pendente nesta página.'));
      else if(!loaded&&!data.items.some(x=>x.state==='pending'))proposals.prepend(node('li','Não há confirmação pendente; as propostas abaixo expiraram.'));
      loaded=true;cursor=data.next;
      moreProposals.hidden=cursor===null;
     }catch{if(active()&&review.isConnected)status.textContent='Não foi possível listar. Se tiver o identificador, use a consulta abaixo.';}
     finally{browsing=false;browse.disabled=moreProposals.disabled=false;}
    };
    browse.onclick=()=>loadProposals(true);moreProposals.onclick=()=>loadProposals(false);
    review.addEventListener('toggle',()=>{if(review.open&&!loaded&&isId(row.campaign_id))void loadProposals(true);});
    const manual=node('details');manual.append(node('summary','Consulta manual (opcional)'),label('Solicitação',request),read,check);
    out.className='neo-ux-assist-result';review.className='neo-ux-assist-review';review.open=true;proposals.className='neo-ux-records';review.append(summary,browse,proposals,moreProposals,out,confirm,faceConfirm,cancelConfirmation,older,manual);technical.append(copy,revoke);item.prepend(review);
    if(first&&isId(row.campaign_id)){first=false;review.open=true;auto.push(()=>loadProposals(true));}
   }else{historyList.append(item);return null;}return item;
  }).filter(Boolean));if(historyList.childNodes.length)list.append(history);for(const start of auto)void start();
 };
 form.onsubmit=async event=>{
  event.preventDefault();if(!enabled||grantBusy||loading||!selected.has(campaign.value))return;
  const chosen={channel:channel.value,campaign_id:campaign.value};const name=selected.get(chosen.campaign_id);
  if(!window.confirm('Autorizar preparação por 1 hora para '+name+'? Nenhuma publicação será disparada.'))return;
  grantBusy=true;grant.disabled=channel.disabled=campaign.disabled=more.disabled=true;
  try{
   if(!grantBiometric&&authenticator&&!await authenticator.status())throw Error('browser_totp_missing');
   const armed=await call('grant_arm',chosen);
   if(armed?.campaign_id!==chosen.campaign_id||armed.channel!==chosen.channel||armed.connection_id!==connectionId||!isId(armed.id))throw Error('grant_mismatch');
   if(grantBiometric){
    const bio=grantBiometric(connectionId,armed.id,active);
    if(await bio.prepare()!=='armed'||!active())throw Error('grant_biometric_unavailable');
    pendingGrant={bio,id:armed.id};face.hidden=cancelGrant.hidden=false;status.textContent='Confirme a concessão de preparação para '+name+' com Face ID. Nenhum agendamento será executado.';return;
   }
   if(await challengeTotp()!==true)return;
   const issued=await call('grant_confirm',{id:armed.id});status.textContent=issued?.state==='active'?'Autorização criada. Copie o identificador na lista.':'Autorização não está ativa.';await grantRows();
  }catch(error){clearGrant();status.textContent=errorMessage(error,'Não foi possível confirmar a autorização. Confira a lista antes de tentar novamente.');}
  finally{if(!pendingGrant)lockGrant(false);}
 };
 face.onclick=async()=>{
  if(!pendingGrant||!active()||face.disabled)return;const p=pendingGrant;face.disabled=cancelGrant.disabled=true;
  try{
   const proof=await p.bio.complete();
   if(!active()||pendingGrant!==p||proof?.target_id!==p.id||proof.connection_id!==connectionId||proof.purpose!=='assisted_grant'||!isId(proof.proof_id))throw Error('grant_mismatch');
   const issued=await call('grant_confirm',{id:p.id,biometric_proof_id:proof.proof_id});
   if(issued?.state!=='active'||issued.id!==p.id)throw Error('grant_receipt_invalid');
   status.textContent='Autorização de preparação confirmada por biometria. Nenhum agendamento foi executado.';await grantRows();
  }catch(error){if(active())status.textContent=errorMessage(error,'Não foi possível confirmar o resultado. Atualize as autorizações antes de tentar novamente.');}
  finally{clearGrant();lockGrant(false);face.disabled=cancelGrant.disabled=false;}
 };
 cancelGrant.onclick=()=>{if(face.disabled)return;clearGrant();lockGrant(false);status.textContent='Confirmação cancelada.';};
 const refresh=button('Atualizar autorizações');refresh.onclick=()=>{void grantRows().catch(()=>{status.textContent='Autorizações indisponíveis.';});};root.append(refresh);
 void load(true);void grantRows().catch(()=>{status.textContent='Autorizações indisponíveis.';});
 return ()=>{clearGrant();root.remove();};
}
export function assistedBrowserCallbacks({client,accountId,current,listCampaigns,askCode,requireRecent,sameSession,enabled=false}){
 const guard=async()=>{
  if(!current())throw Error('browser_account_changed');
  const {data,error}=await client.auth.getSession();
  if(error||!data?.session)throw authError(error,'browser_session_expired');
  if(!current()||data.session.user?.id!==accountId||(sameSession&&!await sameSession(data.session)))throw Error('browser_account_changed');
 };
 const mfa=client.auth.mfa;
 const factors=async()=>{
  await guard();
  const {data,error}=await mfa.listFactors();
  await guard();
  if(error)throw authError(error,'browser_totp_unavailable');
  return data;
 };
 const verify=async(factorId,code)=>{
  if(!/^\d{6}$/.test(code))throw Error('browser_totp_invalid');
  await guard();
  const {error}=await mfa.challengeAndVerify({factorId,code});
  await guard();
  if(error)throw authError(error,'browser_totp_invalid');
  return true;
 };
 let pendingId=null, enrolling=false, changing=false;
 const authenticator={
  async status(){return (await factors()).totp?.some(x=>x.status==='verified')===true;},
  async begin(){
   if(enrolling||pendingId)throw Error('totp_setup_pending');
   enrolling=true;
   try{
    if(await authenticator.status())throw Error('totp_already_registered');
    if(typeof requireRecent!=='function'||await requireRecent()!==true)throw Error('browser_reauth_required');
    await guard();
    const {data,error}=await mfa.enroll({factorType:'totp',friendlyName:'NeoPep'});
    await guard();
    if(error||!data?.id||typeof data.totp?.qr_code!=='string'||
       !data.totp.qr_code.startsWith('data:image/svg+xml;utf-8,'))throw authError(error,'totp_setup_failed');
    pendingId=data.id;
    const svg=data.totp.qr_code.slice('data:image/svg+xml;utf-8,'.length);
    return {qr:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),
     manual:/^[A-Z2-7]{16,128}$/.test(data.totp.secret||'')?data.totp.secret:null};
   }finally{enrolling=false;}
  },
  async confirm(code){
   if(!pendingId||changing)throw Error('totp_setup_required');
   changing=true;
   try{await verify(pendingId,code);pendingId=null;}finally{changing=false;}
  },
  async cancel(){
   if(changing)throw Error('totp_setup_pending');
   if(!pendingId)return;
   const id=pendingId;
   await guard();
   const data=await factors();
   if(data.all?.some(x=>x.id===id&&x.status==='unverified')){
    const result=await mfa.unenroll({factorId:id});
    if(result.error)throw authError(result.error,'totp_setup_failed');
   }
   pendingId=null;
  }
 };
 return {
  enabled,authenticator,
  async rpc(name,args){if(!((name==='neo_campaign_assisted_native_v1'&&(enabled||args?.p_phase==='list'))||(enabled&&name==='neo_campaign_assisted_requests_v82')))throw Error('invalid_rpc');await guard();const result=await client.rpc(name,args);await guard();return result;},
  async listCampaigns(channel,offset){await guard();if(!['app','whatsapp'].includes(channel)||!Number.isSafeInteger(offset)||offset<0)throw Error('invalid_list');const result=await listCampaigns(channel,offset);await guard();return result;},
  async challengeTotp(){
   if(!enabled)throw Error('assisted_disabled');
   const factor=(await factors()).totp?.find(x=>x.status==='verified');
   if(!factor)throw Error('browser_totp_missing');
   const code=await askCode();
   return code?verify(factor.id,code):false;
  }
 };
}
export function mountAuthenticator(container,authenticator){
 const panel=node('details'),heading=node('summary','Autenticador'),status=node('p');
 const start=button('Cadastrar autenticador'),setup=node('form'),qr=node('img');
 const code=node('input'),label=node('label','Código de 6 dígitos'),confirm=node('button','Verificar cadastro');
 const cancel=button('Cancelar cadastro'),manual=node('details'),key=node('code');
 manual.append(node('summary','Configurar manualmente neste aparelho'),node('p','No autenticador, adicione uma chave do tipo baseada no tempo.'),key);
 let busy=false;
 status.setAttribute('role','status');qr.alt='QR Code para cadastrar o NeoPep no autenticador';
 qr.width=200;qr.height=200;
 code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.required=true;
 label.append(code);setup.append(qr,manual,label,confirm,cancel);setup.hidden=true;
 panel.append(heading,status,start,setup);container.append(panel);
 const clear=()=>{qr.removeAttribute('src');key.textContent='';manual.open=false;code.value='';setup.hidden=true;};
 const action=async(fn)=>{
  if(busy||!panel.isConnected)return;
  busy=true;start.disabled=confirm.disabled=cancel.disabled=true;
  try{await fn();}
  catch(error){status.textContent=errorMessage(error,'Não foi possível concluir o cadastro. Confira o autenticador e tente novamente.');}
  finally{busy=false;start.disabled=confirm.disabled=cancel.disabled=false;}
 };
 start.onclick=()=>action(async()=>{
  if(!setup.hidden)return;
  if(await authenticator.status()){status.textContent='Autenticador verificado.';start.hidden=true;return;}
  const enrollment=await authenticator.begin();
  if(!panel.isConnected)return;
  qr.src=enrollment.qr;manual.hidden=!enrollment.manual;key.textContent=enrollment.manual||'';setup.hidden=false;start.hidden=true;
  status.textContent='Escaneie o QR Code com seu aplicativo autenticador e digite o código atual.';
  code.focus();
 });
 setup.onsubmit=event=>{event.preventDefault();const entered=code.value.trim();code.value='';
  return action(async()=>{await authenticator.confirm(entered);clear();status.textContent='Autenticador verificado. Reinicie a operação para confirmar com um novo código.';});};
 cancel.onclick=()=>action(async()=>{clear();start.hidden=false;await authenticator.cancel();status.textContent='Cadastro cancelado.';});
 panel.addEventListener('toggle',()=>{
  if(!panel.open&&!setup.hidden&&!busy)void cancel.onclick();
 });
 return ()=>{clear();panel.remove();};
}

export {reviewLines};

export async function mountSchedulingDevices(root,{connectionId,rpc,deviceBiometric}){
 const status=node('p'),list=node('ul'),bind=button('Vincular este aparelho'),confirm=button('Confirmar vínculo com Face ID / biometria'),refreshButton=button('Atualizar dispositivos'),cancel=button('Cancelar');
 status.setAttribute('role','status');bind.hidden=confirm.hidden=cancel.hidden=true;
 root.replaceChildren(status,list,bind,confirm,cancel,refreshButton);
 const active=()=>root.isConnected&&status.parentElement===root&&!root.closest('details:not([open])');
 const biometric=deviceBiometric(connectionId,active);
 const call=async(phase,id)=>{
  if(!active())throw Error('browser_account_changed');
  const {data,error}=await rpc(phase,connectionId,id);
  if(!active())throw Error('browser_account_changed');
  if(error)throw authError(error,error.code==='PGRST202'?'devices_not_installed':'devices_unavailable');
  return data;
 };
 let canBind=false;
 const refresh=async()=>{
  canBind=false;biometric.cancel();bind.hidden=confirm.hidden=cancel.hidden=true;list.replaceChildren();
  const result=await call('list'),rows=result?.devices;
  if(result?.state!=='ok'||typeof result.current_linked!=='boolean'||typeof result.original_current!=='boolean'||!Array.isArray(rows)||rows.some(row=>!isId(row?.id)))throw Error('devices_unavailable');
  if(result.original_current)list.append(node('li','Este aparelho é a sessão original da conexão.'));
  for(const row of rows){
   const item=node('li',(row.current?'Este aparelho':'Outro aparelho')+' · '+(row.revoked_at?'Revogado':row.active?'Ativo':'Expirado ou desconectado'));
   if(row.active&&result.current_linked){
    const revoke=button('Revogar vínculo');
    revoke.onclick=()=>run(async()=>{if(!window.confirm('Revogar este vínculo?'))return;await call('revoke',row.id);await refresh();});
    item.append(revoke);
   }
   list.append(item);
  }
  status.textContent=result.current_linked?'Este aparelho está vinculado à conexão.':'Vincule este aparelho usando sua biometria cadastrada. Isso não autoriza campanhas.';
  canBind=!result.current_linked;bind.hidden=!canBind;
 };
 let busy=false;
 const run=async task=>{
  if(busy||!active())return;busy=true;for(const b of [bind,confirm,cancel,refreshButton])b.disabled=true;
  try{await task();}
  catch(error){if(active()){biometric.cancel();canBind=false;bind.hidden=confirm.hidden=cancel.hidden=true;status.textContent=error.message==='devices_not_installed'?'Vinculação ainda não disponível no servidor.':'Não foi possível confirmar o vínculo. Atualize os dispositivos antes de tentar novamente.';}}
  finally{busy=false;for(const b of [bind,confirm,cancel,refreshButton])b.disabled=false;}
 };
 bind.onclick=()=>run(async()=>{
  if(!canBind)return;
  if(!window.confirm('Vincular este aparelho à conexão selecionada? Nenhuma campanha será autorizada.'))return;
  const state=await biometric.prepare();if(!active())return;
  if(state==='already_linked'){await refresh();return;}
  if(state!=='armed')throw Error('devices_unavailable');
  bind.hidden=true;confirm.hidden=cancel.hidden=false;status.textContent='Confirme o vínculo com a segurança nativa do aparelho.';
 });
 confirm.onclick=()=>run(async()=>{confirm.hidden=cancel.hidden=true;await biometric.complete();await refresh();});
 cancel.onclick=()=>run(refresh);
 refreshButton.onclick=()=>run(refresh);
 await run(refresh);
}
