const node=(tag,text)=>{const element=document.createElement(tag);if(text)element.textContent=text;return element;};
const label=(text,input)=>{const field=node('label',text);field.append(input);return field;};
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// The native SQL contract accepts UTC with whole seconds, never fractional seconds.
export function autonomousUtc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('invalid_local_time');
 const date=new Date(value+'-03:00');
 if(!Number.isFinite(date.getTime())||new Date(date.getTime()-3*3600000).toISOString().slice(0,16)!==value)throw Error('invalid_local_time');
 return date.toISOString().replace('.000Z','Z');
}
// Presets use whole local minutes in Brasília, with no future-start rounding or hidden extra time.
export function autonomousPeriodPreset(hours,now=Date.now()){
 if(![24,72,168].includes(hours)||!Number.isFinite(now))throw Error('invalid_period_preset');
 const start=Math.floor(now/60000)*60000;
 const local=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
 return {from:local(start),until:local(start+hours*3600000)};
}
export const autonomousOccurrencePresets=Object.freeze([1,10,30,60]);
// Opt-in is supplied only by the coordinated, verified server contract.
export function buildAutonomousTerms({channel,campaigns,targets,from,until,max,futureCampaigns=false,allowFutureCampaigns=false,indefinite=false,allowIndefinite=false,renewable=false,allowRenewable=false,replacesGrantId=null,allowReplacement=false,scheduledEdit=false,allowScheduledEdit=false,scheduledMediaEdit=false,allowScheduledMediaEdit=false,scheduledCompositionEdit=false,allowScheduledCompositionEdit=false,scheduledGroupEdit=false,allowScheduledGroupEdit=false,scheduledAlbumEdit=false,allowScheduledAlbumEdit=false,now=Date.now()}){
 const ch=channel;
 if(!['app','whatsapp'].includes(ch)||!Array.isArray(campaigns)||!Array.isArray(targets)||
    campaigns.some(id=>!uuid.test(id))||new Set(campaigns).size!==campaigns.length||
    new Set(targets).size!==targets.length||targets.some(id=>typeof id!=='string'||!id.length)||
    (futureCampaigns&&allowFutureCampaigns!==true)||(indefinite&&allowIndefinite!==true)||(renewable&&(!indefinite||allowRenewable!==true)))throw Error('invalid_scope');
 const t={[ch]:[...campaigns],targets:{[ch]:[...targets]},from:autonomousUtc(from),until:indefinite?'infinity':autonomousUtc(until),max:Number(max)};
 if((!t[ch].length&&!futureCampaigns)||t[ch].length>6||!t.targets[ch].length||t.targets[ch].length>30||!Number.isInteger(t.max)||t.max<1||t.max>60||(!indefinite&&(Date.parse(t.from)>=Date.parse(t.until)||Date.parse(t.until)>now+7*86400000))||(indefinite&&Date.parse(t.from)>now+300000)||Date.parse(t.from)<now-300000)throw Error('invalid_scope');
 if(scheduledEdit){if(!indefinite||allowScheduledEdit!==true)throw Error('invalid_scope');t.scheduled_edit=true;}
 if(scheduledMediaEdit){if(ch!=='whatsapp'||!scheduledEdit||!indefinite||allowScheduledMediaEdit!==true)throw Error('invalid_scope');t.scheduled_media_edit=true;}
 if(scheduledCompositionEdit){if(ch!=='whatsapp'||!scheduledMediaEdit||!scheduledEdit||!indefinite||allowScheduledCompositionEdit!==true)throw Error('invalid_scope');t.scheduled_composition_edit=true;}
 if(scheduledGroupEdit){if(ch!=='whatsapp'||!scheduledCompositionEdit||!scheduledMediaEdit||!scheduledEdit||!indefinite||allowScheduledGroupEdit!==true)throw Error('invalid_scope');t.scheduled_group_edit=true;}
 if(scheduledAlbumEdit){if(ch!=='whatsapp'||!scheduledCompositionEdit||!scheduledMediaEdit||!scheduledEdit||!indefinite||allowScheduledAlbumEdit!==true)throw Error('invalid_scope');t.scheduled_album_edit=true;}
 if(futureCampaigns)t.future_campaigns=[ch];
 if(indefinite)t.duration_mode='until_revoked';
 if(renewable)t.quota_mode='weekly_renewable';
 if(replacesGrantId!==null){if(allowReplacement!==true||!uuid.test(replacesGrantId))throw Error('invalid_scope');t.replaces_grant_id=replacesGrantId;}
 return t;
}
export function scheduledEditCapability(value){return indefiniteDurationCapability(value)&&value.scheduled_edit===true;}
export function scheduledMediaEditCapability(value){return scheduledEditCapability(value)&&value.scheduled_media_edit===true;}
export function scheduledCompositionCapability(value){return scheduledMediaEditCapability(value)&&value.scheduled_composition_edit===true;}
export function scheduledGroupCapability(value){return scheduledCompositionCapability(value)&&value.scheduled_group_edit===true;}
export function scheduledAlbumCapability(value){return scheduledCompositionCapability(value)&&value.scheduled_album_edit===true;}
export function replacementCapability(value){return value?.contract==='future_campaigns_v1'&&value.replace_authorization===true;}
export function renewableQuotaCapability(value){return indefiniteDurationCapability(value)&&value.weekly_renewable_quota===true;}
export function indefiniteDurationCapability(value){return value?.contract==='future_campaigns_v1'&&value.indefinite_duration===true;}
export function futureCampaignCapability(value){return value?.contract==='future_campaigns_v1'&&value.future_campaigns===true;}
const canonicalTerms=value=>Array.isArray(value)?value.map(canonicalTerms):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalTerms(value[key])])):value;
export function matchesFutureScopeReceipt(expected,actual){
 return Boolean((expected?.future_campaigns||expected?.duration_mode==='until_revoked'||expected?.replaces_grant_id)&&actual&&JSON.stringify(canonicalTerms(expected))===JSON.stringify(canonicalTerms(actual)));
}
export function mountAutonomousScheduleAdmin(container,{rpc,challengeTotp,biometric,listOptions,connectionId,enabled,allowApp=true,allowFutureCampaigns=false}){
 const root=node('section'), heading=node('h3','Agendamento autônomo');
 const status=node('p'), list=node('ul'),face=node('button','Confirmar com Face ID / biometria'),fallback=node('button','Autorizar com autenticador');
 face.type=fallback.type='button';face.hidden=true;fallback.hidden=!biometric||!enabled;
 status.setAttribute('role','status');
 root.className='monitor-block';
 root.append(heading,node('p','Delimite as campanhas, os destinos, o período e a cota antes de autorizar.'));
 const form=node('form'), channelNames={whatsapp:'WhatsApp',...(allowApp?{app:'App'}:{})};
 const scopes=new Map(Object.keys(channelNames).map(key=>[key,{
  campaigns:new Set(),targets:new Set(),futureCampaigns:false,futureReady:false,indefiniteReady:false,renewableReady:false,replacementReady:false,scheduledEditReady:false,scheduledMediaReady:false,scheduledCompositionReady:false,scheduledGroupReady:false,scheduledAlbumReady:false,catalog:{campaigns:new Map(),targets:new Map()},ready:false
 }]));
 let channel='whatsapp',loading=false,replacement=null;
 const scopeState=()=>scopes.get(channel);
 const names=key=>[...scopeState()[key]].map(id=>scopeState().catalog[key].get(id));
 const reload=node('button','Atualizar opções e autorizações');reload.type='button';reload.hidden=true;
 const from=node('input'), until=node('input'), limit=node('input'), grant=node('button',biometric?'Preparar Face ID / biometria':'Autorizar com autenticador');
 from.type=until.type='datetime-local';from.required=until.required=true;
 limit.type='number';limit.min='1';limit.max='60';limit.value='1';limit.required=true;
 grant.type='submit';
 const buttons=node('div'), open=node('button','Nova autorização'), next=node('button','Continuar'), back=node('button','Voltar');
 for(const button of [open,next,back])button.type='button';
 open.className=next.className=grant.className='primary';back.className='secondary';
 buttons.className='neo-ux-actions';buttons.append(back,next);
 const headings=['Escopo','Período e limite','Revisão','Confirmação'];
 const steps=node('ol'), title=node('h4'), panes=headings.map(()=>node('div'));
 steps.className='neo-ux-steps';title.tabIndex=-1;form.noValidate=true;
 const contextualHelp=(name,description)=>{
  const wrap=node('span'),button=node('button','ⓘ'),tip=node('span',description);
  wrap.className='neo-ai-help-wrap';button.type='button';button.className='neo-ai-help secondary';button.setAttribute('aria-label','Sobre '+name);button.setAttribute('aria-expanded','false');tip.className='neo-ai-help-text';tip.hidden=true;
  button.onclick=()=>{tip.hidden=!tip.hidden;button.setAttribute('aria-expanded',String(!tip.hidden));};wrap.append(button,tip);return wrap;
 };
 const picker=(name,key,max,selectedLabel)=>{
  const group=node('fieldset'), search=node('input'), options=node('div'), count=node('p'), chosen=node('ul');
  group.className='neo-ux-picker';search.type='search';search.placeholder='Buscar '+name.toLowerCase();
  search.setAttribute('aria-label',search.placeholder);count.setAttribute('aria-live','polite');
  chosen.className='neo-ux-picked';chosen.setAttribute('aria-label',selectedLabel);
  options.className='neo-ux-picker-options';group.append(node('legend',name),contextualHelp(name,key==='campaigns'?'Selecione as campanhas existentes que esta conexão pode agendar. A autorização de novas campanhas é uma opção separada.':'Selecione apenas os grupos ou públicos que esta conexão poderá utilizar. A autorização não é válida para outros destinos.'),search,count,chosen,options);
  const sync=()=>{
   const state=scopeState(), ids=state[key], catalog=state.catalog[key];
   const query=search.value.trim().toLocaleLowerCase('pt-BR');
   chosen.replaceChildren(...names(key).map(value=>node('li',value)));
   count.textContent=ids.size+' de '+max+' selecionados';
   options.replaceChildren();
   for(const [id,title] of catalog){
    if(!title.toLocaleLowerCase('pt-BR').includes(query))continue;
    const checkbox=node('input'), row=node('label');checkbox.type='checkbox';checkbox.checked=ids.has(id);
    checkbox.disabled=loading||!state.ready||ids.size>=max&&!checkbox.checked;
    checkbox.onchange=()=>{
     if(loading||scopeState()!==state||!state.ready)return;
     if(checkbox.checked&&ids.size<max)ids.add(id);
     else if(!checkbox.checked)ids.delete(id);
     clearProof();sync();
     [...options.querySelectorAll('input')].find(item=>item.value===id)?.focus();
    };
    checkbox.value=id;
    row.append(checkbox,node('span',title));options.append(row);
   }
   if(!options.children.length)options.append(node('p',loading?'Carregando…':'Nenhum resultado.'));
  };
  search.oninput=sync;
  return {group,sync};
 };
 const campaignPicker=picker('Campanhas','campaigns',6,'Campanhas selecionadas'), targetPicker=picker('Destinos','targets',30,'Destinos selecionados');
 const channels=node('div');channels.className='neo-ux-choices';channels.setAttribute('role','group');channels.setAttribute('aria-label','Canal');
 for(const [key,name] of Object.entries(channelNames)){
  const choice=node('button',name);choice.type='button';choice.setAttribute('aria-pressed',String(channel===key));
  choice.onclick=()=>{
   if(working||replacement||channel===key)return;
   clearProof();channel=key;
   for(const sibling of channels.children)sibling.setAttribute('aria-pressed',String(sibling===choice));
   void load();
  };
  channels.append(choice);
 }
 const future=node('input');future.type='checkbox';
 const futureField=label('Incluir novas campanhas criadas pelo ChatGPT',future);
 const futureHint=node('p','Somente campanhas novas desta conexão, após a autorização, nos destinos, período e limite escolhidos. Campanhas antigas continuam exigindo seleção.');
 const futureGroup=node('fieldset');futureGroup.className='neo-ux-picker';futureGroup.hidden=true;
 futureGroup.append(node('legend','Campanhas futuras'),contextualHelp('Campanhas futuras','Inclui somente campanhas novas criadas pela conexão selecionada após a autorização. Não libera automaticamente campanhas antigas.'),futureField,futureHint);
 future.onchange=()=>{if(working||loading||allowFutureCampaigns!==true||!scopeState().futureReady||!scopeState().ready){future.checked=scopeState().futureCampaigns;return;}scopeState().futureCampaigns=future.checked;clearProof();};
 panes[0].append(contextualHelp('Canal','Escolha WhatsApp ou App NeoPep. A autorização é restrita ao canal e aos destinos selecionados.'),channels,campaignPicker.group,futureGroup,targetPicker.group);
 const durationGroup=node('fieldset'),durationChoices=node('div'),periodSummary=node('p'),customDates=node('details');
 durationGroup.className='neo-ux-picker';durationChoices.className='neo-ux-choices';durationChoices.setAttribute('role','group');durationChoices.setAttribute('aria-label','Duração da autorização');
 periodSummary.setAttribute('aria-live','polite');
 customDates.append(node('summary','Personalizar data e horário'),label('Início em Brasília',from),label('Fim em Brasília',until));
 let selectedDuration=null;
 const indefiniteSelected=()=>selectedDuration==='indefinite';
 const indefiniteAllowed=()=>Boolean(biometric)&&scopeState().indefiniteReady===true;
 const replacementAllowed=()=>Boolean(biometric)&&scopeState().replacementReady===true;
 const renewableAllowed=()=>indefiniteAllowed()&&scopeState().renewableReady===true;
 const syncPeriod=()=>{
  for(const button of durationChoices.children)button.setAttribute('aria-pressed',String(button.value===String(selectedDuration)));
  customDates.hidden=indefiniteSelected();
  renewableField.hidden=!indefiniteSelected()||!renewableAllowed();if(renewableField.hidden)renewable.checked=false;
  indefiniteChoice.hidden=!indefiniteAllowed();
  periodSummary.textContent=indefiniteSelected()?(renewable.checked?'Até revogar. Cota renovada a cada 7 dias, sem acumular saldo.':'Até revogar ou esgotar a cota. Cada agendamento pode ocorrer nos próximos 7 dias.'):from.value&&until.value?'De '+from.value.replace('T',' ')+' até '+until.value.replace('T',' ')+' (Brasília)':'Escolha a duração ou informe datas personalizadas.';
 };
 const choosePeriod=hours=>{
  if(working)return;
  const range=autonomousPeriodPreset(hours);from.value=range.from;until.value=range.until;selectedDuration=hours;customDates.open=false;clearProof();syncPeriod();
 };
 for(const [hours,caption] of [[24,'24 horas'],[72,'3 dias'],[168,'7 dias']]){
  const button=node('button',caption);button.type='button';button.value=String(hours);button.setAttribute('aria-pressed','false');button.onclick=()=>choosePeriod(hours);durationChoices.append(button);
 }
 const indefiniteChoice=node('button','Indeterminado · até revogar');indefiniteChoice.type='button';indefiniteChoice.value='indefinite';indefiniteChoice.hidden=true;indefiniteChoice.setAttribute('aria-pressed','false');
 indefiniteChoice.onclick=()=>{if(working||!indefiniteAllowed())return;from.value=autonomousPeriodPreset(24).from;until.value='';selectedDuration='indefinite';customDates.open=false;clearProof();syncPeriod();};
 durationChoices.append(indefiniteChoice);
 from.addEventListener('input',()=>{selectedDuration=null;syncPeriod();});
 until.addEventListener('input',()=>{selectedDuration=null;syncPeriod();});
 durationGroup.append(node('legend','Duração da autorização'),contextualHelp('Duração da autorização','É a validade da autorização, não o horário de envio. Indeterminado não vence por data, mas depende do vínculo válido e pode ser revogado.'),durationChoices,periodSummary,customDates,node('p','A autorização por tempo indeterminado inclui edição de título, texto e horário quando disponível no servidor. Cada substituição utiliza a mesma cota. A substituição de uma mídia existente (JPEG, PDF ou MP4) será incluída somente se o servidor a liberar e estiver descrita na revisão. Não inclui novos destinatários ou exclusões.'));
 const quotaGroup=node('fieldset'),quotaChoices=node('div');
 quotaGroup.className='neo-ux-picker';quotaChoices.className='neo-ux-choices';quotaChoices.setAttribute('role','group');quotaChoices.setAttribute('aria-label','Limite de publicações');
 const syncQuota=()=>{for(const button of quotaChoices.children)button.setAttribute('aria-pressed',String(Number(button.value)===Number(limit.value)));};
 for(const n of autonomousOccurrencePresets){
  const button=node('button',String(n));button.type='button';button.value=String(n);button.setAttribute('aria-pressed',String(n===1));
  button.onclick=()=>{if(working)return;limit.value=String(n);clearProof();syncQuota();};quotaChoices.append(button);
 }
 limit.addEventListener('input',syncQuota);
 const renewable=node('input');renewable.type='checkbox';
 const renewableField=label('Renovar a cota a cada 7 dias',renewable);renewableField.hidden=true;
 renewable.onchange=()=>{if(working||!indefiniteSelected()||!renewableAllowed()){renewable.checked=false;return;}clearProof();syncPeriod();};
 quotaGroup.append(node('legend','Limite de publicações'),contextualHelp('Limite de publicações','Quantidade máxima de ocorrências que podem ser agendadas. A renovação disponibiliza nova cota a cada sete dias, sem acumular saldo; não cria envios automaticamente.'),quotaChoices,label('Máximo de ocorrências',limit),renewableField,node('p','Com renovação, o limite vale por semana de publicação. Não há acúmulo nem envios automáticos.'));
 panes[1].append(durationGroup,quotaGroup);
 const alternative=node('details');alternative.hidden=!biometric;alternative.append(node('summary','Usar autenticador'),fallback);
 panes[3].append(contextualHelp('Confirmação biométrica','Revise o escopo e confirme no aparelho vinculado. A biometria autoriza o escopo apresentado, não dispara uma campanha imediatamente.'),grant,face,alternative);
 form.append(steps,title,...panes,buttons);
 list.className='neo-ux-records';form.className='neo-ux-wizard';
 root.append(reload,open,form,status,list);container.append(root);
 let step=-1;
 const show=index=>{
  if(index!==3)clearProof();
  step=index;form.hidden=index<0;list.hidden=index>=0;open.hidden=index>=0||!enabled;
  if(index<0){if(!open.hidden)open.focus();return;}
  panes.forEach((pane,i)=>{pane.hidden=i!==index;pane.className='neo-ux-pane';});
  steps.replaceChildren(...headings.map((name,i)=>{const item=node('li',name);if(i===index)item.setAttribute('aria-current','step');return item;}));
  title.textContent=headings[index];title.focus();alternative.hidden=!biometric||indefiniteSelected()||Boolean(replacement);next.hidden=index===3;back.textContent=index===0?'Cancelar':'Voltar';
 };
 const terms=()=>{
  if(loading||!scopeState().ready)throw Error('scope_not_ready');
  return buildAutonomousTerms({channel,campaigns:[...scopeState().campaigns],targets:[...scopeState().targets],from:from.value,until:until.value,max:limit.value,futureCampaigns:scopeState().futureCampaigns,allowFutureCampaigns:allowFutureCampaigns===true&&scopeState().futureReady,indefinite:indefiniteSelected(),allowIndefinite:indefiniteAllowed(),renewable:indefiniteSelected()&&renewable.checked,allowRenewable:renewableAllowed(),replacesGrantId:replacement?.id??null,allowReplacement:replacementAllowed(),scheduledEdit:indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledEditReady,allowScheduledEdit:indefiniteAllowed()&&scopeState().scheduledEditReady,scheduledMediaEdit:channel==='whatsapp'&&indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledEditReady&&scopeState().scheduledMediaReady,allowScheduledMediaEdit:channel==='whatsapp'&&indefiniteAllowed()&&scopeState().scheduledMediaReady,scheduledCompositionEdit:channel==='whatsapp'&&indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledMediaReady&&scopeState().scheduledCompositionReady,allowScheduledCompositionEdit:channel==='whatsapp'&&indefiniteAllowed()&&scopeState().scheduledCompositionReady,scheduledGroupEdit:channel==='whatsapp'&&indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledCompositionReady&&scopeState().scheduledGroupReady,allowScheduledGroupEdit:channel==='whatsapp'&&indefiniteAllowed()&&scopeState().scheduledGroupReady,scheduledAlbumEdit:channel==='whatsapp'&&indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledCompositionReady&&scopeState().scheduledAlbumReady,allowScheduledAlbumEdit:channel==='whatsapp'&&indefiniteAllowed()&&scopeState().scheduledAlbumReady});
 };
 open.onclick=()=>{replacement=null;for(const b of channels.children)b.disabled=false;from.value='';until.value='';selectedDuration=null;limit.value='1';syncQuota();syncPeriod();show(0);};
 back.onclick=()=>{if(!working)show(step-1);};
 next.onclick=()=>{
  if(step===0&&(loading||!scopeState().ready||(!scopeState().campaigns.size&&!(allowFutureCampaigns===true&&scopeState().futureReady&&scopeState().futureCampaigns))||!scopeState().targets.size)){report('Selecione as campanhas e ao menos um destino.');return;}
  if(step===0&&(!from.value||(!until.value&&!indefiniteSelected())||(indefiniteSelected()&&!indefiniteAllowed())))choosePeriod(24);
  if(step===1){
   let reviewedTerms;try{reviewedTerms=terms();}catch{report('Escolha uma duração novamente se o início tiver passado, ou personalize as datas. Informe de 1 a 60 ocorrências.');return;}
   panes[2].replaceChildren(...[
    ...(replacement?[['Substituição','A autorização '+replacement.id.slice(-8)+' será revogada somente após a nova confirmação. A nova cota e o período serão os da revisão; agendamentos existentes não são cancelados.']]:[]),
    ['Canal',channelNames[channel]],
    ['Campanhas existentes',names('campaigns').join(', ')||'Nenhuma'],
    ...(scopeState().futureCampaigns?[['Campanhas futuras','Novas campanhas criadas por esta conexão após a autorização']]:[]),
    ['Destinos',names('targets').join(', ')],
    ['Edição de agendamentos',indefiniteSelected()&&indefiniteAllowed()&&scopeState().scheduledEditReady?'Título, texto e horário, sem nova biometria; respeita campanhas, destinos, período e cota. Não inclui novos destinatários.':'Não autorizada nesta concessão'],
    ['Edição autônoma de álbuns',reviewedTerms.scheduled_album_edit===true?'Agrupar, dividir e desagrupar fotos JPEG certificadas, preservando ordem, legendas, destinos e cota. Sem nova biometria por alteração.':'Não incluída nesta autorização'],
    ['Edição autônoma de grupos',reviewedTerms.scheduled_group_edit===true?'Alterar destinos exclusivamente entre os grupos escolhidos nesta autorização, sem nova biometria por alteração. A cota e os demais limites permanecem.':'Não incluída nesta autorização'],
    ['Composição autônoma de mídias',reviewedTerms.scheduled_composition_edit===true?'Incluir, remover e reorganizar JPEG, PDF e MP4 verificados, mantendo pelo menos uma mídia, os mesmos destinos e a cota. Sem nova biometria por alteração.':'Não incluída nesta autorização'],
    ['Substituição autônoma de mídia',reviewedTerms.scheduled_media_edit===true?'JPEG, PDF e MP4 existentes: uma mídia por alteração, mediante arquivo verificado, nos mesmos destinos e dentro da cota. Sem nova biometria por arquivo.':'Não incluída nesta autorização'],
    ['Período',indefiniteSelected()?(renewable.checked?'Indeterminado — até revogar, com cota renovável e agendamentos nos próximos 7 dias':'Indeterminado — até revogar ou esgotar a cota, com agendamentos nos próximos 7 dias'):from.value.replace('T',' ')+' a '+until.value.replace('T',' ')+' (Brasília)'],
    ['Limite',limit.value+(renewable.checked?' ocorrências por semana, sem acumular saldo':' ocorrências no total')]
   ].map(([name,value])=>{const card=node('div');card.append(node('strong',name),node('p',value));return card;}));
  }
  report('');show(step+1);
 };
 let generation=0;
 const call=async(phase,data={})=>{
  if(!root.isConnected)throw Error('detached');
  if(!enabled&&!['list','status_browser','revoke'].includes(phase))throw Error('autonomy_disabled');
  const {data:value,error}=await rpc('neo_campaign_autonomous_v1',{p_phase:phase,p_data:data});
  if(error||!root.isConnected)throw Error('autonomy_unavailable');
  return value;
 };
 const syncPickers=()=>{campaignPicker.sync();targetPicker.sync();future.checked=scopeState().futureCampaigns;futureGroup.hidden=allowFutureCampaigns!==true||!scopeState().futureReady;future.disabled=loading||working||!scopeState().ready||futureGroup.hidden;};
 const syncGrant=()=>{grant.disabled=!enabled||working||loading||!scopeState().ready;};
 const load=async()=>{
  const turn=++generation, ch=channel, state=scopeState();
  loading=true;state.ready=false;state.futureReady=false;state.indefiniteReady=false;state.renewableReady=false;state.replacementReady=false;state.scheduledEditReady=false;state.scheduledMediaReady=false;state.scheduledCompositionReady=false;state.scheduledGroupReady=false;state.scheduledAlbumReady=false;syncGrant();syncPickers();syncPeriod();
  try{
   const [options,capability]=await Promise.all([listOptions(ch),allowFutureCampaigns===true?call('scope_capabilities',{connection_id:connectionId,channel:ch}).catch(()=>null):null]);
   if(!root.isConnected||turn!==generation)return;
   const catalog={
    campaigns:new Map(options.campaigns.filter(x=>uuid.test(x.campaign_id)&&typeof x.title==='string').map(x=>[x.campaign_id,x.title])),
    targets:new Map(options.targets.filter(x=>typeof x.id==='string'&&typeof x.name==='string').map(x=>[x.id,x.name]))
   };
   for(const key of ['campaigns','targets'])for(const id of state[key])if(!catalog[key].has(id))state[key].delete(id);
   state.catalog=catalog;state.ready=true;state.futureReady=futureCampaignCapability(capability);state.indefiniteReady=indefiniteDurationCapability(capability);state.renewableReady=renewableQuotaCapability(capability);state.replacementReady=replacementCapability(capability);state.scheduledEditReady=scheduledEditCapability(capability);state.scheduledMediaReady=ch==='whatsapp'&&scheduledMediaEditCapability(capability);state.scheduledCompositionReady=ch==='whatsapp'&&scheduledCompositionCapability(capability);state.scheduledGroupReady=ch==='whatsapp'&&scheduledGroupCapability(capability);state.scheduledAlbumReady=ch==='whatsapp'&&scheduledAlbumCapability(capability);if(!state.futureReady)state.futureCampaigns=false;if(indefiniteSelected()&&!indefiniteAllowed())choosePeriod(24);syncPeriod();renderRecords();report('');
  }catch{if(root.isConnected&&turn===generation)report('Campanhas ou destinos indisponíveis. Atualize para tentar novamente.');}
  finally{if(root.isConnected&&turn===generation){loading=false;syncGrant();syncPickers();}}
 };
 const report=msg=>{if(root.isConnected)status.textContent=msg;};
 let records=[];
 const refresh=async()=>{
  const version=++listVersion;
  const result=await call('list');
  if(version!==listVersion||!root.isConnected)return;
  if(!Array.isArray(result))throw Error('autonomy_receipts_invalid');
  records=result;renderRecords();
 };
 const editAuthorization=async row=>{
  if(working||!enabled||!biometric||!root.isConnected)return;
  const terms=row.terms, selected=Object.keys(channelNames).filter(ch=>Array.isArray(terms?.[ch]));
  if(selected.length!==1||['app','whatsapp'].filter(ch=>Array.isArray(terms?.[ch])).length!==1)return;
  const ch=selected[0];replacement=row;channel=ch;for(const b of channels.children){b.disabled=true;b.setAttribute('aria-pressed',String(b.textContent===channelNames[ch]));}
  const state=scopeState();state.campaigns=new Set(terms[ch]);state.targets=new Set(terms.targets?.[ch]||[]);state.futureCampaigns=terms.future_campaigns?.includes(ch)===true;
  const range=autonomousPeriodPreset(24);from.value=range.from;until.value='';selectedDuration=null;limit.value=String(terms.max);renewable.checked=false;
  await load();if(!root.isConnected||replacement!==row)return;
  if(!replacementAllowed()||!state.ready){replacement=null;for(const b of channels.children)b.disabled=false;report('Edição indisponível nesta conexão. A autorização anterior não foi alterada.');return;}
  if(terms.duration_mode==='until_revoked'&&indefiniteAllowed()){selectedDuration='indefinite';renewable.checked=terms.quota_mode==='weekly_renewable'&&renewableAllowed();}
  else if(Number.isFinite(Date.parse(terms.until))&&Date.parse(terms.until)>Date.now()&&Date.parse(terms.until)<=Date.now()+7*86400000){until.value=new Date(Date.parse(terms.until)-3*3600000).toISOString().slice(0,16);}
  syncQuota();syncPeriod();show(0);report('Revise os destinos e o novo período. A autorização anterior permanece ativa até a confirmação. Campanhas criadas antes da nova autorização precisam ser selecionadas individualmente.');
 };
 const renderRecords=()=>{
  list.replaceChildren(...records.filter(x=>x.connection_id===connectionId).map(row=>{
   const indefinite=row.terms?.duration_mode==='until_revoked'&&row.expires_at==='infinity';
   const renew=row.terms?.quota_mode==='weekly_renewable';
   const li=node('li'), active=row.activated_at&&!row.revoked_at&&(indefinite||Date.parse(row.expires_at)>Date.now());
   const terms=row.terms;
   const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))
    ?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(value)):null;
   const facts=node('dl');
   const fact=(name,value)=>facts.append(node('dt',name),node('dd',value));
   li.append(node('strong',row.revoked_at?'Revogada':active?(row.remaining===0?(renew?'Cota semanal esgotada':'Cota esgotada'):'Ativa'):Date.parse(row.expires_at)<=Date.now()?'Expirada':'Inativa'));
   for(const [key,state] of scopes){
    const futureIncluded=Array.isArray(terms?.future_campaigns)&&terms.future_campaigns.includes(key);
    if(!Array.isArray(terms?.[key])||(!terms[key].length&&!futureIncluded))continue;
    const describe=(ids,catalog)=>Array.isArray(ids)&&ids.length
     ?ids.map(id=>catalog.get(id)||'Nome indisponível').join(', '):'Não informado no recibo';
    fact('Campanhas · '+channelNames[key],terms[key].length?describe(terms[key],state.catalog.campaigns):'Nenhuma campanha existente');
    if(futureIncluded)fact('Campanhas futuras · '+channelNames[key],'Novas campanhas criadas pela conexão autorizada');
    fact('Destinos · '+channelNames[key],describe(terms.targets?.[key],state.catalog.targets));
   }
   if(!facts.children.length)fact('Campanhas e destinos','Escopo detalhado não informado pelo servidor.');
   fact('Edição autônoma',row.scheduled_edit_effective===true?'Incluída na autorização existente · título, texto e horário':'Não disponível nesta autorização');
   fact('Edição de álbuns',terms?.scheduled_album_edit===true?'Registrada na autorização · fotos certificadas':'Não incluída');
   fact('Edição de grupos',terms?.scheduled_group_edit===true?'Registrada na autorização · somente destinos selecionados':'Não incluída');
   fact('Composição de mídias',terms?.scheduled_composition_edit===true?'Registrada na autorização · inclusão, remoção e ordem · JPEG, PDF e MP4':'Não incluída');
   fact('Substituição de mídia',terms?.scheduled_media_edit===true?'Registrada na autorização · JPEG, PDF e MP4; sujeita à validação do servidor':'Não incluída');
   fact('Validade em Brasília',indefinite?(renew?'Até revogar':'Até revogar ou esgotar a cota'):date(row.expires_at)||'Não informada');
   if(date(terms?.from)&&date(terms?.until))fact('Período autorizado em Brasília',date(terms.from)+' a '+date(terms.until));
   fact('Cota',Number.isSafeInteger(row.remaining)
    ?row.remaining+(Number.isSafeInteger(terms?.max)?' de '+terms.max:'')+' ocorrências restantes':'Não informada');
   if(renew){fact('Renovação','A cada 7 dias, sem saldo acumulado');fact('Próxima renovação',date(row.quota_resets_at)||'Não informada');}
   li.append(facts);
   if(active){
    const chs=['app','whatsapp'].filter(ch=>Array.isArray(terms?.[ch]));
    if(enabled&&biometric&&chs.length===1&&scopes.get(chs[0])?.replacementReady){const edit=node('button','Editar autorização');edit.type='button';edit.onclick=()=>void editAuthorization(row);li.append(edit);}
    const button=node('button','Revogar');button.type='button';
    button.onclick=async()=>{if(!window.confirm('Revogar esta autorização?'))return;button.disabled=true;try{await call('revoke',{id:row.id});await refresh();}
     catch{button.disabled=false;report('Não foi possível confirmar a revogação.');}};
    li.append(button);
   }
   const request=node('input'), check=node('button','Consultar recibo'), result=node('pre');
   check.type='button';request.placeholder='ID da solicitação';request.setAttribute('aria-label','ID da solicitação');
   check.onclick=async()=>{try{if(!uuid.test(request.value.trim()))throw Error();result.textContent=JSON.stringify(await call('status_browser',{id:row.id,request_id:request.value.trim()}),null,2);}
    catch{report('Recibo indisponível.');}};
   const more=node('details'),summary=node('summary','Identificador e recibo');more.append(summary,node('code',row.id),request,check,result);li.append(more);
   return li;
  }));
 };
 let armedId=null,working=false,proofVersion=0,listVersion=0;
 const clearProof=()=>{proofVersion++;armedId=null;face.hidden=true;biometric?.cancel();};
 for(const field of [from,until,limit])field.addEventListener('input',clearProof);
 const finish=async(id,proof)=>{
  const issued=await call('grant_confirm',{id,...(proof?{biometric_proof_id:proof}:{})});
  if(issued?.id!=null&&issued.id!==id)throw Error('autonomy_receipt_mismatch');
  if(issued.state==='active'){replacement=null;for(const b of channels.children)b.disabled=false;show(-1);}
  report(issued.state==='active'?'Autorização ativa. A execução respeitará o período, os destinos e a cota selecionados.':'Autorização indisponível.');
  await refresh();
 };
 face.onclick=async()=>{
  if(working||!armedId||!root.isConnected)return;
  const id=armedId,version=proofVersion;armedId=null;face.hidden=true;working=true;
  try{const proof=await biometric.complete();if(version===proofVersion)await finish(id,proof);}
  catch{if(version===proofVersion)report('Confirmação não concluída. Consulte a lista antes de tentar novamente.');}
  finally{working=false;}
 };
 const submit=async useBiometric=>{
  if(!enabled||step!==3||grant.disabled||working||armedId||((indefiniteSelected()||replacement)&&!useBiometric))return;
  clearProof();working=true;
  const version=proofVersion;syncGrant();
  from.disabled=until.disabled=limit.disabled=true;
  try{
   const scope=terms();
   if(useBiometric&&!await biometric.ready()){report('Biometria indisponível nesta sessão. Você pode escolher o autenticador.');return;}
   if(version!==proofVersion||!root.isConnected)return;
   const armed=await call('grant_arm',{connection_id:connectionId,terms:scope});
   if((scope.future_campaigns||scope.duration_mode==='until_revoked'||scope.replaces_grant_id||scope.scheduled_edit||scope.scheduled_media_edit||scope.scheduled_composition_edit||scope.scheduled_group_edit||scope.scheduled_album_edit)&&!matchesFutureScopeReceipt(scope,armed?.terms))throw Error('future_scope_not_confirmed');
   if(version!==proofVersion||!root.isConnected)return;
   if(armed.state!=='armed'||!uuid.test(armed.id))throw Error('autonomy_not_armed');
   if(useBiometric){
    await biometric.prepare(armed.id);
    if(version!==proofVersion||!root.isConnected)return;
    armedId=armed.id;face.hidden=false;report('Toque em Confirmar com Face ID / biometria.');
   }else if(await challengeTotp()===true&&version===proofVersion)await finish(armed.id);
  }catch{report('Não foi possível confirmar a concessão. Confira a lista antes de tentar de novo.');}
  finally{working=false;from.disabled=until.disabled=limit.disabled=false;syncGrant();}
 };
 form.onsubmit=event=>{event.preventDefault();void submit(Boolean(biometric));};
 fallback.onclick=async()=>{
  if(indefiniteSelected()||replacement)return;
  if(!armedId){void submit(false);return;}
  if(working||step!==3||!root.isConnected)return;
  const id=armedId;clearProof();working=true;const version=proofVersion;
  try{if(await challengeTotp()===true&&version===proofVersion)await finish(id);}
  catch{report('Resultado indisponível. Confira a lista antes de tentar novamente.');}
  finally{working=false;}
 };
 show(-1);
 if(!enabled){form.hidden=true;report('Em homologação: novas autorizações ainda não estão liberadas.');}
 reload.onclick=()=>{
  if(!root.isConnected)return;
  clearProof();if(step>0)show(0);
  if(enabled)void load();
  void refresh().catch(()=>report('Autorizações indisponíveis.'));
 };
 if(enabled)void load();
 void refresh().catch(()=>report('Autorizações indisponíveis.'));
 const dispose=()=>{clearProof();root.remove();};
 dispose.refresh=reload.onclick;
 return dispose;
}

