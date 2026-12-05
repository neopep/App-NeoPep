window.NeoAdminConnectAI=(()=>{
 const markup=`<button type="button" class="secondary neo-connect-ai-entry" data-connect-ai-open aria-haspopup="dialog">
 <span aria-hidden="true">✦</span><span><strong>NeoPep Connect AI</strong><small>Integrações, automação e gerenciamento inteligente.</small></span><span aria-hidden="true">›</span>
 </button>`;
 const localEnvironment=window.location?.origin==='https://app.neopep.com.br'?'production':'test';
 const environmentNames={production:'Produção',test:'Teste'};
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
   pack.hidden=!supported;
   instructions.textContent=cloudWeb?'No ChatGPT, adicione um servidor MCP personalizado com OAuth e CIMD, mantendo a conexão existente se já funciona. O ZIP é uma alternativa para Desktop.':mobile&&['chatgpt','codex'].includes(select.value)?'O uso no iPhone ainda não foi homologado.':client.help;
   if(supported&&localEnvironment==='test')instructions.textContent+=' O ZIP de Teste é candidato: instalação por ZIP ainda não homologada.';
   address.value=environment.value==='production'?'https://connect.neopep.com.br/mcp':'https://connect-teste.neopep.com.br/mcp';
   copyStatus.textContent='';
   official.href=cloudWeb||mobile&&['chatgpt','codex'].includes(select.value)?'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt':client.url;
   state.textContent=environmentNames[environment.value]+ ' · Leitura e rascunhos textuais conforme autorização individual. '+(mobile?'Uso móvel não homologado.':environment.value==='test'?'MCP direto consultado com sucesso no ChatGPT.':'MCP direto validado; ZIP 1.0.5 permanece disponível para leitura.');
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
  const list=details.querySelector('ul'),status=details.querySelector('p');
  let busy=false,epoch=0;
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const clientName=row=>row.client_id==='https://chatgpt.com/oauth/client.json'?'ChatGPT':row.client_id==='https://chatgpt.com/oauth/codex/client.json'?'Codex':String(row.label||'Cliente externo');
  const permissions=row=>{
   const scopes=Array.isArray(row.scopes)?row.scopes:[];
   return ['Leitura',...(scopes.includes('campaigns:drafts')?['Rascunhos WhatsApp']:[]),...(scopes.includes('campaigns:media')?['Mídias']:[]),...(scopes.includes('campaigns:app-drafts')?['App e duplicação']:[]),...(scopes.includes('campaigns:manage')?['Gerenciamento']:[]),...(scopes.includes('campaigns:publish')?['Publicação com confirmação']:[]),...(scopes.includes('connect:control')?['Controle Windows']:[])].join(' · ');
  };
  const state=row=>row.revoked_at?'Revogada':Date.parse(row.expires_at)>Date.now()?'Ativa':'Expirada';
  const live=()=>details.isConnected&&details.open;
  const itemFor=(row,primary=false)=>{
   const item=node('li'),heading=node('strong',primary?'Conexão principal de agendamento':clientName(row)+' · '+state(row));
   item.append(heading,node('p',clientName(row)+' · '+String(row.label||'NeoPep Connect AI')),node('small','Criada em '+new Date(row.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · final '+String(row.id).slice(-8)));
   const more=node('details');more.append(node('summary','Permissões e informações'),node('p',permissions(row)),node('p','Validade: '+new Date(row.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})));
   if(state(row)==='Ativa'){
    const button=node('button','Revogar conexão');button.type='button';button.className='secondary';
    button.onclick=()=>{if(window.confirm('Revogar esta conexão? Isso poderá interromper o cliente que a utiliza.'))void refresh(row.id);};more.append(button);
   }
   item.append(more);return item;
  };
  async function refresh(id){
   if(busy||!live())return;busy=true;const token=++epoch;const current=()=>live()&&epoch===token;
   list.replaceChildren();status.textContent='Consultando conexões…';
   try{
    if(id&&!await cloud.connectAIConnections('revoke',id))throw Error();
    const rows=await cloud.connectAIConnections('list');if(!current())return;
    if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'))throw Error('connections_invalid');
    let eligible=[],diagnostic='indisponível';
    const candidates=rows.filter(row=>state(row)==='Ativa'&&row.scopes?.includes('campaigns:publish'));
    if(cloud.assistedScheduleAvailable&&typeof cloud.schedulingDevicesBrowser==='function'&&await cloud.verifyConnectAISchedulingAdmin()){
     const pages=await Promise.all(Array.from({length:Math.ceil(candidates.length/50)},(_,i)=>cloud.connectAISchedulingOptions(candidates.slice(i*50,i*50+50).map(row=>row.id))));
     if(!current())return;
     const options=pages.flatMap(p=>Array.isArray(p?.options)?p.options:[]);
     const ids=new Set(candidates.map(r=>r.id));
     if(pages.every(p=>p?.state==='ok'&&Array.isArray(p.options))&&options.length===candidates.length&&new Set(options.map(o=>o.id)).size===candidates.length&&options.every(o=>ids.has(o.id))){
      diagnostic='ok';
      eligible=candidates.filter(r=>options.some(o=>o.id===r.id&&['eligible','browser_unlinked'].includes(o.state)));
     }
    }
    if(!current())return;
    const primary=diagnostic==='ok'&&eligible.length===1?eligible[0]:null;
    if(primary){
     const item=itemFor(primary,true),body=node('div');body.textContent='Consultando este aparelho…';item.append(body);list.append(item);
     try{
      const {mountSchedulingDevices}=await import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03');
      const callbacks=await cloud.schedulingDevicesBrowser();
      if(current()&&body.isConnected)await mountSchedulingDevices(body,{...callbacks,connectionId:primary.id});
     }catch{if(current()&&body.isConnected)body.textContent='Não foi possível consultar este aparelho. Feche e abra Conexões novamente.';}
     if(!current())return;
    }
    const others=rows.filter(r=>r.id!==primary?.id);
    if(others.length){
     const item=node('li'),history=node('details'),nested=node('ul');
     history.append(node('summary','Outras conexões ('+others.length+')'),node('p','Autorizações adicionais ou anteriores. Não é necessário revogá-las para vincular o aparelho.'),nested);
     for(const row of others)nested.append(itemFor(row));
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
       const {mountAssistedScheduleAdmin}=await import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03-agenda-simple-1');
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
   let epoch=0;
   const load=async()=>{
    const token=++epoch;select.hidden=true;controls.replaceChildren();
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
      const choice=eligible.find(x=>x.id===select.value);controls.replaceChildren();if(!choice)return;
      try{
       const browser=auto?await cloud.autonomousScheduleBrowser():await cloud.campaignManagementV82Browser();
       const module=auto?await import('./autonomous-schedule-admin.mjs?v=stage04-utc-1'):await import('./campaign-management-v82.mjs?v=stage04-server-gate-1');
       if(!current()||select.value!==choice.id)return;
       const mount=auto?module.mountAutonomousScheduleAdmin:module.mountCampaignManagement;
       mount(controls,{...browser,enabled:browser.enabled&&(auto?choice.autonomous===true:true),connectionId:choice.id,allowApp:choice.app});
      }catch{if(current())status.textContent='Não foi possível carregar a modalidade.';}
     };
     if(eligible.length===1){select.value=eligible[0].id;void select.onchange();}
    }catch{if(current())status.textContent=messages.unavailable;}
   };
   refresh.onclick=()=>void load();
   panel.ontoggle=()=>{if(panel.open)void load();else{epoch++;controls.replaceChildren();}};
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
  const section=(name,fill)=>{const d=document.createElement('details');add(d,'summary',name);fill(d);body.append(d);return d;};
  body.replaceChildren();
  add(body,'p','Versão '+source.version+' · referência candidata, somente leitura. Não representa permissões ou ferramentas ativas do servidor.');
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
  section('Identidade visual, exemplos aprovados e histórico',d=>add(d,'p','Edição administrativa, aprovação de exemplos e histórico persistente ainda não habilitados. Nenhuma informação de membros é carregada.'));
 }
 function mount(root){
  const toolbar=root.querySelector('.neo-campaign-toolbar');
  if(!toolbar||root.querySelector('[data-connect-ai-open]'))return;
  toolbar.insertAdjacentHTML('beforebegin',markup);
  const trigger=root.querySelector('[data-connect-ai-open]');
  const dialog=document.createElement('dialog');
  dialog.className='card neo-connect-ai-dialog';
  dialog.setAttribute('aria-labelledby','neoConnectAITitle');
  dialog.innerHTML=`<h2 id="neoConnectAITitle">NeoPep Connect AI</h2>
  <p>Integração externa com as campanhas do NeoPep.</p>
  <p role="status">${environmentNames[localEnvironment]} · Conexão MCP · Leitura e rascunhos textuais mediante disponibilidade e autorização individual.</p>
  <section aria-label="Modalidades de integração"><h3>Conectar diretamente por MCP</h3><p>OAuth com CIMD, no ambiente selecionado. ZIP de Desktop disponível como alternativa. A conexão atual não precisa ser removida.</p></section>
  <section data-connect-ai-consent hidden aria-label="Autorizar integração">
   <h3>Autorizar integração</h3><p data-consent-client></p>
   <p data-consent-scope>Permitir que este cliente consulte campanhas no NeoPep ${window.location?.origin==='https://app.neopep.com.br'?'Produção':'Teste'} com a sua conta?</p>
   <button type="button" class="primary">Autorizar leitura</button><p role="status"></p>
  </section>
  <details data-connect-ai-assisted><summary>Agendamento assistido</summary><p role="status"></p><select aria-label="Conexão do agendamento assistido" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-autonomous><summary>Agendamento autônomo</summary><p role="status"></p><select aria-label="Conexão do agendamento autônomo" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-management><summary>Gerenciamento de campanhas</summary><p role="status"></p><select aria-label="Conexão do gerenciamento" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-autonomous><summary>Agendamento autônomo</summary><p>Agendamento autônomo desabilitado neste aplicativo até a homologação específica.</p></details>
  <details data-connect-ai-connections><summary>Conexões</summary><p role="status">A gestão depende da autorização individual do NeoPep.</p><ul></ul></details>
  <details><summary>Ferramentas</summary><p>A disponibilidade será informada pelo catálogo do servidor conectado.</p></details>
  <details data-connect-ai-knowledge><summary>Base de conhecimento da IA</summary><div data-knowledge-content></div></details>
  <details><summary>Histórico</summary><p>Histórico de operações disponível após a conexão ao servidor.</p></details>
  <details><summary>Instalar integração</summary>
   <label>Cliente<select data-connect-ai-client>${Object.entries(clients).map(([id,client])=>`<option value="${id}">${client.label}</option>`).join('')}</select></label>
   <label>Dispositivo ou superfície<select data-connect-ai-surface><option value="desktop">Desktop</option><option value="web">Web</option><option value="iphone">iPhone</option></select></label>
   <label>Ambiente<select data-connect-ai-environment><option value="test">Teste</option><option value="production"${window.location?.origin==='https://app.neopep.com.br'?' selected':''}>Produção</option></select></label>
   <p data-connect-ai-instructions></p><p role="status" data-connect-ai-install-state></p>
   <a class="text-btn" data-connect-ai-guide target="_blank" rel="noopener noreferrer">Abrir instruções oficiais</a>
   <a class="text-btn" href="../assets/connect-ai-mcp-icon.png" download="neopep-connect-ai.png">Baixar ícone PNG do servidor</a>
   <label>Endereço MCP candidato<input data-connect-ai-address readonly></label>
   <button type="button" class="secondary" data-connect-ai-copy>Copiar endereço MCP</button>
   <p role="status" data-connect-ai-copy-status></p>
   <section data-connect-ai-package hidden><h3>Plugin ZIP · 1.0.5</h3><p>${environmentNames[localEnvironment]} · somente leitura · ${localEnvironment==='test'?'candidato, instalação ainda não homologada':'pacote existente preservado'}.</p><a class="secondary" href="../assets/${packages[localEnvironment].file}" download="${packages[localEnvironment].file}">Baixar plugin ZIP 1.0.5</a><p><small>SHA-256: ${packages[localEnvironment].sha}</small></p></section>
   <section data-connect-ai-cloud hidden><h3>Configurar servidor MCP personalizado</h3><p>Nome sugerido: NeoPep Connect AI – Produção ou Teste, conforme o ambiente. Autenticação: OAuth, CIMD quando disponível. Escopo: campaigns:read.</p><p>Abra Plugins pelo navegador, escolha Adicionar servidor MCP personalizado, informe o endereço acima e autorize sua conta administrativa NeoPep. A opção depende do plano e das permissões do workspace.</p><a class="secondary" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">Abrir Plugins do ChatGPT</a><p>Não compartilhe tokens ou senhas. Após o registro, teste em uma nova conversa. Não confunda registro com homologação móvel.</p></section>
   <button type="button" class="secondary" disabled>Verificar conexão</button>
  </details>
  <h3>Processamento</h3>
  <dl><dt>Cloudflare</dt><dd>Servidor MCP do ambiente selecionado</dd>
  <dt>Vercel</dt><dd>Interface administrativa</dd>
  <dt>NeoPep Connect Windows</dt><dd>Executor existente de campanhas; não é necessário para consulta</dd></dl>
  <form method="dialog"><button type="submit" class="secondary" autofocus>Voltar a Campanhas</button></form>`;
  toolbar.after(dialog);
  mountKnowledge(dialog);
  mountInstaller(dialog);
  mountConnections(dialog,window.NeoCloud);
  mountScheduling(dialog,window.NeoCloud);
  mountConsent(dialog,window.NeoCloud);
  trigger.addEventListener('click',()=>{if(!dialog.open)dialog.showModal();});
  dialog.addEventListener('close',()=>{if(trigger.isConnected)trigger.focus({preventScroll:true});});
 }
 return {mount};
})();
