'use strict';
(function () {
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const date=value=>value?new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
 const local=value=>value?.replace('T',' ')||'';
 const saoPauloDay=value=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value).reduce((o,p)=>({...o,[p.type]:p.value}),{});
  return parts.year+'-'+parts.month+'-'+parts.day;
 };
 const dateBadge=pub=>{
  const stamp=pub.batches[0]?.due_at;
  const day=stamp?saoPauloDay(new Date(stamp)):pub.planned_local?.slice(0,10);
  if(!day)return '<strong>Sem data</strong>';
  const d=new Date(day+'T12:00:00Z');
  if(!Number.isFinite(d.getTime()))return '<strong>Sem data</strong>';
  const month=new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',month:'short'}).format(d).replace('.','').toUpperCase();
  const hour=stamp?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp)):pub.planned_local.slice(11,16);
  return '<strong class="central-date-day">'+d.getUTCDate()+'</strong><small>'+month+' '+d.getUTCFullYear()+'</small><span class="central-date-hour">'+escape(hour)+'</span>';
 };
 const button=(action,label,id='',kind='secondary')=>`<button type="button" class="${kind}" data-central="${action}" data-id="${escape(id)}">${label}</button>`;
 const aiBadge=row=>row?.creation_origin==='connect_ai'
  ?'<span aria-label="Criado com IA" title="Criado com IA" style="display:flex;align-items:center;justify-content:center;width:1.6rem;height:1.6rem;border:1px solid currentColor;border-radius:50%;font-size:.65rem;font-weight:700;margin-top:.25rem">IA</span>':'';
 const symbols={rename:'<path d="m4 16 12-12 4 4L8 20H4z"/><path d="m14 6 4 4"/>',archive:'<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v12h14V8M9 12h6"/>',delete:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>'};
 symbols.schedule_one='<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/>';
 symbols.schedule_campaign=symbols.schedule_global=symbols.schedule_one;
 symbols.filter='<path d="M3 5h18M6 12h12M10 19h4"/><circle cx="8" cy="5" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/>';
 const icon=name=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbols[name]}</svg>`;
 const iconAction=(action,label)=>`<button type="button" class="secondary central-icon" data-central="${action}" aria-label="${label}" title="${label}">${icon(action)}</button>`;
 const labels={paused:'Pausada',draft:'Rascunho',scheduled:'Agendada',waiting:'Aguardando',active:'Ativa',in_progress:'Em processamento',completed:'Concluída',accepted:'Aceita pelo cliente',refused:'Recusada',uncertain:'Incerta',cancelled:'Cancelada',archived:'Arquivada',legacy:'Manual legado'};
 function state(pub){
  const batch=pub.batches[0];
  if(!batch)return pub.legacy_dispatch?'legacy':'draft';
  const states=batch.states||[];
  if(states.includes('uncertain'))return 'uncertain';
  if(states.includes('leased')||states.includes('started'))return 'in_progress';
  if(states.includes('refused'))return 'refused';
  if(states.includes('waiting'))return new Date(batch.due_at)>new Date()?'scheduled':'waiting';
  if(states.includes('accepted'))return 'accepted';
  return 'cancelled';
 }
 // WhatsApp acceptance is not a recipient delivery/read receipt.
 const waLabels={video_conversion_failed:'Vídeo não enviado: falha na conversão',paused_previous_421:'Envio pausado por rejeição anterior',delivered:'Entrega confirmada',server_ack:'Recebido pelo WhatsApp',send_error:'Falha informada pelo WhatsApp',accepted:'Entrega não confirmada',scheduled:'Agendada',waiting:'Aguardando envio',deadline_reached:'Prazo de envio atingido',checking_connection:'Verificando conexão',reconnecting:'Reconectando WhatsApp',connection_ready:'Conexão confirmada',computer_offline:'Computador offline',authentication_required:'Autenticação necessária',connection_delayed:'Envio atrasado — WhatsApp desconectado',in_progress:'Enviando',refused:'Falha no envio',uncertain:'Envio não confirmado',cancelled:'Cancelada',partial:'Envio parcial',draft:'Rascunho',legacy:'Manual legado',unknown:'Estado não registrado'};
 const originLabels={publish:'Manual',schedule:'Agendamento único',recurring:'Recorrente'};
 const kindLabels={file:'Arquivo',document:'Material da Biblioteca',product:'Produto da Loja',product_draft:'Galeria de produtos',text:'Texto',image:'Imagem',video:'Vídeo',link:'Link'};
 function waBatchState(batch,now=Date.now()){
  const states=batch?.states||[];
  if(!states.length)return batch?.cancelled_at?'cancelled':'unknown';
  if(states.some(s=>!['waiting','leased','started','accepted','refused','uncertain','cancelled'].includes(s)))return 'unknown';
  if(states.includes('uncertain'))return 'uncertain';
  if(states.includes('leased')||states.includes('started'))return 'in_progress';
  if(states.includes('waiting'))return batch.deadline_reached===true?'deadline_reached':(Object.hasOwn(waLabels,batch.preparation_state)?batch.preparation_state:Date.parse(batch.due_at)>now?'scheduled':'waiting');
  if(Number(batch.video_conversion_count||0)>0&&!states.includes('accepted'))return 'video_conversion_failed';
  if(Number(batch.blocked_count||0)>0&&!states.includes('accepted'))return 'paused_previous_421';
  if(states.every(s=>s==='accepted')){
   const total=Number(batch.message_count||states.length);
   if(Number(batch.send_error_count||0)>0)return Number(batch.delivery_count||0)>0?'partial':'send_error';
   if(total>0&&Number(batch.delivery_count||0)===total)return 'delivered';
   if(total>0&&Number(batch.server_ack_count||0)===total)return 'server_ack';
   return 'accepted';
  }
  if(states.includes('accepted'))return 'partial';
  if(states.includes('refused'))return 'refused';
  return 'cancelled';
 }
 function waActive(batch){return (batch?.states||[]).some(s=>['waiting','leased','started'].includes(s));}
 function waNeedsAttention(batch){const state=waBatchState(batch);return state!=='delivered'&&state!=='cancelled';}
 function waHistory(batch){return !waActive(batch)||(batch?.states||[]).includes('uncertain');}
 function seriesProgress(occurrences,publications,now=Date.now()){
  const rows=(occurrences||[]).map(o=>{const pub=publications.find(p=>p.id===o.publication_id),batch=pub?.batches?.find(b=>b.id===o.batch_id);
   return {...o,pub,batch,state:waBatchState(batch,now),pending:waNeedsAttention(batch),history:waHistory(batch)};});
  const sent=rows.filter(r=>r.state==='delivered').length,pending=rows.filter(r=>r.pending).length,cancelled=rows.filter(r=>r.state==='cancelled').length;
  const failed=rows.filter(r=>['refused','uncertain','send_error','partial','unknown','paused_previous_421','video_conversion_failed'].includes(r.state)).length;
  const next=rows.filter(r=>waActive(r.batch)).sort((a,b)=>a.local_time.localeCompare(b.local_time))[0];
  return {rows,sent,pending,cancelled,failed,next,total:rows.length};
 }
 function stableDraft(value){return JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);}
 function sameDraft(saved,draft){try{return stableDraft(typeof saved==='string'?JSON.parse(saved):saved)===stableDraft(draft);}catch{return false;}}
 function canEditScheduled(pub,now=Date.now()){
  const b=pub?.batches?.[0];return Boolean(!pub?.deleted_at&&!pub?.legacy_dispatch&&b&&!b.cancelled_at&&b.origin==='schedule'&&(Date.parse(b.due_at)>now||(pub.private_format&&b.deadline_reached===true))&&b.states?.length&&b.states.every(s=>s==='waiting'));
 }
 function groupLine(pub,batch){
  const names=batch?.group_names||pub.draft_group_names||[],count=batch?.group_count??pub.draft_group_count??names.length;
  return '<p class="sub central-group-names"><strong>'+ (count===1?'Grupo: ':'Grupos: ')+'</strong>'+escape(names.length?names.join(' · ')+(count>names.length?' · +'+(count-names.length)+' sem nome registrado':''):count?count+' destino(s) selecionado(s)':'Nenhum selecionado')+'</p>';
 }
 function deliveryLine(batch){
  const count=batch?.message_count||batch?.states?.length||0,delivered=Number(batch?.delivery_count||0),server=Number(batch?.server_ack_count||0);
  if(!batch)return '';if(Number(batch.video_conversion_count||0)>0)return '<p class="sub">'+escape(batch.video_conversion_count+' vídeo(s) não enviado(s). Confira o conversor no NeoPep Connect. Nenhum documento substituto foi enviado.')+'</p>';if(Number(batch.blocked_count||0)>0)return '<p class="sub">'+escape(batch.blocked_count+' envio(s) pausado(s) por rejeição anterior. Não reenviar automaticamente.')+'</p>';if(!batch.states?.includes('accepted'))return ['refused','uncertain','unknown'].includes(waBatchState(batch))?'<p class="sub">Envio não confirmado. Confira o histórico antes de tentar novamente.</p>':'';
  if(batch?.send_error_count)return '<p class="sub">Falha informada pelo WhatsApp'+escape(batch.send_error_codes?.length?' · Código '+batch.send_error_codes.join(', '):'')+'. Não reenviar automaticamente.</p>';
  if(count&&delivered===count)return '<p class="sub">Entrega confirmada a pelo menos um destinatário por mensagem.</p>';
  return '<p class="sub">'+escape(delivered?delivered+' de '+count+' mensagens com entrega confirmada (ao menos um destinatário).':server?'Recebimento pelo servidor WhatsApp confirmado; entrega ao grupo não confirmada.':'Envio solicitado; entrega ao grupo não confirmada.')+'</p>';
 }
 function groupResults(batch,pub=null,allowRetry=false){
  if(!Array.isArray(batch?.group_results)||!batch.group_results.length)return '';
  const rows=batch.group_results;
  const count=rows.filter(r=>waBatchState({...r,due_at:batch.due_at})==='delivered').length;
  const failed=rows.filter(r=>['send_error','refused','uncertain','partial','paused_previous_421','video_conversion_failed'].includes(waBatchState({...r,due_at:batch.due_at}))).length;
  const pending=rows.length-count-failed-rows.filter(r=>waBatchState({...r,due_at:batch.due_at})==='cancelled').length;
  return '<div class="central-group-results"><p class="sub central-group-summary"><strong>Resultado por grupo</strong> · '+count+' confirmado(s)'+(failed?' · '+failed+' com falha ou parcial':'')+(pending?' · '+pending+' pendente(s)':'')+'</p>'+rows.map(r=>{
   const state=waBatchState({...r,due_at:batch.due_at});
   const color=state==='delivered'?'accepted':['send_error','refused','uncertain','partial','paused_previous_421','video_conversion_failed'].includes(state)?'refused':state==='cancelled'?'cancelled':'waiting';
   const info=[r.video_conversion_count?'Confira o conversor no NeoPep Connect':'',r.blocked_count?'Pausa local: rejeição anterior':'',r.delivery_count?Number(r.delivery_count)+' de '+Number(r.message_count)+' mensagem(ns) com entrega confirmada':'',r.send_error_codes?.length?'Código '+r.send_error_codes.join(', '):'',r.delivered_at?'Entrega: '+date(r.delivered_at):'',r.failed_at?'Falha: '+date(r.failed_at):''].filter(Boolean).join(' · ');
   const alreadyRetried=pub?.batches?.some(b=>b.retry_of===batch.id&&b.group_results?.some(g=>g.destination===r.destination));
   const expiredPartial=batch.deadline_reached===true&&Array.isArray(r.states)&&r.states.includes('waiting')&&r.states.includes('accepted')&&r.states.every(s=>s==='waiting'||s==='accepted')&&Number(r.delivery_count||0)>0;
   const retry=allowRetry&&pub?.id&&!batch.retry_of&&!batch.cancelled_at&&!alreadyRetried&&r.destination&&(Number(r.blocked_count||0)+Number(r.video_conversion_count||0)>0||expiredPartial)
    ?'<button type="button" class="secondary" data-central="retry_group" data-id="'+escape(pub.id)+'" data-batch="'+escape(batch.id)+'" data-destination="'+escape(r.destination)+'">'+(expiredPartial?'Recuperar mensagens pendentes':'Revisar reenvio deste grupo')+'</button>':'';
   return '<div class="central-group-result"><strong>'+escape(r.name||'Grupo sem nome registrado')+'</strong><span class="campaign-state central-status-'+color+'">'+escape(waLabels[state]||waLabels.unknown)+'</span>'+(info?'<small class="sub">'+escape(info)+'</small>':'')+retry+'</div>';
  }).join('')+'</div>';
 }
 function batchHistory(batches,pub=null,allowRetry=false){
  return (batches||[]).map(b=>'<section class="central-group-history"><p class="sub"><strong>'+escape(date(b.due_at)||'Horário não registrado')+'</strong> · '+escape(waLabels[waBatchState(b)])+(b.retry_of?' · Reenvio individual':'')+'</p>'+(groupResults(b,pub,allowRetry)||groupLine({},b)+deliveryLine(b))+'</section>').join('');
 }
 function retryConfirmation(preview,groupName){
  if(preview?.eligible!==true||preview.dispatch_allowed!==true||typeof preview.fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(preview.fingerprint)||!Number.isInteger(preview.retry_count)||preview.retry_count<1||!Array.isArray(preview.messages)||preview.messages.length!==preview.retry_count)return null;
  return 'Confirmar novo envio somente para '+groupName+'?\n\n'+preview.retry_count+' mensagem(ns) comprovadamente não transmitida(s). '+Number(preview.preserved_delivered_count||0)+' entrega(s) anterior(es) serão preservadas.\n\n'+preview.messages.map((m,i)=>String(i+1)+'. '+(kindLabels[m.kind]||m.kind)+(m.original_name?' · '+m.original_name:'')+(m.body?'\n'+m.body:'')).join('\n\n')+'\n\nEsta tentativa será registrada separadamente e não poderá ser repetida automaticamente.';
 }
 function canRepublish(pub){
  const states=(pub.batches||[]).flatMap(batch=>batch.states||[]);
  return !pub.deleted_at&&!pub.legacy_dispatch&&states.includes('accepted')&&states.every(s=>s==='accepted'||s==='cancelled');
 }
 function mount({root,cloud,legacy,openLegacy,recoverLegacy,onConnect,channel='whatsapp',onCross,onNoticeOpen}){
  const isApp=channel==='app',channelLabel=isApp?'App':'WhatsApp';
  const testEnvironment=window.NEO_CONFIG?.campaignTestEnabled===true;
  let current=null, detail=null, weekly=[], rows=[], filter='', search='', view='agenda', dateFilter='', dateCampaign=null, screen='', busy=false, formKey='', page=0, more=false, noticeCount=0;
  const account=cloud.user.id;
  const active=()=>root.isConnected&&cloud.user?.id===account;
  const rpc=(action,values={})=>cloud.campaignCentral(action,{campaign_id:current,...values});
  const weeklyRpc=(action,values={})=>cloud.campaignWeekly(action,{campaign_id:current,...values});
  const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  function weeklyDates(rule){
   const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(new Date()).reduce((result,part)=>({...result,[part.type]:part.value}),{});
   const today=`${parts.year}-${parts.month}-${parts.day}`, now=today+'T'+parts.hour+':'+parts.minute;
   const start=Date.parse(rule.start+'T00:00:00Z'),horizon=Date.parse(today+'T00:00:00Z')+89*86400000;
   const end=rule.end?Date.parse(rule.end+'T00:00:00Z'):horizon;
   if(!Number.isFinite(start)||!Number.isFinite(end)||end>horizon||start>end||rule.start<today||rule.count<1||rule.count>24)return [];
   const times=[...new Set(rule.times)].sort();
   if(times.length!==rule.times.length||!times.length||times.length>8||times.some(time=>!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)))return [];
   const perDay=rule.day_times;
   const validTime=t=>typeof t==='string'&&/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t);
   if(perDay!==undefined&&(rule.frequency!=='weekly'||!perDay||typeof perDay!=='object'||Array.isArray(perDay)||!rule.days.length||Object.keys(perDay).length!==rule.days.length||rule.days.some(d=>!validTime(perDay[d]))||Object.keys(perDay).some(d=>!rule.days.includes(Number(d))||String(Number(d))!==d)))return [];
   const dates=[];
   for(let at=start;at<=end&&dates.length<rule.count;at+=86400000){
    const day=new Date(at);
    if(rule.frequency!=='daily'&&!rule.days.includes(day.getUTCDay()))continue;
    for(const time of perDay?[perDay[day.getUTCDay()]]:times){
     const occurrence=day.toISOString().slice(0,10)+'T'+time;
     if(occurrence>now&&dates.length<rule.count)dates.push(occurrence);
    }
   }
   return dates;
  }
  let batchReady=false,batchSelectionReady=false,batchProposal=null;
  const selectedCampaigns=new Set();
  let loadEpoch=0,appRepeatReady=false,appScheduleEditReady=false,appSeries=[],reviewReady=false;
  const legacyStates=new Map();
  let statusTimer=null,statusRefreshing=false;
  const legacyKey='neo-campaign-editor:'+account+':'+channel+':new';
  const pointer=()=> 'neo-campaign-central:'+account+':'+current;
  const getLocal=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const setLocal=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
  const removeLocal=key=>{try{localStorage.removeItem(key);}catch{}};
  function localDrafts(){
   const prefix='neo-campaign-editor:'+account+':'+channel+':'+current+':',found=[],cleanIds=new Set();
   const dirty=item=>{
    if(!item?.draft||!Array.isArray(item.draft.blocks))return false;
    if(item.attempt||item.productAttempt||item.dispatchAttempt||item.photoCaptionEditing||Object.keys(item.pendingGeneralCaptions||{}).length)return true;
    const compose=String(item.compose||'').trim();
    if(item.editing){
     const block=item.draft.blocks.find(b=>b.id===item.editing);
     if(!block||compose!==String(block.text||'').trim())return true;
    }else if(compose)return true;
    return !sameDraft(item.savedDraft,item.draft);
   };
   try{for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);if(!key?.startsWith(prefix))continue;
    const id=key.slice(prefix.length);
    try{const item=JSON.parse(localStorage.getItem(key));if(!item?.draft||!Array.isArray(item.draft.blocks))continue;
     if(!dirty(item)){cleanIds.add(id);continue;}
     found.push({id,item});
    }catch{}
   }}catch{}
   const pending=getLocal(pointer());
   if(pending&&!found.some(r=>r.id===pending)){
    const saved=typeof detail!=='undefined'&&detail?.publications?.some(p=>p.id===pending);
    if(saved||cleanIds.has(pending)){if(typeof removeLocal==='function')removeLocal(pointer());}
    else found.push({id:pending,item:null});
   }
   return found;
  }
  function localDraftCards(rows=localDrafts()){return rows.map(({id,item})=>{
   const d=item?.draft,pub=detail.publications.find(p=>p.id===id),locked=Boolean(pub&&(pub.deleted_at||pub.legacy_dispatch||pub.batches?.length));
   return `<article class="monitor-block central-local-draft"><div class="between"><strong>${escape(d?.title||'Nova publicação')}</strong><span class="campaign-state">${locked?'Alterações não salvas':'Rascunho local'}</span></div><p class="sub">${d?.blocks?.length||0} bloco(s) · ${d?.groups?.length||0} grupo(s)${d?.planned_local?' · '+escape(local(d.planned_local)):''}${item?.compose?.trim()?' · Texto em edição':''}</p><div class="inline-actions">${button('resume',locked?'Recuperar alterações':'Abrir rascunho',id)}${button('discard','Descartar',id)}</div></article>`;
  }).join('');}
  async function reconcileLocalDrafts(){
   const campaignId=current;
   for(const {id,item} of localDrafts()){
    const pub=detail?.publications?.find(p=>p.id===id);
    if(!pub||!item?.draft||item.attempt||item.productAttempt||item.dispatchAttempt||item.photoCaptionEditing||Object.keys(item.pendingGeneralCaptions||{}).length||!active()||current!==campaignId)continue;
    const compose=String(item.compose||'').trim(),block=item.editing&&item.draft.blocks.find(b=>b.id===item.editing);
    if(compose!==(item.editing?String(block?.text||'').trim():''))continue;
    const key='neo-campaign-editor:'+account+':'+channel+':'+campaignId+':'+id,raw=getLocal(key);
    if(!raw)continue;
    try{
     const saved=await rpc('load',{publication_id:id});
     if(!active()||current!==campaignId)return;
     if(saved?.revision===item.revision&&sameDraft(saved.draft,item.draft)&&getLocal(key)===raw){
      const alias='neo-campaign-editor:'+account+':'+channel+':'+item.editorId;
      if(getLocal(alias)===raw)removeLocal(alias);
      removeLocal(key);if(getLocal(pointer())===id)removeLocal(pointer());
     }
    }catch{/* Never discard unverified recovery data. */}
   }
  }
  function show(message){if(active())root.querySelector('[data-central-status]').textContent=message;}
  function status(pub){if(!isApp&&pub.edit_pending&&view==='agenda')return 'Rascunho · reagendar';const b=pub.batches?.[0];return isApp?labels[state(pub)]:waLabels[b?waBatchState(b):pub.legacy_dispatch?'legacy':'draft'];}
  function stopStatusPoll(){if(statusTimer!==null){clearTimeout(statusTimer);statusTimer=null;}}
  async function refreshVisibleStatus(force=false){
   if(statusRefreshing||!active()||screen!=='detail'||!current||(!force&&busy)||root.hidden||document.visibilityState==='hidden')return;
   const campaignId=current;
   statusRefreshing=true;
   try{
    const latest=await cloud.campaignCentral('get',{campaign_id:campaignId});
    if(!active()||current!==campaignId||screen!=='detail')return;
    if(!isApp){
     const series=await weeklyRpc('list').catch(()=>weekly);
     if(!active()||current!==campaignId||screen!=='detail')return;
     if(!force&&(root.querySelector('details[open],input:checked')||document.querySelector('dialog[open]')))return;
     if(force||JSON.stringify(latest)!==JSON.stringify(detail)||JSON.stringify(series)!==JSON.stringify(weekly)){detail=latest;weekly=series;details();}
     if(force)show('Estados atualizados a partir do servidor.');
     return;
    }
    detail=latest;
    for(const pub of latest.publications||[]){
     const node=[...root.querySelectorAll('[data-central-publication]')]
      .find(article=>article.dataset.centralPublication===pub.id);
     if(!node)continue;
     const badge=node.querySelector('.campaign-state');
     if(badge)badge.textContent=pub.deleted_at?'Excluída':status(pub);
     if(!pub.batches[0]?.states?.includes('waiting'))node.querySelector('[data-central="cancel"]')?.remove();
    }
    if(force)show('Estados atualizados a partir do servidor.');
   }catch{if(force)show('Não foi possível atualizar os estados. Verifique a conexão e tente novamente.');}
   finally{statusRefreshing=false;}
  }
  function scheduleStatusPoll(){
   stopStatusPoll();
   if(!active()||screen!=='detail'||!detail)return;
   const states=isApp?detail.publications.map(pub=>state(pub)):detail.publications.flatMap(pub=>pub.batches.map(b=>waActive(b)?(Date.parse(b.due_at)>Date.now()?'scheduled':'waiting'):waBatchState(b)));
   const interval=states.some(value=>value==='waiting'||value==='in_progress')?10000:
    states.includes('scheduled')||(!isApp&&detail.publications.some(p=>p.batches.some(b=>b.sent_at&&Date.now()-Date.parse(b.sent_at)<600000&&(b.delivery_count||0)<(b.message_count||b.states?.length||0))))?30000:null;
   if(interval===null)return;
   statusTimer=setTimeout(async()=>{
    statusTimer=null;
    await refreshVisibleStatus();
    if(active()&&screen==='detail')scheduleStatusPoll();
   },interval);
  }
  function campaignState(row){
   if(row.archived_at)return 'archived';
   if(row.paused_at||row.legacy&&row.status==='paused')return 'paused';
   if(row.legacy)return row.status==='archived'?'archived':row.status==='active'?'active':row.status==='draft'?'draft':'legacy';
   return row.next_at?'scheduled':row.pending||row.problems?'active':row.publications===row.drafts?'draft':row.drafts?'active':'completed';
  }
  function redraw(content){
   if(active())root.innerHTML='<p class="sub" role="status" data-central-status></p>'+content;
  }
  function switchCampaign(row){
   if(row.archived_at||row.legacy&&(!legacyStates.get(row.campaign_id)?.can_toggle||row.status==='archived')||!row.legacy&&!Object.prototype.hasOwnProperty.call(row,'paused_at'))return '';
   const enabled=row.legacy?row.status==='active':!row.paused_at;return `<button type="button" class="central-campaign-switch" role="switch" aria-checked="${enabled}" aria-label="${enabled?'Desativar':'Ativar'} campanha ${escape(row.title)}" title="${enabled?'Desativar':'Ativar'} campanha" data-central="toggle_enabled" data-id="${escape(row.campaign_id)}" data-enabled="${enabled}"><span class="central-switch-track" aria-hidden="true"></span><small>${enabled?'Ligada':'Desligada'}</small></button>`;
  }
  function list(){
   stopStatusPoll();
   screen='list';current=null;detail=null;
   const seen=new Set(rows.map(row=>row.campaign_id));
   const legacyApp=isApp&&filter==='legacy';
   const feed=[...(legacyApp?[]:rows),...legacy().filter(row=>(legacyApp?(row.popup_enabled!==false||row.push_requested):!isApp&&row.whatsapp_enabled)&&!row.structured_review_only&&!seen.has(row.id)&&!legacyStates.get(row.id)?.deleted).map(row=>({...row,campaign_id:row.id,legacy:true,status:legacyStates.get(row.id)?.status||row.status}))];
   const visible=feed.filter(row=>(legacyApp||!filter||campaignState(row)===filter)&&(row.title||'').toLocaleLowerCase('pt-BR').includes(search));
   redraw(`<div class="between"><h2>Campanhas ${channelLabel}</h2>${button('new','+ Nova campanha','','primary')}${batchReady?iconAction('schedule_global','Revisar agendamento das campanhas selecionadas')+
     '<span data-central-selected-count>'+selectedCampaigns.size+' selecionada(s)</span>':''}</div>${!isApp?'<div class="inline-actions">'+button('notices','Avisos administrativos'+(noticeCount?' ('+noticeCount+')':''))+'</div>':''}
    <div class="central-filters"><label class="central-search">${icon('search')}<input type="search" aria-label="Buscar campanha" placeholder="Buscar campanha" data-central-search value="${escape(search)}"></label><label>Estado<select data-central-filter>
    ${[['','Todas'],['draft','Rascunhos'],['active','Ativas'],['paused','Pausadas'],['scheduled','Agendadas'],['completed','Concluídas'],['archived','Arquivadas'],['legacy','Legadas']].map(([value,label])=>`<option value="${value}" ${filter===value?'selected':''}>${label}</option>`).join('')}</select></label>
    ${!isApp&&getLocal(legacyKey)?button('recover','Continuar rascunho anterior'):''}</div>${legacyApp?'<p class="sub">Histórico anterior da área App. Consulte os registros sem reativá-los ou abrir o editor antigo.</p>':''}<div data-central-feed>
    ${visible.map(row=>`<article class="monitor-block central-campaign-card"><div class="between"><h3>${escape(row.title)}</h3>${batchReady&&!row.legacy&&!row.archived_at&&!row.paused_at?`<label class="check"><input type="checkbox" name="batch-campaign" value="${escape(row.campaign_id)}" ${selectedCampaigns.has(row.campaign_id)?'checked':''}> Selecionar campanha</label>`:''}<div class="central-card-state"><span class="campaign-state">${labels[campaignState(row)]}</span>${switchCampaign(row)}</div></div>
    <p class="sub">${row.legacy?(isApp?'Campanha App existente · fluxo anterior':'Campanha manual · fluxo legado'):`${row.publications} publicação(ões) · ${row.drafts} rascunho(s) · ${row.pending||0} pendente(s) · ${row.problems||0} com problema${row.next_at?' · Próxima: '+date(row.next_at):''}`}</p>
    ${row.creation_origin==='connect_ai'?'<small>'+escape(date(row.created_at)||'Sem data')+'</small>'+aiBadge(row):''}
    ${row.origin_channel?'<p class="sub">Criada a partir do '+(row.origin_channel==='app'?'App':'WhatsApp')+'</p>':''}${legacyApp?'':button(row.legacy?'legacy':'open',row.legacy?'Abrir campanha existente':'Abrir campanha',row.campaign_id)}
    ${row.legacy&&legacyStates.get(row.id)?.can_delete?button('delete_legacy',isApp?'Excluir':'Excluir campanha manual',row.id):''}</article>`).join('')||'<p>Nenhuma campanha com esse filtro.</p>'}
    </div>${more?button('more','Carregar mais campanhas'):''}`);
  }
  async function refreshLegacy(){
   const ids=[...new Set(legacy().filter(row=>isApp?(row.popup_enabled!==false||row.push_requested)&&!row.whatsapp_enabled&&!row.structured_review_only:row.whatsapp_enabled).map(row=>row.id))];
   for(let i=0;i<ids.length;i+=50){
    const batch=await rpc('legacy_states',{ids:ids.slice(i,i+50)}).catch(()=>null);
    if(!active()||!Array.isArray(batch))return;
    for(const id of ids.slice(i,i+50))legacyStates.delete(id);
    for(const entry of batch)legacyStates.set(entry.id,entry);
   }
  }
  async function refresh(append=false){
   const epoch=++loadEpoch;
   const [batch,,notices,capabilities]=await Promise.all([rpc('list',{offset:append?page:0}),refreshLegacy(),!isApp?rpc('admin_notices').catch(()=>null):null,append?null:rpc('schedule_batch_capabilities',{channel}).catch(()=>null)]);
   if(!active()||epoch!==loadEpoch)return;
   if(!append){
    batchReady=capabilities?.enabled===true&&typeof cloud.confirmCampaignOperation==='function'&&typeof cloud.campaignOperationBrowser==='function';
    batchSelectionReady=batchReady&&capabilities.publication_selection===true;
    if(!batchReady)selectedCampaigns.clear();
   }
   noticeCount=Number(notices?.unread||0);rows=append?[...rows,...batch]:batch;page=rows.length;more=batch.length===50;
   list();
  }
  async function noticePanel(){
   stopStatusPoll();const epoch=++loadEpoch;screen='notices';current=null;detail=null;
   const [r,preferences]=await Promise.all([rpc('admin_notices'),cloud.campaignNoticePreferences?.().catch(()=>null)]);if(!active()||epoch!==loadEpoch)return;
   noticeCount=Number(r?.unread||0);const items=Array.isArray(r?.items)?r.items:[];
   const fields=[['app','Publicações App'],['whatsapp','Publicações WhatsApp'],['completed','Envios concluídos'],['failed','Falhas de campanha'],['connection','Reconexão e desconexão do WhatsApp']];
   const settings=preferences?`<details><summary>Preferências de push administrativo</summary><form data-admin-notice-preferences>${fields.map(([key,label])=>`<label class="check"><input type="checkbox" name="${key}" ${preferences[key]?'checked':''}> ${label}</label>`).join('')}<button type="submit" class="secondary">Salvar preferências</button></form></details>`:'';
   redraw(button('back','‹ Campanhas')+'<div class="between"><h2>Avisos administrativos</h2>'+button('notices','Atualizar')+'</div>'+settings+'<p class="sub">'+escape(noticeCount)+' não lido(s)</p>'+items.map(n=>'<article class="monitor-block"><div class="between"><strong>'+escape(n.title)+'</strong><small class="sub">'+escape(date(n.created_at)||'')+'</small></div><p>'+escape(n.body)+'</p>'+
    (n.campaign_id&&onNoticeOpen?button('notice_open','Abrir campanha',n.channel+':'+n.campaign_id):'')+(n.read_at?'<small class="sub">Lido</small>':button('notice_read','Marcar como lido',n.id))+'</article>').join('')+(items.length?'':'<p>Nenhum aviso novo.</p>'));

  }
  async function creation(){
   screen='create';formKey=crypto.randomUUID();
   redraw(`${button('back','‹ Campanhas')}<h2>Nova campanha</h2><form data-central-form="create" class="campaign-central-form">
    <label>Nome da campanha<input name="title" required maxlength="120" autocomplete="off"></label>
    <p class="sub">Canal ${channelLabel}. Os horários são independentes por publicação.</p><div data-central-destination></div>
    <button type="submit" class="primary">Criar campanha</button></form>`);
   root.querySelector('[name=title]').focus();
   if(isApp)return;
   try{
    const groups=await cloud.campaignWhatsAppSync('catalog');
    const ready=groups.filter(item=>item.state==='eligible');
    if(active()&&screen==='create')root.querySelector('[data-central-destination]').textContent=
     ready.length+' grupo(s) sincronizado(s). Escolha até 30 destinos individualmente em cada publicação.';
   }catch{}

  }
  async function appResults(publicationId,offset=0,search='',filter='all'){
   const campaignId=current;
   const result=await cloud.campaignAppReport('results',{campaign_id:campaignId,publication_id:publicationId||null,offset,search,filter});
   if(!active()||current!==campaignId)return;
   stopStatusPoll();screen='report';
   const rate=(n,d)=>Number(d)>0?new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:1}).format(Number(n)/Number(d)):'—';
   const publication=detail.publications.find(row=>row.id===publicationId);
   redraw(`${button('agenda','‹ Agenda')}<h2>Resultados · ${escape(publication?.title||detail.title)}</h2>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0">${[[testEnvironment?'Público registrado':'Público elegível',result.eligible],['Alcance',rate(result.eligible_viewers,result.eligible)],['Exibições',result.views],['Sem exibição',result.not_viewed],['Usuários alcançados',result.viewers],...(!testEnvironment?[['Cliques',result.clickers],['Taxa de cliques',rate(result.clickers,result.viewers)]]:[])].map(([label,value])=>`<div class="monitor-block"><strong style="display:block;font-size:1.5rem">${escape(value)}</strong><small>${escape(label)}</small></div>`).join('')}</div>
    ${testEnvironment?'':`<h3>Notificações push</h3><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${[['Aceitos pelo provedor',result.push_accepted],['Pendentes',result.push_pending],['Falhas',result.push_failed],['Indisponíveis',result.push_unavailable],['Sem autorização ou dispositivo',result.push_unauthorized]].map(([label,value])=>`<div class="monitor-block"><strong style="display:block;font-size:1.3rem">${escape(value)}</strong><small>${escape(label)}</small></div>`).join('')}</div>`}
    <form data-app-report-search><label>Pesquisar nome<input name="search" type="search" maxlength="100" value="${escape(search)}"></label>
    <label>Filtro<select name="filter"><option value="all">Todos os resultados</option><option value="viewed" ${filter==='viewed'?'selected':''}>Visualizaram</option><option value="not_viewed" ${filter==='not_viewed'?'selected':''}>Ainda não visualizaram</option>${testEnvironment?'':[['clicked','Clicaram'],['push_processed','Push aceito pelo provedor'],['push_failed','Falha no push'],['push_pending','Push pendente'],['push_unavailable','Dispositivo indisponível'],['push_unauthorized','Sem autorização ou dispositivo']].map(([value,label])=>`<option value="${value}" ${filter===value?'selected':''}>${label}</option>`).join('')}</select></label>
    <button type="submit" class="secondary">Buscar</button></form>
    <div>${result.rows.map(row=>`<article class="monitor-block"><strong>${escape(row.name)}</strong><p>${escape(row.plan||'Plano não informado')} · ${escape(row.views)} exibição(ões)${testEnvironment?'':' · '+escape(row.clicks)+' clique(s) · push aceitos: '+escape(row.push_accepted)+', falhas: '+escape(row.push_failed)+', pendentes: '+escape(row.push_pending)+', indisponíveis: '+escape(row.push_unavailable)}</p>
      <details><summary>Detalhes do usuário</summary><small>Primeira exibição: ${escape(date(row.first_view))} · Última exibição: ${escape(date(row.last_view))}</small><div>${row.views?button('app_results_history','Exibições e cliques',row.user_id):''}<div data-app-history></div></div></details></article>`).join('')||'<p>Nenhuma exibição com esses filtros.</p>'}</div>
    <div class="inline-actions">${offset?button('app_results_previous','Anterior'):''}${result.has_more?button('app_results_next','Próxima'):''}</div>`);
   reportQuery={publicationId,offset,search,filter};
  }
  let reportQuery=null;
  root.addEventListener('submit',async event=>{
   if(event.target.matches('[data-admin-notice-preferences]')){
    event.preventDefault();
    if(busy||!active())return;
    busy=true;
    try{const preferences=Object.fromEntries([...event.target.querySelectorAll('input[type=checkbox]')].map(field=>[field.name,field.checked]));await cloud.campaignNoticePreferences({preferences});await noticePanel();}
    catch{show('Não foi possível salvar as preferências.');}
    finally{busy=false;}
    return;
   }
   if(!event.target.matches('[data-app-report-search]')||!reportQuery)return;
   event.preventDefault();
   if(busy||!active())return;
   busy=true;
   const form=new FormData(event.target);
   try{await appResults(reportQuery.publicationId,0,String(form.get('search')||''),String(form.get('filter')||'all'));}
   catch{show('Resultados indisponíveis. Confira a autorização e a versão do servidor.');}
   finally{busy=false;}
  });
  function details(){
   screen='detail';
   const editable=!detail.archived_at,paused=Boolean(detail.paused_at);
   const localRows=localDrafts(); // Reconcile the local pointer before rendering the add button.
   const all=detail.publications||[];
   const grouped=new Set(!isApp?weekly.flatMap(s=>(s.occurrences||[]).filter(o=>{
    const p=all.find(p=>p.id===o.publication_id);return p?.batches?.length===1&&p.batches[0].id===o.batch_id&&!p.deleted_at;
   }).map(o=>o.publication_id)):[]);
   const items=isApp?(view==='history'?all:all.filter(pub=>!pub.deleted_at)):all.filter(pub=>!grouped.has(pub.id)&&
    (view==='history'?pub.deleted_at||pub.legacy_dispatch||pub.batches.some(waHistory):!pub.deleted_at&&!pub.legacy_dispatch));
   const draftOnly=pub=>!pub.deleted_at&&!pub.legacy_dispatch&&(!pub.batches.length||pub.edit_pending);
   const stamp=pub=>pub.edit_pending?pub.planned_local||'':pub.batches[0]?.due_at||pub.planned_local||'';
   const timeKey=pub=>{const value=stamp(pub);const n=Date.parse(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/.test(value)?value+'-03:00':value);return Number.isFinite(n)?n:0;};
   const ordered=[...items].sort((a,b)=>timeKey(b)-timeKey(a)||String(a.id).localeCompare(String(b.id)));
   const undated=ordered.filter(pub=>draftOnly(pub)&&!pub.planned_local);
   const datedDrafts=ordered.filter(pub=>draftOnly(pub)&&Boolean(pub.planned_local));
   const dated=ordered.filter(pub=>!draftOnly(pub));
   const cards=(entries,historyCard=false)=>entries.map(pub=>{
    const batch=pub.edit_pending&&view==='agenda'&&!historyCard?null:pub.batches[0],waState=pub.deleted_at?'cancelled':batch?waBatchState(batch):'draft',locked=Boolean(pub.deleted_at)||pub.legacy_dispatch||Boolean(batch&&(batch.cancelled_at==null||batch.states?.some(value=>value!=='cancelled')));
    const cardState=pub.deleted_at?'cancelled':paused&&(isApp?['waiting','scheduled','draft'].includes(state(pub)):waActive(batch))?'paused':isApp?state(pub):waState;
    const tone=['delivered','accepted','completed'].includes(cardState)&&(!isApp?cardState==='delivered':true)?'success':['send_error','refused','uncertain','partial','paused_previous_421','video_conversion_failed'].includes(cardState)?'failure':['accepted','server_ack','unknown'].includes(cardState)?'unconfirmed':['scheduled','waiting','in_progress','paused','active'].includes(cardState)?'pending':'neutral';
    return `<article class="monitor-block central-publication" data-card-tone="${tone}" data-central-publication="${escape(pub.id)}" data-day="${escape(batch?.due_at?saoPauloDay(new Date(batch.due_at)):(pub.planned_local||'').slice(0,10))}"><div class="central-date-badge">${dateBadge(batch?pub:{...pub,batches:[]})}${aiBadge(pub)}</div><div class="central-publication-body"><div class="central-publication-title"><strong>${escape(pub.title)}</strong><span class="campaign-state central-status-tone-${tone}">${pub.deleted_at?'Excluída':paused&&['waiting','scheduled','draft'].includes(state(pub))?'Pausada':status(pub)}</span></div>
     ${!isApp&&batch?'<div class="central-origin"><span class="campaign-state">'+escape(batch.retry_of?'Reenvio individual':originLabels[batch.origin]||'Origem não registrada')+'</span></div><p class="sub central-timestamps">Configurado: '+escape(date(batch.configured_at)||'Não registrado')+'<br>Previsto: '+escape(date(batch.due_at)||'Não registrado')+(batch.sent_at?'<br>Solicitação de envio: '+escape(date(batch.sent_at)):'')+'</p>':''}
     <p class="sub">${pub.kinds?.length||0} ${isApp?'bloco(s)':'mensagem(ns)'}${pub.kinds?.length?' · '+escape(pub.kinds.map(k=>kindLabels[k]||k).join(', ')):''}</p>
     ${!isApp?(groupResults(batch,pub,editable&&!paused&&!pub.deleted_at)||groupLine(pub,batch)+deliveryLine(batch)):''}
     ${localRows.some(r=>r.id===pub.id)?'<p class="sub">Alterações locais não salvas</p><div class="inline-actions">'+button('resume','Recuperar alterações',pub.id)+button('discard','Descartar alterações locais',pub.id)+'</div>':''}
     ${view==='agenda'&&!historyCard&&editable&&!paused&&pub.planned_local&&!locked&&(isApp||!pub.private_format)?`<label class="check"><input type="checkbox" name="selected-publication" value="${escape(pub.id)}" aria-label="Selecionar para agendamento em lote"> Selecionar para agendamento</label><div class="inline-actions">${button('edit','Abrir para agendar ou publicar',pub.id)}</div>`:''}
     ${batchReady&&view==='agenda'&&!historyCard&&editable&&!paused&&!locked&&pub.planned_local&&!localRows.some(row=>row.id===pub.id)?'<button type="button" class="secondary central-icon" aria-label="Revisar agendamento desta publicação" title="Revisar agendamento desta publicação" data-central="schedule_one" data-id="'+escape(pub.id)+'">'+icon('schedule_one')+'</button>':''}
     <details class="central-action-menu"><summary aria-label="Opções da publicação">⋯</summary><div class="central-action-popover">${(!isApp||appScheduleEditReady)&&editable&&!paused&&canEditScheduled(pub)?button('edit_scheduled',batch?.deadline_reached===true?'Reagendar':'Editar agendamento',pub.id):button('edit',locked||!editable?'Ver publicação':'Editar publicação',pub.id)}
     ${!isApp&&!pub.private_format&&reviewReady&&editable&&!paused&&!locked?button('request_review','Solicitar aprovação de outro admin',pub.id):''}
     ${!isApp&&!pub.private_format&&editable&&canRepublish(pub)?button('republish_edit','Editar e republicar',pub.id):''}
     ${editable&&!pub.deleted_at&&(isApp||!pub.private_format)?button('duplicate_form','Duplicar / distribuir',pub.id)+((isApp?appRepeatReady:!paused&&typeof cloud.campaignWeekly==='function')?button('weekly_form',isApp?'Preparar repetição':'Programar repetição',pub.id):''):''}
     ${batch?.states?.includes('waiting')&&editable&&!pub.deleted_at?button('cancel','Cancelar pendências',pub.id):''}
     ${editable&&!pub.deleted_at?button('delete_publication','Excluir publicação',pub.id):''}</div></details>
     ${isApp?button('app_results','Resultados da publicação',pub.id):''}
     ${view==='history'||historyCard||(!isApp&&batch&&waNeedsAttention(batch)&&!waActive(batch))?`<div data-central-history="${escape(pub.id)}">${button('attempts','Ver tentativas e recibos',pub.id)}</div>`:''}</div></article>`;
   }).join('');
   const seriesCards=()=>weekly.filter(item=>Array.isArray(item.occurrences)&&item.occurrences.length).map(item=>{
    const p=seriesProgress(item.occurrences,all);
    if(view==='agenda'&&!p.pending||view==='history'&&!p.rows.some(r=>r.history))return '';
    const title=all.find(pub=>pub.id===item.publication_id)?.title||'Publicação recorrente';
    const frequency=item.rule?.frequency==='daily'?'Diariamente':item.rule?.frequency==='weekly'?'Semanalmente':'Datas programadas';
    const summary=p.failed?'Com falha ou pendência':p.pending?(paused?'Pausada':'Aguardando confirmação'):p.failed?'Com falha ou pendência':p.cancelled===p.total?'Cancelada':p.cancelled?'Concluída com cancelamentos':'Concluída';
    return `<article class="monitor-block central-series-card" data-central-series="${escape(item.id)}" data-day="${escape((p.rows.filter(r=>r.pending).map(r=>r.local_time).sort().at(-1)||p.rows.at(-1)?.local_time||'').slice(0,10))}">
     <div class="between"><strong>${escape(title)}</strong><span class="campaign-state central-status-${p.pending?(paused?'paused':'scheduled'):p.failed?'refused':p.sent===p.total?'accepted':'cancelled'}">${summary}</span></div>
     <div class="central-origin"><span class="campaign-state">Recorrente</span></div>
     <p class="sub">${frequency} · Configurado: ${escape(date(item.configured_at)||'Não registrado')}${p.next?' · Próxima: '+escape(local(p.next.local_time)):''}</p>
     ${groupLine({draft_group_names:[...new Set(p.rows.flatMap(r=>r.batch?.group_names||[]))],draft_group_count:Math.max(0,...p.rows.map(r=>r.batch?.group_count||0))},null)}
     <div class="central-series-progress"><span>Entregas confirmadas: ${p.sent} de ${p.total}</span><progress max="${p.total}" value="${p.sent}" aria-label="Progresso de envios"></progress><span>${p.pending} pendente(s) · ${p.failed} com falha ou incerta(s) · ${p.cancelled} cancelada(s)</span></div>
     <details data-series-calendar="${escape(item.id)}"><summary>Ver calendário de envios</summary><div class="central-series-dates">${p.rows.map(r=>`<div class="central-series-occurrence"><div class="between"><strong>${escape(local(r.local_time))}</strong><span class="campaign-state central-status-${r.state}">${paused&&r.pending?'Pausada':waLabels[r.state]}</span></div>${r.batch?.sent_at?'<p class="sub">Solicitação de envio: '+escape(date(r.batch.sent_at))+'</p>':''}${groupResults(r.batch,r.pub,editable&&!paused&&!r.pub?.deleted_at)||deliveryLine(r.batch)}${r.pub?button('edit','Ver publicação',r.pub.id)+((view==='history'||r.history)?'<div data-central-history="'+escape(r.pub.id)+'">'+button('attempts','Ver tentativas e recibos',r.pub.id)+'</div>':''):''}</div>`).join('')}</div></details>
     <div class="inline-actions">${view==='agenda'&&editable&&item.state!=='cancelled'?(!paused?button('weekly_edit','Editar datas',item.id):'')+(item.state==='scheduled'?button('weekly_pause','Pausar',item.id):'')+button('weekly_cancel','Cancelar repetição',item.id):''}</div></article>`;
   }).join('');
   redraw(`${button('back','‹ Campanhas')}<section class="central-campaign-heading"><h2>${escape(detail.title)}</h2><div class="central-campaign-icons">${switchCampaign(detail)}${batchReady&&editable&&!paused?iconAction('schedule_campaign','Revisar agendamento da campanha'): ''}${editable?iconAction('rename','Renomear')+iconAction('archive','Arquivar'):''}${iconAction('delete','Excluir campanha')}${editable&&onCross?button('copy_channel',isApp?'Copiar para WhatsApp':'Copiar para App'):''}${cloud.campaignOperationAvailable?.(channel)?button('connect_ai_review','Revisar proposta do Connect AI'):''}</div></section>
    ${paused?'<p class="central-pause-notice" role="status">Campanha desligada. As publicações pendentes não serão despachadas. Conteúdo e histórico preservados.</p>':''}<p class="sub">${channelLabel} ·  ${all.filter(pub=>!pub.deleted_at).length} publicação(ões)${editable?'':' · Arquivada'}${detail.origin_channel?' · Criada no '+(detail.origin_channel==='app'?'App':'WhatsApp'):''}</p>
    ${detail.copied_rules?.length?`<details class="space"><summary>Recorrências da campanha de origem · ${detail.copied_rules.length}</summary><p class="sub">Datas copiadas como rascunhos. As regras originais são referência e não estão ativas neste canal.</p>${detail.copied_rules.map(r=>`<p class="sub">${escape((r.dates||[]).map(local).join(' · '))}</p>`).join('')}</details>`:''}
    <div class="inline-actions">${button('agenda','Agenda','',view==='agenda'?'primary':'secondary')}${button('history','Histórico','',view==='history'?'primary':'secondary')}${button('refresh_status','Atualizar estados')}${isApp?button('app_results','Resultados da campanha'):''}</div>
    ${view==='agenda'? `<div class="central-publication-head"><h3>Publicações</h3><div class="central-publication-tools">${editable&&!getLocal(pointer())?button('add','+ Adicionar publicação','','primary'):''}<details class="central-filter-menu"><summary class="secondary central-icon" aria-label="Filtrar por data" title="Filtrar por data">${icon('filter')}${dateFilter?'<span class="central-filter-dot" aria-hidden="true"></span>':''}</summary><div class="central-action-popover"><label>A partir de<input type="date" data-central-date value="${escape(dateFilter)}"></label>${button('clear_date','Limpar filtro')}</div></details></div></div><h3>Rascunhos sem data</h3>${cards(undated)||'<p class="sub">Sem rascunhos sem data.</p>'}${editable&&localRows.some(r=>!all.some(p=>p.id===r.id))?'<h3>Rascunhos neste dispositivo</h3>'+localDraftCards(localRows.filter(r=>!all.some(p=>p.id===r.id))):''}
     ${datedDrafts.length?'<h3>Rascunhos com data</h3>'+cards(datedDrafts):''}
     <h3>Publicações e resultados</h3><div data-central-date-list>${cards(dated)+(!isApp?seriesCards():'')||'<p>Sem publicações com data.</p>'}</div>
     ${isApp&&appSeries.length?`<h3>Séries de rascunhos App</h3>${appSeries.map(item=>`<article class="monitor-block"><strong>${escape(items.find(pub=>pub.id===item.publication_id)?.title||'Publicação de origem')}</strong><p class="sub">${escape(item.dates.map(local).join(' · '))}</p><p class="sub">${item.state==='cancelled'?'Cancelada':item.state==='replaced'?'Substituída':'Confira o estado de cada ocorrência na agenda acima.'}</p>${editable&&item.state==='drafts'?'<div class="inline-actions">'+button('app_repeat_edit','Editar próximas datas',item.id)+button('app_repeat_cancel','Cancelar próximas ocorrências',item.id)+'</div>':''}</article>`).join('')}`:''}
      ${weekly.some(item=>isApp||!item.occurrences?.length)?`<h3>Repetições programadas</h3>${weekly.filter(item=>isApp||!item.occurrences?.length).map(item=>`<article class="monitor-block">
      <strong>${escape(items.find(pub=>pub.id===item.publication_id)?.title||'Publicação')}</strong>
      <p class="sub">${({scheduled:'Agendada',paused:'Pausada',cancelled:'Cancelada'})[item.state]} · ${escape(item.dates.map(local).join(' · '))}</p>
      <div class="inline-actions">${editable&&item.state!=='cancelled'?(!paused?button('weekly_edit','Editar datas',item.id):'')+
       (item.state==='scheduled'?button('weekly_pause','Pausar',item.id):'')+button('weekly_cancel','Cancelar repetição',item.id):''}</div></article>`).join('')}`:''}
     ${editable?`<div class="inline-actions">
      ${!paused&&datedDrafts.some(pub=>isApp||!pub.private_format)?(batchReady&&batchSelectionReady?button('schedule_selection','Revisar publicações selecionadas'):'')+button('schedule_selected','Revisar e agendar selecionadas'):''}</div>`:''}`:
     ` ${cards(ordered)+(!isApp?seriesCards():'')||'<p>Sem publicações registradas.</p>'}<h3>Eventos da campanha</h3><ul>${detail.events.map(event=>`<li>${date(event.recorded_at)} · ${({created:'Campanha criada',save:'Versão salva',duplicate:'Duplicada',schedule:'Agendada',publish:'Publicação solicitada',cancel:'Cancelamento solicitado',edit_scheduled:'Agendamento suspenso para edição',archived:'Arquivada',renamed:'Campanha renomeada'})[event.event]||escape(event.event)}${event.revision?' · versão '+escape(event.revision):''}</li>`).join('')}</ul>`}`);
   if(view==='agenda')root.querySelectorAll('[data-central-date-list] > article').forEach(node=>{node.hidden=Boolean(dateFilter&&node.dataset.day<dateFilter);});
   scheduleStatusPoll();
  }
  async function load(id){
   ++loadEpoch;current=id;if(dateCampaign!==id){dateFilter='';dateCampaign=id;}
   const result=await rpc('get');
   const series=!isApp&&typeof cloud.campaignWeekly==='function'?await weeklyRpc('list').catch(()=>[]):[];
   const repeatReady=isApp&&(await rpc('repeat_capabilities').catch(()=>null))?.enabled===true;
   const scheduleEditReady=isApp&&(await rpc('schedule_edit_capabilities').catch(()=>null))?.enabled===true;
   const repeats=repeatReady?await rpc('repeat_list').catch(()=>[]):[];
   const review=!isApp?await rpc('review_capabilities').catch(()=>null):null;
   if(active()&&current===id)reviewReady=review?.enabled===true&&review.other_admins===true;
   if(active()&&current===id){appRepeatReady=repeatReady;appScheduleEditReady=scheduleEditReady;appSeries=Array.isArray(repeats)?repeats:[];}
   if(active()&&current===id){detail=result;weekly=series;await reconcileLocalDrafts();if(active()&&current===id)details();}
  }
  async function editor(id,trigger,options={}){
   const campaignId=current;
   const remote=options.new?null:await rpc('load',{publication_id:id});
   if(!active()||current!==campaignId)return;
   if(options.new)setLocal(pointer(),id);
   window.NeoCampaignEditor.open({cloud,channel,remote,trigger,fresh:options.fresh,readOnly:options.readOnly,
    publication:{campaignId,id,title:detail.title,paused:Boolean(detail.paused_at),destination:options.new||!remote?detail.default_destination:null,replaceBatch:options.replaceBatch||(!isApp&&remote?.productRemote&&!options.readOnly&&canEditScheduled(detail.publications.find(p=>p.id===id))?detail.publications.find(p=>p.id===id).batches[0].id:null)},onConnect,onClosed:()=>{if(active()&&current===campaignId)details();},onSaved:()=>{
     if(getLocal(pointer())===id)removeLocal(pointer());
     if(active()&&current===campaignId)void load(campaignId).catch(()=>show('Atualize para conferir a publicação salva.'));
    }});
  }
  function weeklyForm(pub,existing){
   const rule=existing?.rule||{};
   const today=saoPauloDay(new Date());
   const start=(isApp&&rule.start&&rule.start<today?today:rule.start)||(pub.planned_local?.slice(0,10)>today?pub.planned_local.slice(0,10):today);
   const defaultDay=new Date(start+'T12:00:00Z').getUTCDay();
   const legacyWeekly=Boolean(existing&&rule.frequency!=='daily'&&rule.times?.length>1);
   redraw(`${button('open','‹ Agenda',current)}<h2>${isApp?'Preparar repetição App':'Programar repetição'}</h2><p>${escape(pub.title)}</p>
    <form data-central-form="weekly" data-id="${escape(pub.id)}" data-request="${crypto.randomUUID()}" data-replace="${escape(existing?.id)}" data-legacy-weekly="${legacyWeekly}" class="campaign-central-form">
    <label>Frequência<select name="frequency"><option value="weekly">Semanal</option><option value="daily" ${rule.frequency==='daily'?'selected':''}>Diária</option></select></label>
    <fieldset><legend>Dias da semana (repetição semanal)</legend><div class="inline-actions">${weekdays.map((day,i)=>`<label class="check"><input type="checkbox" name="days" value="${i}" ${(rule.days||[defaultDay]).includes(i)?'checked':''}> ${day}</label>`).join('')}</div></fieldset>
    <fieldset class="central-time-picker"><legend>Horários em São Paulo</legend><div data-central-times>${(rule.times?.length?rule.times:[rule.time||pub.planned_local?.slice(11,16)||'09:00']).map(time=>`<div class="central-time-chip"><input type="time" name="time" value="${escape(time)}" required aria-label="Horário"><button type="button" class="text-btn" data-remove-time aria-label="Remover horário">×</button></div>`).join('')}</div><button type="button" class="secondary" data-add-time>+ Horário</button><p class="sub">Na frequência diária, adicione até 8 horários. Na semanal, escolha um horário para os dias selecionados.${legacyWeekly?' Os horários de uma regra antiga foram preservados.':''}</p></fieldset>
    <fieldset data-weekday-custom><legend>Horário por dia da semana</legend><label class="check"><input type="checkbox" name="custom_times" ${rule.day_times?'checked':''}> Personalizar horário de cada dia selecionado</label><div data-weekday-times>${weekdays.map((day,i)=>`<label class="central-weekday-time" data-weekday="${i}">${day}<input type="time" name="weekday_${i}" value="${escape(rule.day_times?.[i]||rule.times?.[0]||rule.time||pub.planned_local?.slice(11,16)||'09:00')}" aria-label="Horário de ${day}" required></label>`).join('')}</div></fieldset>
    <label>Início<input type="date" name="start" value="${escape(start)}" required></label>
    <label>Término (opcional)<input type="date" name="end" value="${escape(isApp&&rule.end&&rule.end<start?'':rule.end)}"></label>
    <label>Número máximo de ocorrências<input type="number" name="count" min="1" max="24" value="${rule.count||4}" required></label>
    <p class="sub">Até 24 ocorrências nos próximos 89 dias. ${isApp?'As datas geram rascunhos para revisão e agendamento.':'As publicações em andamento mantêm o histórico.'}</p>
    <button type="submit" class="primary">Conferir próximas datas</button></form>`);
   syncTimeControls(root.querySelector('[data-central-form="weekly"]'));
  }
  function duplicateForm(pub){
   redraw(`${button('open','‹ Agenda',current)}<h2>Duplicar publicação</h2><p>${escape(pub.title)}</p>
    <form data-central-form="duplicate" data-id="${escape(pub.id)}" class="campaign-central-form">
    <div data-central-dates><label>Data e horário em São Paulo (opcionais)<input type="datetime-local" name="date" data-request="${crypto.randomUUID()}"></label></div>
    ${button('add_date','+ Outro dia')}<p class="sub">Cada data gera uma publicação em rascunho. Nenhum envio é agendado.</p>
    <button class="primary" type="submit">Criar rascunhos nas datas acima</button></form>`);
  }
  async function previewBatch(action,id){
   const campaignId=current;
   const scope={schedule_one:'publication',schedule_campaign:'campaign',schedule_selection:'campaign',schedule_global:'global'}[action];
   const campaignIds=scope==='global'?[...selectedCampaigns]:[campaignId];
   if(!campaignIds.length){show('Selecione ao menos uma campanha.');return;}
   const publicationIds=action==='schedule_selection'
    ?[...root.querySelectorAll('[name=selected-publication]:checked')].map(item=>item.value):null;
   if(publicationIds&&!publicationIds.length){show('Selecione uma ou mais publicações.');return;}
   const nativePreview=await rpc('schedule_batch_preview',{channel,scope,campaign_ids:campaignIds,
    ...(scope==='publication'?{publication_id:id}:{}),
    ...(publicationIds?{publication_ids:publicationIds}:{})});
   if(active()&&current===campaignId&&nativePreview?.state==='limit_exceeded'&&Number.isInteger(nativePreview.limit)){
    show('O plano excede o limite de '+nativePreview.limit+' publicações. Divida a seleção e confirme cada lote separadamente.');
    return;
   }
   if(!active()||current!==campaignId)return;
   const preview=nativePreview?.id?{...nativePreview,proposal_id:nativePreview.id,
    state:nativePreview.state??'pending',items:nativePreview.items??nativePreview.publications}:nativePreview;
   if(preview?.state!=='pending'||!preview.proposal_id||!Array.isArray(preview.items)||!preview.items.length||
      preview.items.some(item=>!item?.publication_id||typeof item.local_time!=='string'||
       !Array.isArray(item.destination_labels)||!item.destination_labels.length)||
      new Set(preview.items.map(item=>item.publication_id)).size!==preview.items.length){
    show('Nenhuma publicação elegível para agendar.');return;
   }
   const expectedIds=publicationIds||(scope==='publication'?[id]:null);
   if(expectedIds&&(expectedIds.length!==preview.items.length||
      !preview.items.every(item=>expectedIds.includes(item.publication_id)))){
    show('O servidor não confirmou a seleção completa. Atualize a agenda e revise novamente.');
    return;
   }
   const reviewed=await cloud.campaignOperationBrowser('review',preview.proposal_id,channel);
   if(!active()||current!==campaignId)return;
   const reviewItems=reviewed?.items??
    (reviewed?.publications?.every(item=>Array.isArray(item?.destination_labels))?reviewed.publications:null);
   const reviewFields=item=>[item.publication_id,item.revision??null,item.local_time,item.destination_labels,item.audience_labels??null];
   const sameReview=Array.isArray(reviewItems)&&reviewItems.length===preview.items.length&&
    preview.items.every((item,index)=>reviewItems[index]&&
      JSON.stringify(reviewFields(item))===JSON.stringify(reviewFields(reviewItems[index])));
   if((reviewed?.id??reviewed?.proposal_id)!==preview.proposal_id||
      (reviewItems&&!sameReview)||(publicationIds&&!sameReview)){
    show('Não foi possível revisar a proposta.');return;
   }
   batchProposal={...preview,checkStatusFirst:false};
   stopStatusPoll();screen='batch_review';
   redraw(`<h2>Revisar agendamento</h2><p>Horários de São Paulo</p><ul>${preview.items.map(item=>
    '<li><strong>'+escape(item.campaign_title)+' · '+escape(item.publication_title)+'</strong><br>'+
    escape(local(item.local_time))+' · '+escape((item.destination_labels||[]).join(', '))+
    (Array.isArray(item.audience_labels)&&item.audience_labels.length?' · Público: '+escape(item.audience_labels.join(', ')):'')+'</li>').join('')}</ul>
    ${button('batch_return','Voltar')}${button('batch_confirm','Confirmar com autenticador','','primary')}${button('batch_status','Consultar recibos')}`);
  }
  async function reviewBatch(action){
   if(action==='batch_return'){
    batchProposal=null;
    if(current)await load(current);else await refresh();
    return;
   }
   const proposal=batchProposal;
   const same=()=>active()&&screen==='batch_review'&&batchProposal===proposal;
   if(!proposal||!same())return;
   if(action==='batch_confirm'&&proposal.checkStatusFirst){
    show('Consulte os recibos antes de tentar confirmar novamente.');
    return;
   }
   let result;
   try{
    result=action==='batch_status'?await cloud.campaignOperationBrowser('status',proposal.proposal_id,channel):
     await cloud.confirmCampaignOperation(proposal.proposal_id,channel,same);
   }catch{
    if(action==='batch_confirm')proposal.checkStatusFirst=true;
    if(same())show('Confirmação indisponível. Consulte os recibos da mesma proposta antes de tentar novamente.');
    return;
   }
   if(!same()||!result)return;
   if(action==='batch_status'&&result.state==='pending'&&
      (result.proposal_id??result.id)===proposal.proposal_id){
    proposal.checkStatusFirst=false;
    show('Agendamento pendente. Confira a prévia antes de confirmar.');
    return;
   }
   if(action==='batch_confirm')proposal.checkStatusFirst=true;
   const registered=result.state==='registered';
   const receipts=registered
    ?(Array.isArray(result.publications)?result.publications:result.publication_id?[result]:[])
      .map(item=>({publication_id:item.publication_id,receipt_id:item.batch_id}))
    :result.receipts;
   const expected=new Set(proposal.items.map(item=>item.publication_id));
   const resultId=result.proposal_id??result.id;
   if((resultId!==proposal.proposal_id&&!(registered&&resultId==null&&result.action===proposal.action&&
       ((result.campaign_id===proposal.campaign_id&&proposal.campaign_id)||
        (proposal.action==='app_schedule'&&expected.size===1&&expected.has(result.publication_id)))))||
      (registered?result.action!==proposal.action:result.state!=='scheduled')||!Array.isArray(receipts)||
      receipts.length!==expected.size||!receipts.every(item=>item.receipt_id&&expected.delete(item.publication_id))){
    show('O servidor ainda não confirmou todos os agendamentos. Consulte os recibos desta proposta.');return;
   }
   redraw('<h2>Agendamentos registrados</h2><ul>'+receipts.map(item=>'<li>'+escape(
    proposal.items.find(row=>row.publication_id===item.publication_id).publication_title)+
    ' · Recibo '+escape(item.receipt_id)+'</li>').join('')+'</ul>'+button('batch_return','Voltar'));
  }
  async function scheduleSelected(){
   if(detail?.paused_at){show('Reative a campanha antes de agendar.');return;}
   const selected=[...root.querySelectorAll('[name=selected-publication]:checked')].map(element=>detail.publications.find(pub=>pub.id===element.value));
   if(!selected.length){show('Selecione uma ou mais publicações.');return;}
   if(!isApp&&selected.some(pub=>pub?.private_format)){show('Confirme cada galeria individualmente no editor.');return;}
   if(isApp){
    const hydrated=await Promise.all(selected.map(async pub=>({pub,revision:await rpc('load',{publication_id:pub.id})})));
    if(!active()||hydrated.some(({pub,revision})=>!revision||revision.revision!==pub.revision)){show('Uma publicação mudou. Atualize a agenda.');return;}
    const official=testEnvironment?null:await cloud.campaignDispatch('diagnostics',{});
    if(!testEnvironment&&!official?.app_enabled){show('Agendamento App indisponível. Confira as autorizações.');return;}
    if(testEnvironment){
     await Promise.all(hydrated.map(async row=>{const a=row.revision.draft.app_settings;row.diag=await cloud.campaignTest('diagnostics',a?.audience==='users'?{users:a.targets}:{});}));
     if(!active()||hydrated.some(({diag,revision})=>!diag.enabled||!diag.audience_key||diag.destinations<1||diag.destinations>30||revision.draft.app_settings?.audience==='users'&&diag.destinations!==revision.draft.app_settings.targets.length)){show('Confira as contas autorizadas de Teste em cada publicação.');return;}
    }
    const audience=({revision,diag})=>{const a=revision.draft.app_settings;if(diag)return diag.destinations+' conta(s) autorizada(s) de Teste';return a?(a.audience==='all'?'Todos':a.audience==='users'?a.targets.length+' usuário(s)':a.targets.join(', '))+' · '+(a.popup_enabled?'Pop-up':'Sem pop-up')+(a.push_requested?' · Push':''):revision.draft.audience||'Todos';};
    if(!confirm('Confirmar agendamento para os públicos abaixo?\n\n'+hydrated.map(row=>row.pub.title+' · '+local(row.pub.planned_local)+' · '+audience(row)).join('\n')))return;
    const outcomes=[];
    for(const {pub,revision:v,diag} of hydrated){if(!active())return;try{const key='neo-campaign-app-intent:'+account+':'+pub.id+':'+pub.revision+':'+pub.planned_local;const request=getLocal(key)||crypto.randomUUID();setLocal(key,request);await rpc('schedule',{publication_id:pub.id,revision:v.revision,local_time:pub.planned_local,request_id:request,confirmed:true,...(testEnvironment?{destination_count:diag.destinations,audience_key:diag.audience_key}:{})});outcomes.push(pub.title+': agendada');}catch{outcomes.push(pub.title+': não confirmada');}}
    await load(current);show(outcomes.join(' · '));return;
   }
   const diagnostics=await cloud.campaignRich('diagnostics',{});
   if(!diagnostics.ready){show('Agendamento indisponível. Confirme o Connect de Produção e os grupos sincronizados.');return;}
   const hydrated=await Promise.all(selected.map(async pub=>({pub,revision:await rpc('load',{publication_id:pub.id})})));
   const groups=await cloud.campaignWhatsAppSync?.('catalog')||[];
   const authorized=Array.isArray(diagnostics.destinations)?diagnostics.destinations:[];
   const destinations=Array.isArray(groups)?groups.filter(group=>authorized.includes(group.id)):[];
   if(!active())return;
   if(!confirm(`Agendar em ${detail.title}? Os destinatários são os grupos selecionados em cada publicação (até ${Math.min(30,destinations.length)} autorizados nesta conexão).\n\n`+
    selected.map(pub=>`${pub.title} · ${local(pub.planned_local)} (São Paulo) · ${pub.kinds?.length||0} mensagem(ns)`).join('\n')))return;
   const outcomes=[];
   for(const {pub,revision} of hydrated){
    if(!active())return;
    try{
     if(!revision||revision.revision!==pub.revision||!Array.isArray(revision.draft.groups)||
        revision.draft.groups.length<1||revision.draft.groups.length>30||
        new Set(revision.draft.groups).size!==revision.draft.groups.length||
        !revision.draft.groups.every(id=>authorized.includes(id)&&groups.some(g=>g.id===id&&g.state==='eligible')))throw Error('revision');
     const key='neo-campaign-central-intent:'+account+':'+pub.id+':'+pub.revision+':'+pub.planned_local;
     const request=getLocal(key)||crypto.randomUUID();setLocal(key,request);
     await rpc('schedule',{publication_id:pub.id,revision:pub.revision,request_id:request,local_time:pub.planned_local,confirmed:true});
     outcomes.push(pub.title+': agendada');
    }catch{outcomes.push(pub.title+': sem confirmação. Consulte a agenda antes de repetir.');}
   }
   await load(current);show(outcomes.join(' · '));
  }
  root.addEventListener('submit',async event=>{
   const form=event.target.closest('[data-central-form]');
   if(!form)return;
   event.preventDefault();
   if(busy||!active())return;
   const submit=form.querySelector('[type=submit]');
   busy=true;submit.disabled=true;
   try{
    if(form.dataset.centralForm==='create'){
     const fields=new FormData(form);
     const result=await rpc('create',{title:fields.get('title'),destination:fields.get('destination'),request_id:formKey});
     if(active()){view='agenda';await load(result.campaign_id);}
    }else if(form.dataset.centralForm==='weekly'){
     const fields=new FormData(form),source=await rpc('load',{publication_id:form.dataset.id});
     const rule={start:fields.get('start'),end:fields.get('end'),frequency:fields.get('frequency'),times:fields.getAll('time').map(time=>String(time).trim()),count:Number(fields.get('count')),
      days:fields.getAll('days').map(Number)};
     if(rule.frequency==='weekly'&&fields.has('custom_times')){
      rule.day_times=Object.fromEntries(rule.days.map(d=>[String(d),String(fields.get('weekday_'+d)||'')]));
      // Mantém a chave times exigida pelo contrato legado; horários individuais são validados separadamente.
      rule.times=[rule.day_times[rule.days[0]]||''];
     }
     const dates=weeklyDates(rule),groups=source?.draft?.groups||[];
     if(isApp){
      if(!appRepeatReady||!dates.length||!source||source.editor_id!==form.dataset.id){show('Confira a regra e salve a publicação antes de continuar.');return;}
      const replacing=Boolean(form.dataset.replace);
      if(!active()||!confirm((replacing?'Cancelar as ocorrências futuras da série anterior e criar ':'Criar ')+dates.length+' publicações App como rascunhos? O histórico iniciado é preservado. Nenhum novo envio será agendado até revisar e confirmar na agenda.\n\n'+dates.map(local).join('\n')))return;
      const result=await rpc(replacing?'repeat_replace':'repeat_drafts',{rule,dates,publication_id:form.dataset.id,source_revision:source.revision,request_id:form.dataset.request,confirmed:true,...(replacing?{series_id:form.dataset.replace}:{})});
      const created=replacing?result?.replacement:result;
      if(!Array.isArray(created?.occurrences)||created.occurrences.length!==dates.length)throw Error('repeat_not_confirmed');
      await load(current);show(replacing?'Série substituída. Confira os novos rascunhos na agenda.':'Série criada. Selecione os rascunhos na agenda para revisar e agendar.');return;
     }
     if(!dates.length||!groups.length){show('Confira datas e horários e selecione destinos na publicação.');return;}
     const catalog=await cloud.campaignWhatsAppSync('catalog');
     const names=groups.map(id=>catalog.find(group=>group.id===id)?.name||'Destino selecionado');
     if(!active()||!confirm('Agendar para '+names.join(', ')+'?\n\n'+dates.map(local).join('\n')+'\n\nHorário de São Paulo'))return;
     await weeklyRpc('schedule',{...rule,dates,publication_id:form.dataset.id,source_revision:source.revision,request_id:form.dataset.request,
      replace_id:form.dataset.replace||null,confirmed:true});
     await load(current);show('Repetição registrada com '+dates.length+' ocorrência(s).');
    }else if(form.dataset.centralForm==='rename'){
     await rpc('rename',{title:new FormData(form).get('title')});await load(current);
    }else{
     const dates=[...form.querySelectorAll('[name=date]')];
     const values=dates.map(input=>input.value);
     if(dates.length>1&&(values.some(value=>!value)||new Set(values).size!==values.length)){show('Informe horários distintos para todas as ocorrências.');return;}
     for(const input of dates){
      if(!active())return;
      await rpc('duplicate',{publication_id:form.dataset.id,request_id:input.dataset.request,planned_local:input.value});
     }
     await load(current);show('Rascunhos criados. Nenhuma publicação agendada.');
    }
   }catch{show('O servidor não confirmou a operação. Confira os dados e tente novamente.');}
   finally{busy=false;submit.disabled=false;}
  });
  root.addEventListener('click',event=>{
   const add=event.target.closest('[data-add-time]'),remove=event.target.closest('[data-remove-time]');
   if(!add&&!remove)return;
   const form=event.target.closest('[data-central-form="weekly"]'),list=form?.querySelector('[data-central-times]');
   if(!list)return;
   if(remove&&list.childElementCount>1)remove.closest('.central-time-chip').remove();
   if(add&&form.elements.frequency.value==='daily'&&list.childElementCount<8){
    list.insertAdjacentHTML('beforeend','<div class="central-time-chip"><input type="time" name="time" required aria-label="Horário"><button type="button" class="text-btn" data-remove-time aria-label="Remover horário">×</button></div>');
    const picker=list.lastElementChild.querySelector('input');picker.focus();try{picker.showPicker?.();}catch{}
   }
   syncTimeControls(form);
  });
  function syncTimeControls(form){
   const daily=form.elements.frequency.value==='daily',list=form.querySelector('[data-central-times]');
   form.querySelector('[data-add-time]').hidden=!daily;
   const multiple=daily||form.dataset.legacyWeekly==='true';
   for(const chip of [...list.children].slice(1)){chip.hidden=!multiple;chip.querySelector('input').disabled=!multiple;}
   for(const day of form.querySelectorAll('[name=days]'))day.disabled=daily;
   const custom=form.elements.custom_times;
   const personalized=!daily&&custom.checked;
   custom.disabled=daily;form.querySelector('[data-weekday-custom]').hidden=daily;
   for(const chip of list.children){if(personalized){chip.hidden=true;chip.querySelector('input').disabled=true;}else if(chip===list.firstElementChild){chip.hidden=false;chip.querySelector('input').disabled=false;}}
   for(const row of form.querySelectorAll('[data-weekday]')){const selected=personalized&&form.querySelector('[name=days][value="'+row.dataset.weekday+'"]').checked;row.hidden=!selected;row.querySelector('input').disabled=!selected;}
  }
  root.addEventListener('click',async event=>{
   const control=event.target.closest('[data-central]');
   if(!control||busy||!active())return;
   const id=control.dataset.id,action=control.dataset.central,pub=detail?.publications.find(row=>row.id===id);
   control.closest('details.central-action-menu')?.removeAttribute('open');
   busy=true;
   try{
    if(['schedule_one','schedule_campaign','schedule_global','schedule_selection'].includes(action)&&batchReady&&
       (action!=='schedule_selection'||batchSelectionReady)){await previewBatch(action,id);return;}
    if(['batch_return','batch_confirm','batch_status'].includes(action)){await reviewBatch(action);return;}
    if(action==='connect_ai_review'){
     const campaignId=current;
     await window.NeoCampaignEditor?.reviewConnectOperation(cloud,{channel,campaignId,campaignTitle:detail.title,
      publications:detail.publications,current:()=>active()&&current===campaignId&&control.isConnected,
      onSaved:()=>void refresh().catch(()=>show('Atualize a Central para consultar o resultado.'))},control);
     return;
    }
    if(action==='app_results_history'&&isApp&&reportQuery){
     const currentCampaign=current;
     const result=await cloud.campaignAppReport('results',{campaign_id:currentCampaign,publication_id:reportQuery.publicationId,history_user_id:id});
     if(active()&&current===currentCampaign&&control.isConnected)control.parentElement.querySelector('[data-app-history]').innerHTML=
      '<ul>'+result.timeline.map(item=>'<li>Exibição: '+escape(date(item.displayed_at))+(item.clicked_at?' · Clique: '+escape(date(item.clicked_at)):'')+'</li>').join('')+'</ul>';
     return;
    }
    if(action==='app_results'&&isApp){await appResults(id||null);return;}
    if(['app_results_previous','app_results_next'].includes(action)&&isApp&&reportQuery){
     await appResults(reportQuery.publicationId,Math.max(0,reportQuery.offset+(action==='app_results_next'?25:-25)),reportQuery.search,reportQuery.filter);return;
    }
    if(action==='toggle_enabled'){
     const structured=screen==='detail'?detail:rows.find(r=>r.campaign_id===id),old=legacyStates.get(id),legacyRow=!structured&&old?.can_toggle;
     const row=structured||(legacyRow?{legacy:true,status:old.status,campaign_id:id}:null);if(!row||row.archived_at||!row.legacy&&!Object.prototype.hasOwnProperty.call(row,'paused_at'))return;
     const expected=row.legacy?row.status==='active':!row.paused_at,enabled=!expected;if(String(expected)!==control.dataset.enabled){show('O estado mudou. Atualize a campanha.');return;}
     if(!confirm(enabled?'Reativar esta campanha? Publicações futuras voltam a ficar elegíveis; datas vencidas precisam ser revisadas. Nada já entregue será reenviado.':'Desativar esta campanha e interromper as publicações pendentes? Os conteúdos, datas e histórico serão preservados.'))return;
     await rpc(row.legacy?'legacy_set_enabled':'set_enabled',{campaign_id:id,expected_enabled:expected,enabled,confirmed:true});if(screen==='detail')await load(id);else await refresh();show(enabled?'Campanha reativada.':'Campanha pausada.');return;
    }
    if(action==='new')void creation();
    if(action==='notice_open'&&!isApp&&/^(app|wa):[a-f0-9-]{36}$/.test(id)){
     const [channel,campaignId]=id.split(':');onNoticeOpen?.(channel==='wa'?'whatsapp':'app',campaignId);return;
    }
    if(action==='notices'&&!isApp){await noticePanel();return;}
    if(action==='notice_read'&&!isApp){await rpc('admin_notice_read',{notice_id:id});await noticePanel();return;}
    if(action==='back')await refresh();
    if(action==='more')await refresh(true);
    if(action==='open'){view='agenda';await load(id);}
    if(action==='legacy')openLegacy(id,control);
    if(action==='delete_legacy'&&legacyStates.get(id)?.can_delete&&confirm(isApp?(legacyStates.get(id)?.linked_publication?'Excluir este registro e interromper a publicação App correspondente? A campanha principal e o histórico serão preservados.':'Excluir esta campanha App antiga e interromper futuras exibições? O histórico será preservado.'):'Excluir a campanha manual e cancelar os lembretes pendentes? O histórico será preservado.')){
     await rpc('delete_legacy',{campaign_id:id,confirmed:true});
     legacyStates.set(id,{deleted:true});
     await refresh();show('Registro excluído. Histórico preservado.');
    }
    if(action==='recover')recoverLegacy(control,async saved=>{
     if(!saved||!active())return;
     try{const adopted=await rpc('adopt',{campaign_id:saved.campaign_id});await load(adopted.campaign_id);}
     catch{show('O rascunho foi salvo. Consulte também as versões de revisão na aba Publicações.');}
    });
    if(action==='agenda'||action==='history'){view=action;await load(current);}
    if(action==='refresh_status')await refreshVisibleStatus(true);
    if(action==='copy_channel'){
     if(getLocal(pointer())){show('Salve ou descarte o rascunho local antes de copiar a campanha.');return;}
     const target=isApp?'WhatsApp':'App';
     if(!confirm('Copiar todas as publicações salvas para '+target+'? Os conteúdos e datas serão copiados como rascunhos, sem envio. Os destinos precisarão de revisão.'))return;
     const key='neo-campaign-cross:'+account+':'+current+':'+channel;
     const request=getLocal(key)||crypto.randomUUID();setLocal(key,request);
     const copied=await rpc('copy_channel',{channel,request_id:request,confirmed:true});
     if(!active())return;
     removeLocal(key);show('Campanha copiada para '+target+' como rascunho.');onCross?.(copied.channel,copied.campaign_id);return;
    }
    if(action==='add')await editor(crypto.randomUUID(),control,{new:true,fresh:true});
    if(action==='resume'&&localDrafts().some(row=>row.id===id)){
     const saved=detail.publications.find(pub=>pub.id===id);
     if(isApp&&appScheduleEditReady&&saved&&!detail.archived_at&&!detail.paused_at&&canEditScheduled(saved)){await editor(id,control,{replaceBatch:saved.batches[0].id});return;}
     if(!isApp&&saved?.private_format&&!detail.archived_at&&!detail.paused_at&&canEditScheduled(saved)){await editor(id,control,{replaceBatch:saved.batches[0].id});return;}
     if(saved&&(detail.archived_at||saved.deleted_at||saved.legacy_dispatch||saved.batches[0]&&(saved.batches[0].cancelled_at==null||saved.batches[0].states?.some(value=>value!=='cancelled')))){
      if(detail.archived_at||isApp||!canRepublish(saved)){show('A publicação está bloqueada. Suas alterações locais foram preservadas. Confira o histórico antes de recuperar.');return;}
      const item=localDrafts().find(row=>row.id===id)?.item;
      if(!item?.draft){show('Não foi possível recuperar as alterações locais.');return;}
      if(getLocal(pointer())&&getLocal(pointer())!==id){show('Salve o outro rascunho local antes de recuperar.');return;}
      const campaignId=current,oldKey='neo-campaign-editor:'+account+':'+channel+':'+campaignId+':'+id;
      const raw=getLocal(oldKey);
      const key='neo-campaign-recover:'+account+':'+channel+':'+campaignId+':'+id+':'+saved.revision;
      const request=getLocal(key)||crypto.randomUUID();
      if(!confirm('Recuperar as alterações em um novo rascunho? A publicação enviada será preservada. Nenhuma mensagem será enviada agora.'))return;
      setLocal(key,request);
      await rpc('duplicate',{publication_id:id,request_id:request,planned_local:''});
      if(!active()||current!==campaignId)return;
      await load(campaignId);
      if(!active()||current!==campaignId)return;
      const copy=detail.publications.find(p=>p.id===request);
      if(!copy||copy.deleted_at||copy.batches?.length)throw Error('recover_copy_unconfirmed');
      const base=await rpc('load',{publication_id:copy.id});
      if(!active()||current!==campaignId||!base?.draft||!base.editor_id)return;
      const newKey='neo-campaign-editor:'+account+':'+channel+':'+campaignId+':'+copy.id;
      if(getLocal(newKey)){await editor(copy.id,control);return;}
      const recovered={editorId:base.editor_id,revision:base.revision,remoteId:base.campaign_id,
       draft:{...item.draft,planned_local:''},savedDraft:JSON.stringify(base.draft),compose:item.compose||'',editing:item.editing||null,
       captionTarget:item.captionTarget||null,recoveryEditorId:item.recoveryEditorId||item.editorId};
      const data=JSON.stringify(recovered);
      localStorage.setItem(newKey,data);
      if(getLocal(newKey)!==data)throw Error('recover_not_saved');
      if(getLocal(oldKey)===raw){
       const alias='neo-campaign-editor:'+account+':'+channel+':'+item.editorId;
       if(getLocal(alias)===raw)removeLocal(alias);
       removeLocal(oldKey);
      }
      if(getLocal(pointer())===id)removeLocal(pointer());
      removeLocal(key);await editor(copy.id,control);return;
     }
     await editor(id,control,{new:!saved});
    }
    if(action==='discard'&&localDrafts().some(row=>row.id===id)&&confirm('Descartar somente o rascunho local desta publicação? A versão salva na Central será preservada.')){
     const key='neo-campaign-editor:'+account+':'+channel+':'+current+':'+id;
     try{const raw=getLocal(key),item=JSON.parse(raw);if(item?.editorId){const alias='neo-campaign-editor:'+account+':'+channel+':'+item.editorId;if(getLocal(alias)===raw)removeLocal(alias);}}catch{}
     removeLocal(key);if(getLocal(pointer())===id)removeLocal(pointer());details();
    }
    if(action==='clear_date'){dateFilter='';details();}
    if(action==='delete_publication'&&pub&&!pub.deleted_at&&confirm('Excluir esta publicação e cancelar as pendências que ainda não começaram? O histórico será preservado.')){
     await rpc('delete_publication',{publication_id:pub.id,confirmed:true});
     await load(current);
    }
    if(action==='edit_scheduled'&&pub&&isApp){
     if(!appScheduleEditReady||detail.archived_at||detail.paused_at||!canEditScheduled(pub)){show('Este agendamento não pode mais ser alterado. Atualize a agenda.');return;}
     await editor(id,control,{replaceBatch:pub.batches[0].id});return;
    }
    if(action==='edit_scheduled'&&pub&&!isApp){
     if(detail.archived_at||!canEditScheduled(pub)){show('O envio já iniciou ou o estado mudou. Atualize e confira o histórico.');return;}
     if(pub.private_format){await editor(id,control,{replaceBatch:pub.batches[0].id});return;}
     if(!confirm('Suspender somente este agendamento para editar a mesma publicação? O horário anterior será mantido no rascunho. Depois de salvar, confirme o novo agendamento. Nenhum envio será realizado agora.'))return;
     await rpc('edit_scheduled',{publication_id:pub.id,batch_id:pub.batches[0].id,revision:pub.revision,confirmed:true});
     await load(current);if(!active())return;
     const edited=detail.publications.find(p=>p.id===id);
     if(!edited?.edit_pending){show('Não foi possível confirmar a suspensão do agendamento.');return;}
     await editor(id,control);return;
    }
    if(action==='edit'&&pub)await editor(id,control,{readOnly:Boolean(detail.archived_at||pub.deleted_at||pub.legacy_dispatch||pub.batches[0]&&
     (pub.batches[0].cancelled_at==null||pub.batches[0].states?.some(value=>value!=='cancelled')))});
    if(action==='republish_edit'&&pub&&!isApp){
     if(detail.archived_at||!canRepublish(pub)){show('Confira o estado do envio anterior antes de republicar.');return;}
     if(getLocal(pointer())){show('Salve ou descarte o outro rascunho local antes de republicar.');return;}
     const campaignId=current;
     const key='neo-campaign-republish:'+account+':'+channel+':'+campaignId+':'+id+':'+pub.revision;
     const request=getLocal(key)||crypto.randomUUID();
     if(!confirm('Criar uma nova versão editável com o mesmo conteúdo e anexos? O envio anterior será preservado. Nenhuma mensagem será enviada agora.'))return;
     setLocal(key,request);
     await rpc('duplicate',{publication_id:id,request_id:request,planned_local:''});
     if(!active()||current!==campaignId)return;
     await load(campaignId);
     if(!active()||current!==campaignId)return;
     const copy=detail.publications.find(p=>p.id===request);
     if(!copy||copy.deleted_at||copy.batches?.length)throw Error('republish_copy_unconfirmed');
     await editor(copy.id,control,{fresh:true});
     if(active()&&current===campaignId)removeLocal(key);
     return;
    }
    if(action==='duplicate_form'&&pub)duplicateForm(pub);
    if(action==='request_review'&&pub&&!isApp&&reviewReady){
     if(detail?.paused_at){show('Reative a campanha antes de solicitar aprovação.');return;}
     const source=await rpc('load',{publication_id:pub.id});
     if(!active()||!source||source.revision!==pub.revision)return;
     if(!source.draft.blocks?.length||source.draft.blocks.some(b=>!['text','link'].includes(b.type))){show('Nesta versão, a aprovação compartilhada aceita apenas texto e links.');return;}
     if(!confirm('Solicitar aprovação de outro administrador? O envio ficará bloqueado até a aprovação e continuará usando a conexão e os grupos autorizados pelo responsável original. '+(pub.planned_local?'Data: '+local(pub.planned_local):'Após a aprovação, quando o Connect estiver disponível.')))return;
     const key='neo-wa-review:'+account+':'+pub.id+':'+pub.revision+':'+(pub.planned_local||'now');
     const request=getLocal(key)||crypto.randomUUID();setLocal(key,request);
     const result=await rpc(pub.planned_local?'review_schedule':'review_publish',{publication_id:pub.id,revision:pub.revision,request_id:request,confirmed:true,local_time:pub.planned_local||null});
     if(!result?.batch_id)throw Error('review_not_confirmed');removeLocal(key);
     await load(current);show('Publicação na fila de revisão. Aguarde a aprovação independente.');return;
    }
    if(action==='weekly_form'&&pub){if(!isApp&&detail?.paused_at){show('Reative a campanha antes de programar repetições.');return;}weeklyForm(pub);}
    if(action==='app_repeat_edit'&&isApp){
     const item=appSeries.find(row=>row.id===id&&row.state==='drafts'),source=detail.publications.find(row=>row.id===item?.publication_id&&!row.deleted_at);
     if(item&&source)weeklyForm(source,item);else show('A publicação original não está disponível para edição.');
    }
    if(action==='app_repeat_cancel'&&isApp&&appSeries.some(row=>row.id===id&&row.state==='drafts')&&confirm('Cancelar todas as ocorrências futuras desta série? As que já começaram e seu histórico serão preservados.')){
     const result=await rpc('repeat_cancel',{series_id:id,confirmed:true});
     await load(current);show('Série cancelada: '+Number(result.closed||0)+' ocorrência(s) encerrada(s), '+Number(result.retained||0)+' preservada(s).');
    }
    if(action==='weekly_edit'){
     if(detail?.paused_at){show('Reative a campanha antes de alterar agendamentos.');return;}
     const item=weekly.find(row=>row.id===id),source=detail.publications.find(row=>row.id===item?.publication_id);
     if(item&&source)weeklyForm(source,item);
    }
    if(['weekly_pause','weekly_cancel'].includes(action)&&confirm('Cancelar os envios pendentes desta repetição?')){
     await weeklyRpc(action==='weekly_pause'?'pause':'cancel',{request_id:id,confirmed:true});await load(current);
    }

    if(action==='add_date'){
     const fields=root.querySelector('[data-central-dates]');
     if(fields.childElementCount<20)fields.insertAdjacentHTML('beforeend',`<label>Data e horário em São Paulo<input type="datetime-local" name="date" data-request="${crypto.randomUUID()}" required></label>`);
    }
    if(action==='rename')redraw(`${button('open','‹ Agenda',current)}<h2>Renomear campanha</h2>
     <form data-central-form="rename" class="campaign-central-form"><label>Nome da campanha<input name="title" required maxlength="120" value="${escape(detail.title)}"></label>
     <button class="primary" type="submit">Salvar nome</button></form>`);
    if(action==='delete'&&confirm('Excluir esta campanha e cancelar os envios futuros? O histórico será preservado.')){await rpc('delete',{confirmed:true});await refresh();}
    if(action==='archive'&&confirm('Arquivar esta campanha e manter seu histórico?')){await rpc('archive');await load(current);}
    if(action==='cancel'&&pub?.batches?.[0]){
     const campaignId=current,batch=pub.batches[0];
     if(!confirm('Cancelar as pendências de “'+pub.title+'” ('+date(batch.due_at||batch.starts_at)+
       ')? Os registros e entregas anteriores serão preservados.'))return;
     const latest=await rpc('get');
     if(!active()||current!==campaignId)return;
     const live=latest?.publications?.find(row=>row.id===id);
     if(!live||live.deleted_at||live.revision!==pub.revision||live.batches?.[0]?.id!==batch.id){
      show('A publicação ou o agendamento mudou. Atualize a agenda e revise o cancelamento.');
      return;
     }
     try{
      await rpc(!isApp&&live.private_format?'product_cancel':'cancel',{
       publication_id:id,batch_id:batch.id,...(!isApp&&live.private_format?{confirmed:true}:{})});
     }catch{
      if(active()&&current===campaignId){
       control.disabled=true;
       show('O resultado do cancelamento é incerto. Atualize a agenda e confira o lote antes de repetir.');
      }
      return;
     }
     if(active()&&current===campaignId)await load(campaignId);
    }
    if(action==='retry_group'&&pub&&!isApp){
     if(detail?.paused_at||detail?.archived_at||pub.deleted_at){show('Reative a campanha antes de revisar um reenvio.');return;}
     const campaignId=current,batch=pub.batches?.find(b=>b.id===control.dataset.batch),dest=control.dataset.destination;
     const group=batch?.group_results?.find(g=>g.destination===dest);
     if(!group||batch.retry_of||batch.cancelled_at){show('Atualize o histórico deste grupo.');return;}
     const args={campaign_id:campaignId,publication_id:pub.id,batch_id:batch.id,destination:dest};
     const preview=await rpc('retry_preview',args);
     if(!active()||current!==campaignId)return;
     const prompt=retryConfirmation(preview,group.name||'grupo selecionado');
     if(!prompt){show(({retry_already_attempted:'Este grupo já possui uma tentativa de reenvio.',campaign_paused_or_cancelled:'Campanha pausada ou lote cancelado.',no_proven_unsent_failure:'Não há falha comprovadamente anterior à transmissão.',ambiguous_or_incomplete_group:'Há mensagens com estado incerto. O reenvio foi bloqueado.',media_or_limit_invalid:'Confira os arquivos e limites antes de reenviar.',gallery_approval_changed:'Os dados da galeria mudaram. Revise uma nova publicação.'})[preview?.reason]||'Este grupo ainda não está apto para reenvio seguro.');return;}
     if(!confirm(prompt)||!active()||current!==campaignId)return;
     const result=await rpc('retry_commit',{...args,request_id:crypto.randomUUID(),fingerprint:preview.fingerprint,confirmed:true});
     if(!result?.batch_id){show('O reenvio não foi registrado. Atualize o histórico.');return;}
     await load(campaignId);show(result.reused?'Tentativa já registrada; nenhum reenvio duplicado.':'Reenvio registrado para este grupo. Confira o resultado no histórico.');return;
    }
    if(action==='schedule_selected')await scheduleSelected();
    if(action==='attempts'&&pub&&isApp){
     const batches=testEnvironment?await cloud.campaignTest('status',{editor_id:pub.editor_id}):await cloud.campaignDispatch('app_status',{editor_id:pub.editor_id});
     if(active()&&control.parentElement.isConnected)control.parentElement.innerHTML=batches.map(b=>'<p class="sub">'+date(b.starts_at)+' · '+(b.cancelled_at?'Cancelada':(testEnvironment?(b.recipients||[]).filter(r=>r.status==='displayed').length+' exibição(ões) confirmada(s)':escape(b.status||'Registrada')))+'</p>').join('')||'<p>Sem histórico de publicação.</p>';
    }
    if(action==='attempts'&&pub&&!isApp){
     const latest=await rpc('get');
     const updated=latest?.publications?.find(p=>p.id===id)||pub;
     const detailed=batchHistory(updated.batches,updated,!latest?.paused_at&&!latest?.archived_at&&!updated.deleted_at);
     const legacy=pub.legacy_dispatch?await cloud.campaignDispatch('status',{editor_id:pub.editor_id}):[];
     const holder=control.parentElement;
     const legacyText=legacy.map((row,index)=>'<p class="sub">Registro legado '+(index+1)+' · '+escape(labels[row.dispatch_state]||row.dispatch_state)+' · '+escape(date(row.scheduled_at))+'</p>').join('');
     if(active()&&holder.isConnected)holder.innerHTML=(detailed+legacyText)||'<p>Sem tentativas de despacho.</p>';
    }
   }catch(error){if(action==='toggle_enabled'){const m=String(error?.message||'');show(m.includes('campaign_pause_overdue')?'Há publicações com horário vencido. Cancele ou reprograme as pendências antes de reativar.':m.includes('campaign_pause_in_progress')||m.includes('campaign_pause_busy')?'Existe envio em andamento ou estado ainda não resolvido. Confira o histórico e tente novamente.':m.includes('campaign_pause_changed')?'O estado mudou. Atualize a campanha.':'Não foi possível alterar o estado da campanha. Nenhum estado foi alterado na tela.');return;}show(action==='copy_channel'?'Não foi possível copiar integralmente. Confira se todos os anexos originais estão disponíveis e as publicações salvas. Nenhuma cópia parcial é mantida.':'Não foi possível concluir. Confira a autorização, o estado da publicação e a conexão do NeoPep Connect.');}
   finally{busy=false;}
  });
  root.addEventListener('change',event=>{
   if(event.target.matches('[name=batch-campaign]')){
    const {checked,value}=event.target;
    if(checked)selectedCampaigns.add(value);else selectedCampaigns.delete(value);
    const count=root.querySelector('[data-central-selected-count]');
    if(count)count.textContent=selectedCampaigns.size+' selecionada(s)';
   }
   if(event.target.matches('[name=frequency],[name=days],[name=custom_times]')&&event.target.closest('[data-central-form="weekly"]'))syncTimeControls(event.target.form);
   if(event.target.matches('[data-central-filter]')){filter=event.target.value;list();}
   if(event.target.matches('[data-central-search]')){search=event.target.value.trim().toLocaleLowerCase('pt-BR');list();root.querySelector('[data-central-search]').focus();}
   if(event.target.matches('[data-central-date]')){dateFilter=event.target.value;details();}
  });
  return {async notices(){try{await noticePanel();}catch{show('Avisos indisponíveis.');}},async open(id){view='agenda';try{await load(id);}catch{screen='failed';redraw('<p>Não foi possível abrir a campanha copiada. Atualize a central.</p>');}},async reload(){try{await refresh();}catch{screen='failed';show('Central indisponível. Atualize o painel.');}},async load(){if(!screen){screen='loading';redraw('<p>Consultando campanhas…</p>');try{await refresh();}catch{screen='failed';show('Central indisponível. Atualize o painel para tentar novamente.');}}},syncLegacy(){if(screen==='list'&&!busy){list();void refreshLegacy().then(()=>{if(screen==='list'&&!busy)list();});}}};
 }
 window.NeoCampaignCentral={mount};
})();