export function autonomousBrowserCallbacks({client,current,accountId,askCode,listOptions,enabled,sameSession=async()=>true,rpcName='neo_campaign_autonomous_v1',readPhases=['list','status_browser','revoke']}){
 async function guard(){
  if(!current())throw Error('browser_account_changed');
  const {data,error}=await client.auth.getSession();
  if(error||!current()||data.session?.user?.id!==accountId||!await sameSession(data.session)||!current())throw Error('browser_account_changed');
 }
 return {
  enabled,
  async rpc(name,args){
   if(name!==rpcName||!enabled&&!readPhases.includes(args?.p_phase))throw Error('invalid_rpc');
   await guard();const response=await client.rpc(name,args);await guard();return response;
  },
  async listOptions(channel){await guard();const response=await listOptions(channel);await guard();return response;},
  async challengeTotp(){
   if(!enabled)throw Error('autonomy_disabled');
   await guard();const {data,error}=await client.auth.mfa.listFactors();
   const factor=!error&&data?.totp?.find(x=>x.status==='verified');
   if(!factor)throw Error('browser_totp_unavailable');
   const code=await askCode();if(!code)return false;
   if(!/^\d{6}$/.test(code))throw Error('browser_totp_invalid');
   await guard();const {error:failure}=await client.auth.mfa.challengeAndVerify({factorId:factor.id,code});
   if(failure)throw Error('browser_totp_invalid');await guard();return true;
  }
 };
}
