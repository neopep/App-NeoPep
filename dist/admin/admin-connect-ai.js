window.NeoAdminConnectAI=(()=>{
 const markup=`<button type="button" class="secondary neo-connect-ai-entry" data-connect-ai-open aria-haspopup="dialog">
 <span aria-hidden="true">✦</span><span><strong>NeoPep Connect AI</strong><small>Integrações, automação e gerenciamento inteligente.</small></span><span aria-hidden="true">›</span>
 </button>`;
 const localEnvironment=window.location?.origin==='https://app.neopep.com.br'?'production':window.location?.origin==='https://teste.app.neopep.com.br'?'test':'unknown';
 const environmentNames={unknown:'Ambiente não identificado',production:'Produção',test:'Teste'};
 const packages={production:{file:'NeoPep_Connect_AI_Producao_1.0.5.zip',sha:'30eb394710a4c13fcc8add7d719e1e8957cbfb13af3f5b768126e122ef9216fb'},test:{file:'NeoPep_Connect_AI_Teste_1.0.5.zip',sha:'83bd516d6cc9107c66c35536eabbe07d35f81a85573da57b132e212c633d3f80'}};
 const clients={
  chatgpt:{label:'ChatGPT',help:'No ChatGPT Windows, adicione um servidor MCP personalizado por URL HTTPS e selecione OAuth. Use o ícone PNG abaixo. Valide Web e iPhone separadamente.',url:'https://developers.openai.com/plugins/build/plugins'},
  claude:{label:'Claude',help:'Em uma conta elegível, use um conector MCP remoto personalizado e autorize a conta NeoPep.',url:'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp'},
  gemini:{label:'Gemini',help:'Verifique plano, idioma e região antes de usar um aplicativo conectado personalizado.',url:'https://support.google.com/gemini/answer/17209137'},
  codex:{label:'Codex',help:'Use o marketplace local ou a configuração MCP do cliente. A conexão precisa de autorização própria.',url:'https://developers.openai.com/codex/mcp'}
 };
 function mountInstaller(dialog){
  const select=dialog.querySelector('[data-connect-ai-client]');
  const environment=dialog.querySelector('[data-connect-ai-environment]');
  const surface=dialog.querySelector('[data-connect-ai-surface]');
  const address=dialog.querySelector('[data-connect-ai-address]');
  const copy=dialog.querySelector('[data-connect-ai-copy]');
  const copyStatus=dialog.querySelector('[data-connect-ai-copy-status]');
  const instructions=dialog.querySelector('[data-connect-ai-instructions]');
  const official=dialog.querySelector('[data-connect-ai-guide]');
  const state=dialog.querySelector('[data-connect-ai-install-state]');
  const pack=dialog.querySelector('[data-connect-ai-package]');
  function render(){
   const client=clients[select.value]||clients.chatgpt;
   const cloudWeb=select.value==='chatgpt'&&surface.value!=='iphone';
   const mobile=surface.value==='iphone';
   const cloudPanel=dialog.querySelector('[data-connect-ai-cloud]');
   cloudPanel.hidden=!cloudWeb;
   const supported=environment.value===localEnvironment&&surface.value==='desktop'&&['codex','chatgpt'].includes(select.value);
   pack.hidden=!supported||localEnvironment==='unknown';
   instructions.textContent=cloudWeb?'No ChatGPT, adicione um servidor MCP personalizado com OAuth e CIMD, mantendo a conexão existente se já funciona. O ZIP é uma alternativa para Desktop.':mobile&&['chatgpt','codex'].includes(select.value)?'O uso no iPhone ainda não foi homologado.':client.help;
   if(supported&&localEnvironment==='test')instructions.textContent+=' O ZIP de Teste é candidato: instalação por ZIP ainda não homologada.';
   address.value=environment.value==='production'?'https://connect.neopep.com.br/mcp':'https://connect-teste.neopep.com.br/mcp';
   copyStatus.textContent='';
   const setup=dialog.querySelector('[data-connect-ai-install-steps]');
   setup.hidden=mobile||!['codex','chatgpt'].includes(select.value);
   official.href=cloudWeb||mobile&&['chatgpt','codex'].includes(select.value)?'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt':client.url;
   state.textContent=environmentNames[environment.value]+' · Consulte a situação da sua conexão em Conexões e dispositivos.';
  }
  for(const control of [select,surface,environment]){
   const tiles=document.createElement('div');tiles.className='neo-ux-choices';
   tiles.setAttribute('role','group');tiles.setAttribute('aria-label',control.parentElement.firstChild.textContent);
   const buttons=[...control.options].map(option=>{
    const choice=document.createElement('button');choice.type='button';choice.textContent=option.textContent;
    choice.onclick=()=>{control.value=option.value;control.dispatchEvent(new Event('change'));};
    tiles.append(choice);return [option.value,choice];
   });
   const update=()=>{for(const [value,choice] of buttons)choice.setAttribute('aria-pressed',String(control.value===value));};
   control.after(tiles);control.hidden=true;control.addEventListener('change',update);update();
  }
  select.addEventListener('change',render);
  environment.addEventListener('change',render);
  surface.addEventListener('change',render);
  copy.addEventListener('click',async()=>{
   try{
    await navigator.clipboard.writeText(address.value);
    copyStatus.textContent='Endereço candidato copiado.';
   }catch{
    address.focus();
    address.select();
    copyStatus.textContent='Copie o endereço selecionado manualmente.';
   }
  });
  render();
 }
 function mountConnections(dialog,cloud){
  if(!cloud?.connectAIAvailable)return;
  const details=dialog.querySelector('[data-connect-ai-connections]');
  const windows=details.querySelector('[data-ai-windows]');
  const list=details.querySelector('ul'),status=details.querySelector('p');list.className='neo-ux-records';
  const reload=document.createElement('button');reload.type='button';reload.textContent='Atualizar conexões';reload.hidden=true;reload.onclick=()=>void refresh();details.append(reload);
  let busy=false,epoch=0;
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const clientName=row=>row.client_id==='https://chatgpt.com/oauth/client.json'?'ChatGPT':row.client_id==='https://chatgpt.com/oauth/codex/client.json'?'Codex':String(row.label||'Cliente externo');
  const permissions=row=>{
   const scopes=Array.isArray(row.scopes)?row.scopes:[];
   return ['Leitura',...(scopes.includes('campaigns:drafts')?['Rascunhos WhatsApp']:[]),...(scopes.includes('campaigns:media')?['Mídias']:[]),...(scopes.includes('campaigns:app-drafts')?['App e duplicação']:[]),...(scopes.includes('campaigns:manage')?['Gerenciamento']:[]),...(scopes.includes('campaigns:publish')?['Publicação com confirmação']:[]),...(scopes.includes('connect:control')?['Controle Windows']:[])].join(' · ');
  };
  const state=row=>row.revoked_at?'Revogada':Date.parse(row.expires_at)>Date.now()?'Ativa':'Expirada';
  const live=()=>details.isConnected&&details.open&&!details.hidden&&dialog.open;
  const itemFor=(row,primary=false)=>{
   const item=node('li'),heading=node('strong',primary?'Conexão principal de agendamento':clientName(row)+' · '+state(row));
   item.append(heading,node('p',state(row)),node('p',clientName(row)+' · '+String(row.label||'NeoPep Connect AI')),node('small','Criada em '+new Date(row.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · final '+String(row.id).slice(-8)));
   const more=node('details');more.append(node('summary','Permissões e informações'),node('p',permissions(row)));
   if(state(row)==='Ativa'){
    const button=node('button','Revogar conexão');button.type='button';button.className='secondary';
    button.onclick=()=>{if(window.confirm('Revogar esta conexão? Isso poderá interromper o cliente que a utiliza.'))void refresh(row.id);};more.append(button);
   }
   item.append(node('p',environmentNames[row.environment]||environmentNames[localEnvironment]),node('p','Validade: '+(Number.isFinite(Date.parse(row.expires_at))?new Date(row.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Não informada')));
   const email=cloud.user?.email;
   if(email)(primary?item:more).append(node('p','Conta NeoPep: '+email+' · '+(cloud.user.email_confirmed_at?'e-mail verificado':'verificação não confirmada')));
   more.append(node('p','E-mail da conta externa indisponível no contrato atual.'));
   item.append(more);return item;
  };
  async function refresh(id){
   if(busy||!live())return;busy=true;const token=++epoch,account=cloud.user?.id;const current=()=>live()&&epoch===token&&account===cloud.user?.id;
   status.textContent='Consultando conexões…';
   if(cloud.connectTestEnabled&&typeof cloud.connectAdmin==='function'&&typeof cloud.connectWaConnections==='function'){
    void import('./connect-ai-indicators.mjs?v=ux03').then(module=>{
     if(current())module.mountWindowIndicators(windows,cloud,current);
    }).catch(()=>{});
   }
   try{
    if(id&&!await cloud.connectAIConnections('revoke',id))throw Error();
    const rows=await cloud.connectAIConnections('list');if(!current())return;
    if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'))throw Error('connections_invalid');
    let eligible=[],diagnostic='indisponível',browserOptions=[];
    const optionsStateForBrowser=id=>browserOptions.find(row=>row.id===id)?.state==='eligible'?'Sessão atual vinculada e elegível':'Sessão atual sem vínculo elegível confirmado';
    const candidates=rows.filter(row=>state(row)==='Ativa'&&row.scopes?.includes('campaigns:publish'));
    if(cloud.assistedScheduleAvailable&&typeof cloud.schedulingDevicesBrowser==='function'&&await cloud.verifyConnectAISchedulingAdmin()){
     const pages=await Promise.all(Array.from({length:Math.ceil(candidates.length/50)},(_,i)=>cloud.connectAISchedulingOptions(candidates.slice(i*50,i*50+50).map(row=>row.id))));
     if(!current())return;
     const options=pages.flatMap(p=>Array.isArray(p?.options)?p.options:[]);
     const ids=new Set(candidates.map(r=>r.id));
     if(pages.every(p=>p?.state==='ok'&&Array.isArray(p.options))&&options.length===candidates.length&&new Set(options.map(o=>o.id)).size===candidates.length&&options.every(o=>ids.has(o.id))){
      diagnostic='ok';browserOptions=options;
      eligible=candidates.filter(r=>options.some(o=>o.id===r.id&&['eligible','browser_unlinked'].includes(o.state)));
     }
    }
    if(!current())return;
    list.replaceChildren();
    const primary=diagnostic==='ok'&&eligible.length===1?eligible[0]:null;
    if(primary){
     const item=itemFor(primary,true),body=node('div'),biometry=node('p','Consultando cadastro e disponibilidade biométrica…');
     item.append(node('p',optionsStateForBrowser(primary.id)),biometry);
     void import('./connect-ai-indicators.mjs?v=ux03').then(async module=>{
      const result=await module.biometricIndicators(cloud);
      if(!current()||!biometry.isConnected)return;
      biometry.textContent=[
       result.registered===true?'Cadastro biométrico confirmado na conta':result.registered===false?'Sem cadastro biométrico informado':'Cadastro biométrico não consultável',
       result.available===true?'Verificação disponível neste navegador':result.available===false?'Verificação indisponível neste navegador':'Disponibilidade do aparelho desconhecida',
       'A autorização é verificada em cada operação'
      ].join(' · ');
     }).catch(()=>{if(current()&&biometry.isConnected)biometry.textContent='Estado biométrico indisponível.';});body.textContent='Consultando este aparelho…';item.append(body);list.append(item);
     try{
      const {mountSchedulingDevices}=await import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03');
      const callbacks=await cloud.schedulingDevicesBrowser();
      if(current()&&body.isConnected)await mountSchedulingDevices(body,{...callbacks,connectionId:primary.id});
     }catch{if(current()&&body.isConnected)body.textContent='Não foi possível consultar este aparelho. Feche e abra Conexões novamente.';}
     if(!current())return;
    }
    const others=rows.filter(r=>r.id!==primary?.id).sort((a,b)=>Number(state(b)==='Ativa')-Number(state(a)==='Ativa'));
    if(others.length){
     const item=node('li'),history=node('details'),nested=node('ul'),search=node('input'),filter=node('select');
     search.type='search';search.placeholder='Buscar conexão';search.setAttribute('aria-label','Buscar conexão');
     filter.setAttribute('aria-label','Situação da conexão');
     for(const label of ['Todas','Ativa','Expirada','Revogada']){
      const choice=node('option',label);choice.value=label;filter.append(choice);
     }
     const render=()=>{
      const q=search.value.trim().toLocaleLowerCase('pt-BR');
      const visible=others.filter(row=>(filter.value==='Todas'||state(row)===filter.value)&&
       (clientName(row)+' '+(row.label||'')).toLocaleLowerCase('pt-BR').includes(q));
      nested.replaceChildren(...(visible.length?visible.map(row=>itemFor(row)):[node('li','Nenhuma conexão encontrada.')]));
     };
     search.oninput=filter.onchange=render;
     history.append(node('summary','Outras conexões ('+others.length+')'),search,filter,nested);
     render();
     item.append(history);list.append(item);
    }
    status.textContent=primary?'Conexão de agendamento identificada automaticamente.':diagnostic!=='ok'?'Não foi possível identificar a conexão de agendamento com segurança.':eligible.length>1?'Há mais de uma conexão elegível. A vinculação automática está indisponível até identificar a correta.':'Nenhuma conexão elegível para agendamento.';
   }catch{if(current())status.textContent='Não foi possível consultar ou atualizar suas conexões.';}
   finally{busy=false;if(live()&&token!==epoch)void refresh();}
  }
  details.addEventListener('toggle',()=>{if(details.open)void refresh();else{epoch++;list.replaceChildren();}});
 }
 function mountScheduling(dialog,cloud){
  const assisted=dialog.querySelector('[data-connect-ai-assisted]');
  const messages={
   browser_unlinked:'Esta sessão do navegador não está vinculada a uma conexão dedicada elegível.',
   dedicated_unavailable:'A sessão dedicada está indisponível ou em renovação.',
   disabled:'O servidor mantém esta modalidade desabilitada.',
   permission:'Nenhuma conexão ativa tem a permissão de publicação com confirmação.',
   browser_required:'Abra a sessão administrativa do NeoPep para consultar as conexões.',
   not_installed:'O diagnóstico de elegibilidade ainda não está disponível no servidor.',
   unavailable:'Não foi possível consultar a elegibilidade.'
  };
  let request;
  const candidates=()=>request||=(async()=>{
   if(!await cloud.verifyConnectAISchedulingAdmin())return {state:'browser_required'};
   const rows=(await cloud.connectAIConnections('list')).filter(row=>!row.revoked_at&&
    Date.parse(row.expires_at)>Date.now()&&row.scopes?.includes('campaigns:publish'));
   if(!rows.length)return {state:'permission'};
   const options=(await Promise.all(Array.from({length:Math.ceil(rows.length/50)},(_,i)=>
    cloud.connectAISchedulingOptions(rows.slice(i*50,i*50+50).map(row=>row.id)))));
   const error=options.find(result=>result.state!=='ok');
   return error||{state:'ok',options:options.flatMap(x=>x.options||[]),rows};
  })().finally(()=>{request=null;});
  const home=dialog.querySelector('[data-ai-home]');
  const pending=dialog.querySelector('[data-ai-pending]');
  let pendingBusy=false;
  const refreshPending=async()=>{
   if(!pending||pendingBusy||!dialog.open||home.hidden||!cloud?.campaignManagementV82Available)return;
   pendingBusy=true;
   try{
    const result=await candidates();
    if(result.state!=='ok')return;
    const eligible=result.options.filter(x=>x.state==='eligible');
    const browser=await cloud.campaignManagementV82Browser();
    if(!browser.enabled||typeof browser.listOptions!=='function')return;
    const pages=await Promise.all(eligible.map(x=>browser.listOptions({connection_id:x.id,after:null})));
    if(dialog.open&&!home.hidden)pending.hidden=!pages.some(page=>page.state==='ok'&&page.items?.some(row=>row.state==='pending'));
   }catch{pending.hidden=true;}
   finally{pendingBusy=false;}
  };
  if(pending&&typeof MutationObserver==='function'){
   pending.onclick=()=>home.querySelector('[data-ai-module-card="management"]')?.click();
   let timer;
   const observer=new MutationObserver(()=>{
    if(dialog.open&&!home.hidden){void refreshPending();timer??=setInterval(refreshPending,30000);}
    else{clearInterval(timer);timer=null;pending.hidden=true;}
   });
   observer.observe(dialog,{attributes:true,attributeFilter:['open']});
   observer.observe(home,{attributes:true,attributeFilter:['hidden']});
  }

  {
   const panel=assisted;
   const status=panel.querySelector('[role=status]'),select=panel.querySelector('select');
   const controls=panel.querySelector('[data-schedule-controls]');
   const refresh=panel.querySelector('button');
   let epoch=0,busy=false;
   const load=async()=>{
    if(busy||!panel.open)return;
    busy=true;const token=++epoch;
    select.hidden=true;controls.replaceChildren();
    const current=()=>panel.isConnected&&panel.open&&token===epoch;
    try{
     if(!cloud?.assistedScheduleAvailable){
      status.textContent=cloud?.assistedScheduleUnavailableReason||'Abra o NeoPep online e atualize a página para carregar o painel.';return;
     }
     status.textContent='Verificando sessões e permissões…';
     const result=await candidates();
     if(!current())return;
     if(result.state!=='ok'){status.textContent=messages[result.state]||messages.unavailable;return;}
     const eligible=result.options.filter(x=>x.state==='eligible'&&x.assisted===true);
     if(!eligible.length){
      const reasons=[...new Set(result.options.map(x=>messages[x.state]).filter(Boolean))];
      status.textContent=reasons.join(' ')||messages.disabled;
      return;
     }
     const placeholder=new Option('Selecione uma conexão','');
     select.replaceChildren(placeholder,...eligible.map(x=>{
      const row=result.rows.find(row=>row.id===x.id);
      return new Option(String(row.client_id)+' · '+x.id.slice(-8),x.id);
     }));
     select.hidden=false;
     status.textContent='Selecione uma conexão dedicada vinculada a esta sessão.';
     select.onchange=async()=>{
      const choice=eligible.find(x=>x.id===select.value);
      controls.replaceChildren();
      if(!choice)return;
      try{
       const {mountAssistedScheduleAdmin}=await import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03-agenda-simple-1-ux02');
       const browser=await cloud.assistedScheduleBrowser();
       if(current()&&select.value===choice.id)mountAssistedScheduleAdmin(controls,{...browser,connectionId:choice.id,allowApp:choice.app});
      }catch{if(current())status.textContent='Não foi possível carregar o painel. Abra o NeoPep online e atualize a página.';}
     };
     if(eligible.length===1){select.value=eligible[0].id;void select.onchange();}
    }catch{if(current())status.textContent=messages.unavailable;}
    finally{busy=false;}
   };
   refresh.onclick=()=>void load();
   panel.ontoggle=()=>{
    if(panel.open)void load();
    else{epoch++;controls.replaceChildren();}
   };
  }
  // Additional panels use the same verified connection discovery; leave the assisted panel unchanged.
  for(const kind of ['autonomous','management']){
   const panel=dialog.querySelector('[data-connect-ai-'+kind+']');
   if(!panel)continue;
   const auto=kind==='autonomous';
   const status=panel.querySelector('[role=status]'),select=panel.querySelector('select');
   const controls=panel.querySelector('[data-schedule-controls]'),refresh=panel.querySelector('button');
   let epoch=0,selectionEpoch=0,dispose;
   const reset=()=>{selectionEpoch++;dispose?.();dispose=null;controls.replaceChildren();};
   const load=async()=>{
    const token=++epoch;select.hidden=true;reset();
    const current=()=>panel.isConnected&&panel.open&&epoch===token;
    try{
     if(auto?!cloud?.autonomousScheduleAvailable:!cloud?.campaignManagementV82Available){status.textContent='Modalidade ainda indisponível.';return;}
     status.textContent='Verificando conexão dedicada…';
     const result=await candidates();if(!current())return;
     if(result.state!=='ok'){status.textContent=messages[result.state]||messages.unavailable;return;}
     const eligible=result.options.filter(x=>x.state==='eligible'&&result.rows.some(r=>r.id===x.id&&(auto?r.scopes?.includes('campaigns:publish'):r.scopes?.some(s=>['campaigns:manage','campaigns:publish'].includes(s)))));
     if(!eligible.length){status.textContent='Nenhuma conexão vinculada elegível.';return;}
     select.replaceChildren(new Option('Selecione uma conexão',''),...eligible.map(x=>new Option(String(result.rows.find(r=>r.id===x.id)?.label||'NeoPep Connect AI')+' · '+x.id.slice(-8),x.id)));
     select.hidden=eligible.length===1;
     status.textContent=eligible.length===1?'Conexão principal identificada automaticamente.':'Selecione sua conexão dedicada.';
     select.onchange=async()=>{
      const choice=eligible.find(x=>x.id===select.value);reset();if(!choice)return;
      const selection=selectionEpoch;
      try{
       const browser=auto?await cloud.autonomousScheduleBrowser():await cloud.campaignManagementV82Browser();
       const module=auto?await import('./autonomous-schedule-admin.mjs?v=stage04-utc-1-face-id-ux03'):await import('./campaign-management-v82.mjs?v=stage04-server-gate-1-face-id-ux02');
       if(!current()||selection!==selectionEpoch||select.value!==choice.id)return;
       const mount=auto?module.mountAutonomousScheduleAdmin:module.mountCampaignManagement;
       const active=()=>current()&&selection===selectionEpoch&&select.value===choice.id;
       const biometric=typeof cloud.stage04Biometric==='function'
        ?await cloud.stage04Biometric(choice.id,auto?'autonomous_grant':'management_confirmation',active).catch(()=>null):null;
       if(!active())return;
       dispose=mount(controls,{...browser,biometric,enabled:browser.enabled&&(auto?choice.autonomous===true:true),connectionId:choice.id,allowApp:choice.app});
      }catch{if(current())status.textContent='Não foi possível carregar a modalidade.';}
     };
     if(eligible.length===1){select.value=eligible[0].id;void select.onchange();}
    }catch{if(current())status.textContent=messages.unavailable;}
   };
   refresh.onclick=()=>{if(auto&&dispose?.refresh)dispose.refresh();else void load();};
   panel.ontoggle=()=>{if(panel.open)void load();else{epoch++;reset();}};
  }
 }
 function mountConsent(dialog,cloud){
  if(!cloud?.connectAIAvailable)return;
  const current=new URL(window.location.href);
  const query=current.searchParams.get('connectAiRequest');
  if(!query)return;
  const proof=current.searchParams.get('connectAiCsrf'),expires=current.searchParams.get('connectAiExpires');
  const params=new URLSearchParams(query);
  const panel=dialog.querySelector('[data-connect-ai-consent]');
  const status=panel.querySelector('[role=status]'),approve=panel.querySelector('button');
  panel.hidden=false;
  panel.querySelector('[data-consent-client]').textContent=params.get('client_id')||'Cliente externo';
  const scope=params.get('scope')||'campaigns:read';
  const parts=scope.split(' '), order=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts','campaigns:manage','campaigns:publish','connect:control'];
  const canonical=parts.length===new Set(parts).size&&parts[0]===order[0]&&parts.every(x=>order.includes(x))&&order.filter(x=>parts.includes(x)).join(' ')===scope&&(!(parts.includes(order[2])||parts.includes(order[3]))||parts.includes(order[1]));
  const critical=parts.some(x=>order.slice(4).includes(x));
  const productionOnly=critical||parts.includes(order[2])||parts.includes(order[3]);
  const action=critical?'approve_critical':parts.includes(order[3])?(parts.includes(order[2])?'approve_app_media':'approve_app_drafts'):parts.includes(order[2])?'approve_media':parts.includes(order[1])?'approve_drafts':'approve';
  const labels={'campaigns:read':'Consultar campanhas','campaigns:drafts':'Criar e editar rascunhos WhatsApp','campaigns:media':'Anexar mídias autorizadas e validadas','campaigns:app-drafts':'Criar e editar rascunhos App e duplicar entre canais conforme os recursos habilitados','campaigns:manage':'Solicitar alterações de campanhas, inclusive cancelamento, com confirmação no NeoPep','campaigns:publish':'Preparar agendamentos e publicações App e WhatsApp, com revisão e confirmação no NeoPep','connect:control':'Consultar diagnóstico e solicitar reconexão e sincronização Windows'};
  const requested=parts.map(x=>labels[x]).filter(Boolean);
  panel.querySelector('[data-consent-scope]').textContent='Permissões solicitadas em '+environmentNames[localEnvironment]+': '+requested.join('; ')+'. '+(critical?'Operações críticas exigem confirmação separada no NeoPep. Este consentimento não dispara campanhas.':'Não autoriza agendamento, disparos ou operações críticas.');
  approve.textContent=critical?'Autorizar permissões solicitadas':parts.length>1?'Autorizar leitura e permissões solicitadas':'Autorizar leitura';
  if(!canonical||params.getAll('scope').length>1||(productionOnly&&localEnvironment!=='production')||!proof||!expires){approve.disabled=true;status.textContent='Solicitação inválida ou escopo indisponível. Reinicie pelo cliente.';}
  let password,choice,challenge,widget=null,token='',issued=0,closed=false,loading;
  const resetChallenge=()=>{token='';issued=0;if(widget!==null&&window.turnstile)window.turnstile.reset(widget);};
  if(cloud.connectAIDedicatedAvailable&&!approve.disabled){
   const opt=document.createElement('label');
   choice=document.createElement('input');choice.type='checkbox';choice.checked=false;
   opt.append(choice,document.createTextNode(' Manter a conexão autorizada com sessão dedicada renovável'));
   approve.before(opt);
   const label=document.createElement('label');label.hidden=true;
   label.textContent='Confirme sua senha do NeoPep para criar a sessão dedicada';
   password=document.createElement('input');password.type='password';password.autocomplete='current-password';
   label.append(password);approve.before(label);
   challenge=document.createElement('div');challenge.hidden=true;approve.before(challenge);
   choice.addEventListener('change',async()=>{
    label.hidden=!choice.checked;challenge.hidden=!choice.checked;resetChallenge();
    if(!choice.checked){password.value='';return;}
    if(!window.NEO_CONFIG?.captchaRequired)return;
    if(widget!==null)return;
    try{
     if(!window.turnstile){
      if(!loading)loading=new Promise((resolve,reject)=>{
       const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
       script.async=true;script.onload=resolve;script.onerror=()=>{loading=null;script.remove();reject(Error('Verificação indisponível.'));};document.head.append(script);
      });
      await loading;
     }
     if(closed||!choice.checked||widget!==null)return;
     widget=window.turnstile.render(challenge,{sitekey:window.NEO_CONFIG.captchaSiteKey,theme:'auto',size:'flexible',
      callback:value=>{if(!closed&&choice.checked){token=value;issued=Date.now();}},
      'expired-callback':()=>{token='';issued=0;},'error-callback':()=>{token='';issued=0;status.textContent='Verificação indisponível. Tente novamente.';}});
    }catch{status.textContent='Não foi possível carregar a verificação de segurança.';}
   });
  }
  approve.addEventListener('click',async()=>{
   if(approve.disabled)return;
   approve.disabled=true;
   try{
    const args=[query,proof,expires,action];
    if(choice?.checked){
     if(!password.value){approve.disabled=false;status.textContent='Informe sua senha para autorizar.';return;}
     if(window.NEO_CONFIG?.captchaRequired&&(!token||Date.now()-issued>=240000)){resetChallenge();approve.disabled=false;status.textContent='Conclua a verificação de segurança.';return;}
     args.push(password.value,token);password.value='';token='';issued=0;
    }
    window.location.assign(await cloud.approveConnectAI(...args));
   }catch{resetChallenge();status.textContent='A autorização falhou ou expirou. Reinicie pelo cliente.';}
  });
  dialog.addEventListener('close',()=>{
   for(const key of ['connectAiRequest','connectAiCsrf','connectAiExpires'])current.searchParams.delete(key);
   window.history.replaceState(window.history.state,'',current.href);
   closed=true;if(password)password.value='';token='';issued=0;if(widget!==null&&window.turnstile)window.turnstile.remove(widget);
   panel.hidden=true;
  },{once:true});
  dialog.showModal();
  if(!approve.disabled)approve.focus({preventScroll:true});
  dialog.scrollTop=0;
 }
 function mountKnowledge(dialog,source=window.NeoConnectAIKnowledge){
  const panel=dialog.querySelector('[data-connect-ai-knowledge]');
  const body=panel.querySelector('[data-knowledge-content]');
  if(!source||source.kind!=='candidate_reference_only'){body.textContent='Manual não carregado nesta versão.';return;}
  const add=(parent,tag,value)=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;};
  const list=(parent,values)=>{const ul=document.createElement('ul');for(const value of values)add(ul,'li',value);parent.append(ul);};
  const section=(name,fill)=>{const d=document.createElement('details');add(d,'summary',name);fill(d);grid.append(d);return d;};
  body.replaceChildren();
  const search=add(body,'input','');search.type='search';search.placeholder='Buscar conhecimento';search.setAttribute('aria-label',search.placeholder);
  const grid=add(body,'div','');grid.className='neo-ux-records';
  search.oninput=()=>{const query=search.value.trim().toLocaleLowerCase('pt-BR');for(const group of grid.children)group.hidden=!group.textContent.toLocaleLowerCase('pt-BR').includes(query);};

  section('Manual operacional',d=>list(d,source.workflow));
  section('Modelos de publicações e legendas',d=>{
   list(d,source.native_editor.caption_modes);
   list(d,source.native_editor.formatting);
   for(const model of source.examples){add(d,'h4',model.name);for(const block of model.blocks)add(d,'p',block.type+' · '+(block.text||'Sem legenda'));}
   add(d,'p','Imagem: 1 MiB como limite conservador; 5 MiB é o alvo, condicionado ao executor. Não alterar limites a partir deste manual.');
  });
  section('Especialistas criativos ('+source.creative_context.methods.length+')',d=>{
   for(const method of source.creative_context.methods){add(d,'h4',method.title);add(d,'p',method.instructions);add(d,'small','Resultado: '+method.deliverable);}
   list(d,source.creative_context.policy);
  });
  section('Referências externas ('+source.references.length+')',d=>{
   add(d,'p',source.provenance);
   const input=document.createElement('input');input.type='search';input.placeholder='Buscar especialista';input.setAttribute('aria-label','Buscar referências criativas');d.append(input);
   const ul=document.createElement('ul');d.append(ul);
   const refresh=()=>{ul.replaceChildren();const query=String(input.value||'').trim().toLocaleLowerCase('pt-BR');
    for(const item of source.references){if(!(item.name+' '+item.category).toLocaleLowerCase('pt-BR').includes(query))continue;
     if(typeof item.url!=='string'||!/^https:\/\/chatgpt\.com\/g\/g-[a-zA-Z0-9-]+$/.test(item.url))continue;
     const li=document.createElement('li');const link=add(li,'a',item.name);link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';add(li,'small',' · referência manual');ul.append(li);
    }if(!ul.children.length)add(ul,'li','Nenhuma referência encontrada.');
   };input.addEventListener('input',refresh);refresh();
  });
  section('Segurança e regras de uso',d=>list(d,source.guardrails));
  section('Identidade visual',d=>add(d,'p','Diretrizes de marca indisponíveis nesta referência.'));
  add(body,'small','Versão '+source.version+' · referência candidata, somente leitura.');
 }
 function mount(root){
  const toolbar=root.querySelector('.neo-campaign-toolbar');
  if(!toolbar||root.querySelector('[data-connect-ai-open]'))return;
  toolbar.insertAdjacentHTML('beforebegin',markup);
  const trigger=root.querySelector('[data-connect-ai-open]');
  const dialog=document.createElement('dialog');
  dialog.className='card neo-connect-ai-dialog';
  dialog.setAttribute('aria-labelledby','neoConnectAITitle');
  dialog.innerHTML=`<header class="neo-ai-heading"><form method="dialog"><button type="submit" class="secondary" autofocus>← Campanhas</button></form><button type="button" class="secondary" data-ai-back hidden>‹ Voltar</button><h2 id="neoConnectAITitle">NeoPep Connect AI</h2><button type="button" class="secondary" data-ai-refresh hidden>Atualizar</button></header>
  <div class="neo-ai-body">
  <section data-connect-ai-consent hidden aria-label="Autorizar integração">
   <h3>Autorizar integração</h3><p data-consent-client></p>
   <p data-consent-scope>Permitir que este cliente consulte campanhas no NeoPep ${window.location?.origin==='https://app.neopep.com.br'?'Produção':'Teste'} com a sua conta?</p>
   <button type="button" class="primary">Autorizar leitura</button><p role="status"></p>
  </section>
  <section data-ai-home aria-label="Visão geral">
   <div class="neo-ai-status"><h3>Status da central</h3><p>${environmentNames[localEnvironment]}</p>
   <p>${window.NeoCloud?.connectAIAvailable?'Integração configurada. Consulte cada módulo para verificar o acesso.':'Integração indisponível nesta sessão.'}</p></div>
   <button class="secondary" type="button" data-ai-pending hidden>Revisar propostas pendentes</button>
   <nav class="neo-ai-grid" aria-label="Módulos do Connect AI"></nav>
  </section>
  <details data-connect-ai-assisted><summary>Agendamento assistido</summary><p role="status"></p><select aria-label="Conexão do agendamento assistido" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-autonomous><summary>Agendamento autônomo</summary><p role="status"></p><select aria-label="Conexão do agendamento autônomo" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-management><summary>Gerenciamento de campanhas</summary><p role="status"></p><select aria-label="Conexão do gerenciamento" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-connections><summary>Conexões</summary><p role="status">A gestão depende da autorização individual do NeoPep.</p><ul></ul><article class="neo-ux-card" data-ai-windows><h3>Connect Windows</h3><div data-ai-windows-result role="status">Diagnóstico indisponível nesta sessão.</div></article></details>
  <details data-connect-ai-tools><summary>Ferramentas</summary><article class="neo-ux-card" data-ai-tool-results><h3>Disponibilidade desconhecida</h3><p>O catálogo autenticado ainda não está disponível nesta central.</p></article></details>
  <details data-connect-ai-knowledge><summary>Base de conhecimento da IA</summary><div data-knowledge-content></div></details>
  <details data-connect-ai-history><summary>Histórico e recibos</summary><div data-ai-history-results></div><div class="neo-ux-records"><button type="button" data-ux-go="assisted">Recibos de agendamento assistido ›</button><button type="button" data-ux-go="autonomous">Recibos de autorizações autônomas ›</button><button type="button" data-ux-go="management">Recibos de gerenciamento ›</button></div></details>
  <details data-connect-ai-install><summary>Instalação e integrações</summary>
   <label>Cliente<select data-connect-ai-client>${Object.entries(clients).map(([id,client])=>`<option value="${id}">${client.label}</option>`).join('')}</select></label>
   <label>Dispositivo ou superfície<select data-connect-ai-surface><option value="desktop">Desktop</option><option value="web">Web</option><option value="iphone">iPhone</option></select></label>
   <label>Ambiente<select data-connect-ai-environment><option value="test">Teste</option><option value="production"${window.location?.origin==='https://app.neopep.com.br'?' selected':''}>Produção</option></select></label>
   <p data-connect-ai-instructions></p><ol data-connect-ai-install-steps><li>Abra as configurações da plataforma selecionada.</li><li>Adicione um servidor MCP personalizado.</li><li>Informe o endereço do ambiente selecionado.</li><li>Autorize o acesso na sua conta NeoPep.</li></ol><p role="status" data-connect-ai-install-state></p>
   <a class="text-btn" data-connect-ai-guide target="_blank" rel="noopener noreferrer">Abrir instruções oficiais</a>
   <a class="text-btn" href="../assets/connect-ai-mcp-icon.png" download="neopep-connect-ai.png">Baixar ícone PNG do servidor</a>
   <label class="neo-ux-card">Endereço MCP<input data-connect-ai-address readonly></label>
   <button type="button" class="secondary" data-connect-ai-copy>Copiar endereço MCP</button>
   <p role="status" data-connect-ai-copy-status></p>
   <section data-connect-ai-package hidden><h3>Plugin ZIP · 1.0.5</h3><p>${environmentNames[localEnvironment]} · somente leitura · ${localEnvironment==='test'?'candidato, instalação ainda não homologada':'pacote existente preservado'}.</p><a class="secondary" href="../assets/${(packages[localEnvironment]||packages.test).file}" download="${(packages[localEnvironment]||packages.test).file}">Baixar plugin ZIP 1.0.5</a><p><small>SHA-256: ${(packages[localEnvironment]||packages.test).sha}</small></p></section>
   <section data-connect-ai-cloud hidden><h3>Configurar servidor MCP personalizado</h3><p>Nome sugerido: NeoPep Connect AI – Produção ou Teste, conforme o ambiente. Autenticação: OAuth, CIMD quando disponível. Escopo: campaigns:read.</p><p>Abra Plugins pelo navegador, escolha Adicionar servidor MCP personalizado, informe o endereço acima e autorize sua conta administrativa NeoPep. A opção depende do plano e das permissões do workspace.</p><a class="secondary" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">Abrir Plugins do ChatGPT</a><p>Não compartilhe tokens ou senhas. Após o registro, teste em uma nova conversa. Não confunda registro com homologação móvel.</p></section>
   <button type="button" class="secondary" disabled>Verificar conexão</button>
  </details>
  </div>`;
  const modules=[
   ['assisted','Agendamento assistido','calendar','blue'],
   ['autonomous','Agendamento autônomo','clock','purple'],
   ['management','Gerenciamento de campanhas','list','green'],
   ['connections','Conexões e dispositivos','link','blue'],
   ['tools','Ferramentas','tool','purple'],
   ['knowledge','Base de conhecimento da IA','book','green'],
   ['history','Histórico e recibos','receipt','blue'],
   ['install','Instalação e integrações','download','purple']
  ];
  const icons={calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',list:'<path d="M4 6h16M4 12h16M4 18h16"/>',link:'<path d="M9 15l6-6m-7 8-2 2a4 4 0 0 1-6-6l4-4m12-2 2-2a4 4 0 0 1 6 6l-4 4" transform="translate(2 1) scale(.8)"/>',tool:'<path d="M4 6h16v12H4zM8 10l2 2-2 2m5 0h3"/>',book:'<path d="M4 5h7v14H4zm9 0h7v14h-7z"/>',receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6m-6 4h6"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 18v3h16v-3"/>'};
  const home=dialog.querySelector('[data-ai-home]'),grid=home.querySelector('nav'),back=dialog.querySelector('[data-ai-back]');
  const mainTitle=dialog.querySelector('#neoConnectAITitle'), formBack=dialog.querySelector('form[method=dialog]'), refresh=dialog.querySelector('[data-ai-refresh]');
  let returnCard;
  const panels=modules.map(([key,title,symbol,color])=>{
   const panel=dialog.querySelector('[data-connect-ai-'+key+']');
   panel.classList.add('neo-ai-module');panel.hidden=true;
   const heading=document.createElement('h3');heading.textContent=title;heading.tabIndex=-1;
   heading.className='neo-ux-sr';panel.querySelector('summary').after(heading);
   const card=document.createElement('button');card.type='button';card.className='neo-ai-card '+color;
   card.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6">${icons[symbol]}</svg><span>${title}</span>`;
   card.dataset.aiModuleCard=key;
   card.onclick=()=>{
    for(const other of dialog.querySelectorAll('.neo-ai-module')){other.open=false;other.hidden=true;}
    returnCard=card;home.hidden=true;back.hidden=false;formBack.hidden=true;panel.hidden=false;panel.open=true;dialog.scrollTop=0;heading.focus();
    mainTitle.textContent=title;
    const reload=['assisted','autonomous','management','connections','history','tools'].includes(key)?panel.querySelector('button:not([data-ux-go])'):null;
    if(reload)reload.hidden=true;
   refresh.hidden=!reload;refresh.onclick=reload?()=>reload.click():null;
   };
   grid.append(card);return panel;
  });
  const showHome=focus=>{
   for(const panel of panels){panel.open=false;panel.hidden=true;}
   home.hidden=false;back.hidden=true;refresh.hidden=true;formBack.hidden=false;mainTitle.textContent='NeoPep Connect AI';dialog.scrollTop=0;
   if(focus)returnCard?.focus();
  };
  for(const link of dialog.querySelectorAll('[data-ux-go]'))link.onclick=()=>grid.querySelector('[data-ai-module-card='+link.dataset.uxGo+']')?.click();
  back.onclick=()=>showHome(true);
  toolbar.after(dialog);
  mountKnowledge(dialog);
  mountInstaller(dialog);
  const advanced=document.createElement('details'), advancedTitle=document.createElement('summary');
  advancedTitle.textContent='Opções avançadas';advanced.append(advancedTitle);
  const install=dialog.querySelector('[data-connect-ai-install]');
  for(const selector of ['[data-connect-ai-package]','[data-connect-ai-cloud]','a[download]'])advanced.append(install.querySelector(selector));
  install.append(advanced);
  mountConnections(dialog,window.NeoCloud);
  for(const key of ['history','tools']){
   const panel=dialog.querySelector('[data-connect-ai-'+key+']');
   panel.addEventListener('toggle',async function initialize(){
    if(!panel.open)return;
    panel.removeEventListener('toggle',initialize);
    try{
     const module=await import('./connect-ai-indicators.mjs?v=ux03');
     const cloud=window.NeoCloud;
     const active=()=>dialog.isConnected&&dialog.open&&panel.open&&!panel.hidden;
     if(key==='history')module.mountReadHistory(panel,cloud,active);
     else module.mountToolCatalog(panel,cloud,active,cloud?.readConnectAIToolCatalog?.bind(cloud));
     const action=panel.querySelector('button:not([data-ux-go])');
     if(active()&&action){refresh.hidden=false;refresh.onclick=()=>action.click();action.click();}
    }catch{if(key==='history')panel.querySelector('[data-ai-history-results]').textContent='Histórico indisponível.';}
   });
  }
  mountScheduling(dialog,window.NeoCloud);
  mountConsent(dialog,window.NeoCloud);
  trigger.addEventListener('click',()=>{if(!dialog.open)dialog.showModal();});
  dialog.addEventListener('close',()=>{showHome(false);if(trigger.isConnected)trigger.focus({preventScroll:true});});
 }
 return {mount};
})();
