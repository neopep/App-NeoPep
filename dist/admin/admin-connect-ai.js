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
   state.textContent=environmentNames[environment.value]+ ' · Leitura e rascunhos textuais conforme autorização individual. '+(mobile?'Uso móvel não homologado.':environment.value==='test'?'MCP direto consultado com sucesso no ChatGPT.':'MCP direto validado; ZIP 1.0.5 permanece disponível para leitura.');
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
 const connectionHelp=Object.freeze({
 name:'Nome desta conexão no NeoPep. Use um nome personalizado para distinguir contas e aparelhos. O identificador final identifica o registro OAuth.',
 platform:'Plataforma identificada pelo cliente OAuth, não pelo nome digitado. Clientes ainda não homologados são identificados como externos.',
 account:'Conta NeoPep autenticada. A conta externa do ChatGPT ou Claude não é fornecida pelo OAuth atual; não confunda as duas.',
 device:'Aparelho usado pelo cliente de IA, quando conhecido. O vínculo biométrico é separado; o Connect Windows é o executor compartilhado.',
 status:'Ativa indica que a conexão OAuth não está vencida ou revogada. Não comprova sessão dedicada, biometria ou WhatsApp conectado.',
 permissions:'Permissões concedidas a esta conexão. Para ampliar ou reduzir escopos é necessário um fluxo seguro de consentimento e invalidação de credenciais; não são alteradas por esta tela.',
 authorization:'Autorizações definem campanhas, canais, grupos, prazo e quantidade. Alterações exigem nova confirmação. Revogar impede novos agendamentos, não cancela os existentes.',
 devices:'Consulte ou vincule este aparelho com biometria. O vínculo não autoriza campanhas.',
 operations:'Revise propostas e confirme operações na conexão escolhida. Nenhum envio ocorre somente por abrir esta seção.',
 history:'Consulte recibos e autorizações desta conexão. Um recibo de agendamento não comprova entrega.',
 revoke:'Revogar uma conexão interrompe o acesso daquela integração. Não revoga automaticamente outras conexões nem cancela publicações já agendadas.'
 });
 const connectionPlatform=row=>row.client_id==='https://chatgpt.com/oauth/client.json'?{name:'ChatGPT',mark:'GPT',color:'green'}:row.client_id==='https://chatgpt.com/oauth/codex/client.json'?{name:'Codex',mark:'⌘',color:'blue'}:{name:'Cliente externo',mark:'↗',color:'purple'};
 function helpLabel(label,key){
  const wrapper=document.createElement('span'),button=document.createElement('button'),tip=document.createElement('span');
  wrapper.className='neo-ai-help-wrap';button.className='neo-ai-help secondary';button.type='button';button.textContent='ⓘ';button.setAttribute('aria-label','Sobre '+label);button.setAttribute('aria-expanded','false');
  tip.className='neo-ai-help-text';tip.hidden=true;tip.textContent=connectionHelp[key]||'Consulte os dados e instruções desta seção.';
  button.onclick=()=>{tip.hidden=!tip.hidden;button.setAttribute('aria-expanded',String(!tip.hidden));};
  const title=document.createElement('span');title.textContent=label;wrapper.append(title,button,tip);return wrapper;
 }
 // Read-only notification inbox. No grant creation, arming or confirmation occurs here.
 const notificationId=x=>typeof x==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
 // One active request, no hidden-screen reads, and bounded retry after failures.
 function createNoticePoll({active,visible,refresh,delay=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),interval=120000,maxInterval=480000}){
  let timer=null,busy=false,stopped=false,failures=0;
  const clear=()=>{if(timer!==null){cancel(timer);timer=null;}};
  const stop=()=>{stopped=true;clear();};
  const schedule=()=>{clear();if(stopped||!active()){stop();return;}if(!visible())return;timer=delay(()=>{timer=null;void tick();},Math.min(maxInterval,interval*2**failures));};
  async function tick(){
   clear();
   if(stopped||!active()){stop();return;}
   if(!visible()||busy)return;
   busy=true;
   try{await refresh(()=>!stopped&&active()&&visible());failures=0;}
   catch{failures=Math.min(8,failures+1);}
   finally{busy=false;schedule();}
  }
  return {start:()=>void tick(),visibilityChanged(){if(!active()){stop();return;}if(!visible()){clear();return;}if(!busy&&timer===null)schedule();},stop};
 }
 async function collectPendingAssisted(cloud,visible=()=>true){
  const owner=cloud?.user?.id;
  const current=()=>Boolean(visible()&&owner&&cloud.user?.id===owner);
  if(!current()||!cloud.connectAIAvailable||!await cloud.verifyConnectAISchedulingAdmin()||!current())return [];
  const rows=(await cloud.connectAIConnections('list')).filter(r=>notificationId(r.id)&&!r.revoked_at&&Date.parse(r.expires_at)>Date.now()&&r.scopes?.includes('campaigns:publish'));
  if(!current()||!rows.length)return [];
  const ids=new Set(rows.map(r=>r.id));
  const options=[];
  for(let i=0;i<rows.length;i+=50){
   const page=await cloud.connectAISchedulingOptions(rows.slice(i,i+50).map(r=>r.id));
   if(!current()||page?.state!=='ok'||!Array.isArray(page.options))return [];
   options.push(...page.options);
  }
  if(options.length!==ids.size||new Set(options.map(o=>o.id)).size!==ids.size||options.some(o=>!ids.has(o.id)))return [];
  const browser=await cloud.assistedScheduleBrowser();
  if(!current()||!browser.enabled||typeof browser.rpc!=='function')return [];
  const notices=[],seen=new Set();
  for(const option of options.filter(o=>o.state==='eligible'&&o.assisted===true)){
   if(!current())return [];
   const {data:grants,error}=await browser.rpc('neo_campaign_assisted_native_v1',{p_phase:'list',p_data:{connection_id:option.id}});
   if(error||!Array.isArray(grants))continue;
   for(const g of grants.filter(g=>notificationId(g.id)&&!g.revoked_at&&Date.parse(g.expires_at)>Date.now())){
    if(!current())return [];
    const {data,error}=await browser.rpc('neo_campaign_assisted_requests_v82',{p_connection:option.id,p_grant:g.id,p_after:null,p_limit:20});
    if(error||data?.state!=='ok'||data.channel!==g.channel||!Array.isArray(data.items))continue;
    for(const item of data.items){
     const key=option.id+':'+g.id+':'+item?.request_id;
     if(item?.state!=='pending'||!notificationId(item.request_id)||typeof item.title!=='string'||seen.has(key))continue;
     seen.add(key);notices.push({owner,connectionId:option.id,grantId:g.id,requestId:item.request_id,title:item.title});
    }
   }
  }
  return current()?notices:[];
 }
 async function collectPendingCollective(cloud,visible=()=>true){
  const m=await import('./collective-notices.mjs?v=general-1-single-1-target-1');return m.collectPendingManagementNotices(cloud,visible);
 }
 // Presentation only: never infer permissions or revoke from ranking.
 function prioritizeConnectionCards(rows,publicationReady,continuity){
  const weight=r=>[publicationReady(r)?1:0,Number(continuity.get(r.id)?.stored_autonomous_grants||0),Number(continuity.get(r.id)?.pending_stored_tickets||0)];
  return [...rows].sort((a,b)=>{const x=weight(a),y=weight(b);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return y[i]-x[i];return String(b.created_at||'').localeCompare(String(a.created_at||''))||String(a.id).localeCompare(String(b.id));});
 }
 function mountConnections(dialog,cloud,loaders={
 devices:()=>import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03'),
 assisted:()=>import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03-agenda-simple-1-ux02'),
 autonomous:()=>import('./autonomous-schedule-admin.mjs?v=stage04-replacement-v1-unified-1-media-1-composition-1-groups-1-albums-1'),
 management:()=>import('./campaign-management-v82.mjs?v=stage04-server-gate-1-face-id-ux02-agenda-review-1-content-edit-1-rich-1-direct-1-composition-1')
 }){
  if(!cloud?.connectAIAvailable)return;
  const details=dialog.querySelector('[data-connect-ai-connections]');
  const list=details.querySelector('ul'),status=details.querySelector('p');list.className='neo-ux-records';
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const action=(label,fn)=>{const b=node('button',label);b.type='button';b.className='secondary';b.onclick=fn;return b;};
  const windows=details.querySelector('[data-connect-windows-health]');
  async function refreshWindows(current,owner){
   if(!windows||!current())return;
   const message=windows.querySelector('p'),records=windows.querySelector('div');records.replaceChildren();message.textContent='Consultando conexão do WhatsApp…';
   try{
    if(typeof cloud.connectWaConnections!=='function'||!await cloud.verifyConnectAISchedulingAdmin()||!current()||owner!==cloud.user?.id)throw Error('windows_unavailable');
    const rows=await cloud.connectWaConnections();
    if(!current()||owner!==cloud.user?.id)return;
    if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.label!=='string'||typeof r.status!=='string'))throw Error('windows_invalid');
    const labels={connected:'Conectado',stale:'Sem comunicação recente',disconnected:'Desconectado',connecting:'Conectando',pairing:'Aguardando vínculo'};
    for(const row of rows){const card=node('div');card.append(node('strong',row.label),node('p',labels[row.status]||'Estado: '+row.status));if(Number.isSafeInteger(row.group_count))card.append(node('small',row.group_count+' grupo(s)'));if(Number.isFinite(Date.parse(row.last_synced_at)))card.append(node('small','Última sincronização: '+new Date(row.last_synced_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})));records.append(card);}
    message.textContent=rows.length?'Estado consultado no servidor.':'Nenhuma conexão WhatsApp autorizada encontrada.';
   }catch{if(current()&&owner===cloud.user?.id){records.replaceChildren();message.textContent='Não foi possível consultar agora. Isso não indica desconexão.';}}
  }
  const mainTitle=dialog.querySelector('#neoConnectAITitle');
  const reload=action('Atualizar conexões',()=>void refresh());reload.hidden=true;reload.dataset.connectionReload='true';details.append(reload);
  const add=action('＋ Adicionar conexão',()=>dialog.querySelector('[data-ai-module-card="install"]')?.click());add.className='primary';
  const search=node('input');search.type='search';search.placeholder='Buscar por nome, plataforma ou final do ID';search.setAttribute('aria-label','Buscar conexão');
  const filter=node('select');filter.setAttribute('aria-label','Situação da conexão');
  for(const [v,label] of [['active','OAuth vigente'],['ready','Operacionais'],['attention','Precisam de atenção'],['all','Todas'],['inactive','Inativas']]){const o=node('option',label);o.value=v;filter.append(o);}filter.value='active';
  const toolbar=node('div');toolbar.className='neo-ai-connection-toolbar';toolbar.append(search,filter,add);list.before(toolbar);
  const detail=node('section');detail.hidden=true;detail.className='neo-ai-connection-detail';list.after(detail);
  let rows=[],options=new Map(),profiles=new Map(),continuity=new Map(),profileReady=false,selected=null,epoch=0,selection=0,dispose=null,busy=false,account=null,pendingNavigation=null;
  const live=()=>details.isConnected&&details.open&&dialog.hasAttribute('open');
  const state=row=>row.revoked_at?'Revogada':Date.parse(row.expires_at)>Date.now()?'Ativa':'Expirada';
  const sessionLabels={inactive:'Inativa',unavailable:'Indisponível',legacy_access_valid:'Acesso temporário válido',rotation_unconfirmed:'Renovação não confirmada',renewal_needed:'Precisa de renovação',access_valid:'Acesso válido'};
  const usableSession=row=>!continuity.has(row.id)||['access_valid','legacy_access_valid'].includes(continuity.get(row.id).session_state);
  const operational=row=>state(row)==='Ativa'&&usableSession(row)&&(!row.scopes?.includes('campaigns:publish')||options.get(row.id)?.state==='eligible');
  const attention=row=>state(row)==='Ativa'&&!operational(row);
  const scopeLabels=[['campaigns:read','Consultar campanhas'],['campaigns:drafts','Criar e editar rascunhos'],['campaigns:media','Transferir mídias'],['campaigns:app-drafts','Campanhas App e duplicação'],['campaigns:manage','Gerenciar campanhas'],['campaigns:publish','Publicar e agendar'],['connect:control','Controlar Connect Windows']];
  const name=row=>String(profiles.get(row.id)?.display_name||row.label||connectionPlatform(row).name);
  const reset=()=>{selection++;dispose?.();dispose=null;detail.replaceChildren();};
  const back=()=>{reset();selected=null;detail.hidden=true;toolbar.hidden=false;list.hidden=false;mainTitle.textContent='Minhas conexões';render();};
  const identity=(row,full=false)=>{
   const card=node('article');card.className='neo-ux-card neo-ai-identity';
   const header=node('div');header.className='neo-ai-identity-header';
   const p=connectionPlatform(row),mark=node('span',p.mark);mark.className='neo-ai-client-mark '+p.color;mark.setAttribute('aria-label',p.name);
   const heading=node('div');heading.append(node('strong',name(row)),node('small',p.name+' · '+(state(row)==='Ativa'?(operational(row)?'Operacional':'OAuth vigente · requer atenção'):state(row))+' · final '+row.id.slice(-8)));header.append(mark,heading);
   card.append(header);
   const fact=(label,key,value)=>{const line=node('div');line.className='neo-ai-identity-fact';line.append(helpLabel(label,key),node('small',value));card.append(line);};
   fact('Conta NeoPep','account',cloud.user?.email||'Não informada');
   const profile=profiles.get(row.id);
   if(!full){
    card.classList.add('neo-ai-identity-compact');
    const description=node('small',[profile?.account_alias?'Conta externa: '+profile.account_alias:'',profile?.device_alias?'Dispositivo: '+profile.device_alias:''].filter(Boolean).join(' · ')||'Conta externa e aparelho: não informados');
    description.className='neo-ai-compact-description';card.append(description);
    const badges=node('div');badges.className='neo-ai-compact-badges';
    if(options.get(row.id)?.state==='eligible'&&operational(row)){const b=node('span','Publicação elegível');b.className='neo-ai-compact-ready';badges.append(b);}
    const c=continuity.get(row.id);
    if(c?.stored_autonomous_grants)badges.append(node('span',c.stored_autonomous_grants+' autorização(ões) registrada(s)'));
    if(c?.pending_stored_tickets)badges.append(node('span',c.pending_stored_tickets+' ticket(s) pendente(s)'));
    if(badges.children.length)card.append(badges);
    return card;
   }
   fact('Conta externa','account',profile?.account_alias?profile.account_alias+' · informada por você':'Não informada pelo cliente');
   fact('Dispositivo do cliente','device',profile?.device_alias?profile.device_alias+' · informado por você':'Não informado pelo cliente');
   const o=options.get(row.id);
   fact('Sessão de agendamento','devices',!row.scopes?.includes('campaigns:publish')?'Sem permissão de publicação':o?.state==='eligible'?'Elegível neste aparelho':o?.state==='browser_unlinked'?'Este aparelho não vinculado':o?.state==='dedicated_unavailable'?'Sessão dedicada indisponível':o?.state==='disabled'?'Modalidade desabilitada':'Não confirmado');
   const continuityRow=continuity.get(row.id);
   if(continuityRow){fact('Sessão dedicada','devices',sessionLabels[continuityRow.session_state]);fact('Autorizações autônomas registradas','authorization',String(continuityRow.stored_autonomous_grants));fact('Tickets armazenados sem publicação','operations',String(continuityRow.pending_stored_tickets));}
   if(full){fact('Identificação','name',row.id.slice(-8));fact('Validade OAuth','status',new Date(row.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}));}
   return card;
  };
  function render(){
   if(!live()||selected)return;
   const q=search.value.trim().toLocaleLowerCase('pt-BR');
   const shown=rows.filter(r=>(filter.value==='all'||(filter.value==='ready'?operational(r):filter.value==='attention'?attention(r):filter.value==='active'?(state(r)==='Ativa'):(state(r)!=='Ativa')))&&[name(r),connectionPlatform(r).name,r.id,profiles.get(r.id)?.account_alias,profiles.get(r.id)?.device_alias].join(' ').toLocaleLowerCase('pt-BR').includes(q));
   const publicationReady=row=>operational(row)&&row.scopes?.includes('campaigns:publish')&&options.get(row.id)?.state==='eligible';
   const ordered=prioritizeConnectionCards(shown,publicationReady,continuity);
   const card=row=>{
    const item=node('li');item.className='neo-ai-compact-row';
    item.append(identity(row),action('Gerenciar conexão',()=>void openConnection(row.id)));return item;
   };
   list.replaceChildren();
   if(filter.value==='active'&&!q){
    const featured=ordered.filter(publicationReady),others=ordered.filter(row=>!publicationReady(row));
    if(featured.length){
     const label=node('li','Conexões elegíveis para publicação neste aparelho');label.className='neo-ai-list-heading';list.append(label,...featured.map(card));
     if(others.length){
      const group=node('li'),fold=node('details'),summary=node('summary','Outras conexões OAuth vigentes ('+others.length+')'),nested=node('ul');
      fold.className='neo-ai-other-connections';nested.className='neo-ux-records';nested.append(...others.map(card));fold.append(summary,nested);group.append(fold);list.append(group);
     }
    }else list.append(...ordered.map(card));
   }else list.append(...ordered.map(card));
   if(!shown.length)list.append(node('li',filter.value==='ready'?'Nenhuma conexão operacional neste filtro. Veja Precisam de atenção ou Todas.':'Nenhuma conexão encontrada.'));
  }
  search.oninput=filter.onchange=render;
  async function openConnection(id,initialProposal=null){
   const row=rows.find(r=>r.id===id);if(!row||!live()||account!==cloud.user?.id)return;
   reset();selected=id;toolbar.hidden=true;list.hidden=true;detail.hidden=false;mainTitle.textContent='Gerenciar conexão';
   detail.append(action('‹ Minhas conexões',back),identity(row,true));
   const nav=node('nav');nav.className='neo-ai-connection-nav';nav.setAttribute('aria-label','Gerenciar conexão');
   const body=node('div');body.className='neo-ai-connection-body';
   detail.append(nav,body);
   const tabs=[['overview','Visão geral','name','▦'],['permissions','Permissões','permissions','⛨'],['authorization','Autorizações','authorization','◉'],['devices','Dispositivos','devices','▯'],['operations','Operações','operations','☷'],['history','Histórico','history','◷']];
   const controls=new Map();
   for(const [key,label,,symbol] of tabs){const b=action(label,()=>void section(key));const mark=node('span',symbol);mark.className='neo-ai-tab-mark';mark.setAttribute('aria-hidden','true');b.prepend(mark);b.setAttribute('aria-label',label);b.setAttribute('aria-pressed','false');controls.set(key,b);nav.append(b);}
   let localDispose=null,tabEpoch=0;dispose=()=>{tabEpoch++;localDispose?.();localDispose=null;};
   const parent=selection;
   async function section(key){
    localDispose?.();localDispose=null;const version=++tabEpoch;body.replaceChildren();const target=node('div');body.append(target);
    const active=()=>live()&&selected===id&&selection===parent&&version===tabEpoch&&target.isConnected&&account===cloud.user?.id;
    for(const [k,b] of controls)b.setAttribute('aria-pressed',String(k===key));
    const tab=tabs.find(t=>t[0]===key);const h=node('h3');h.append(helpLabel(tab[1],tab[2]));target.append(h);
    if(key==='overview'){target.append(node('p','Gerencie somente esta conexão. Os apelidos da conta e do aparelho não comprovam a identidade OAuth.'));
     if(attention(row)){const warning=node('div');warning.className='neo-ux-card';warning.append(node('strong','Conexão requer atenção'),node('p',(options.get(id)?.state==='dedicated_unavailable'||continuity.get(id)?.session_state==='renewal_needed'||continuity.get(id)?.session_state==='rotation_unconfirmed')?'A validade OAuth e a sessão dedicada são independentes. A autorização permanente pode continuar registrada, mas não pode ser usada enquanto a sessão estiver indisponível.':'Confira a elegibilidade e o vínculo deste aparelho antes de autorizar novas operações.'),node('p','Não revogue nem crie outra conexão apenas para tentar recuperar permissões. Autorizações e arquivos não são transferidos automaticamente.'),action('Ver dispositivos',()=>void section('devices')));if(continuity.get(id)?.session_state==='renewal_needed'&&typeof cloud.recoverConnectAIConnection==='function'){
      const msg=node('p');msg.setAttribute('role','status');const recover=action('Renovar sessão existente',async()=>{
       if(!active()||recover.disabled||!window.confirm('Renovar apenas esta conexão, mantendo suas autorizações e arquivos vinculados?'))return;
       recover.disabled=true;msg.textContent='Renovando a sessão existente…';
       try{const receipt=await cloud.recoverConnectAIConnection(id);if(!active())return;if(receipt?.state!=='renewed'||receipt.connectionId!==id)throw Error('recovery_receipt');msg.textContent='Sessão renovada. Atualize as conexões para conferir o estado.';recover.textContent='Sessão renovada';}
       catch{if(active())msg.textContent='Não foi possível renovar. Confira o vínculo do dispositivo antes de tentar novamente.';}
       finally{if(active()&&recover.textContent!=='Sessão renovada')recover.disabled=false;}
      });
      warning.append(recover,msg);
     }target.append(warning);}
     if(profileReady&&state(row)==='Ativa'){
      const p=profiles.get(id),editor=node('div');editor.className='neo-ux-card';editor.hidden=true;const message=node('p');message.setAttribute('role','status');
      const inputs=[['Nome da conexão','name',p?.display_name||name(row),80],['Conta externa (apelido ou e-mail)','account',p?.account_alias||'',120],['Dispositivo do cliente','device',p?.device_alias||'',80]].map(([label,key,value,max])=>{
       const field=node('div'),input=node('input');input.type='text';input.value=value;input.maxLength=max;input.setAttribute('aria-label',label);field.append(helpLabel(label,key),input);editor.append(field);return input;
      });
      const save=action('Salvar identificação',async()=>{
       if(!active()||save.disabled)return;save.disabled=true;
       try{
        const value=await cloud.connectAIConnectionProfile('save',id,{display_name:inputs[0].value.trim(),account_alias:inputs[1].value.trim(),device_alias:inputs[2].value.trim(),revision:p?.revision||0});
        if(!active())return;if(value?.contract!=='connection_display_profile_v1'||value.profile?.connection_id!==id)throw Error('profile_receipt');
        profiles.set(id,value.profile);await openConnection(id);
       }catch{if(active())message.textContent='Não foi possível salvar. Atualize a conexão e tente novamente.';}finally{save.disabled=false;}
      });
      editor.append(node('p','Não informe senhas, códigos ou tokens.'),save,message);
      target.append(action('Editar identificação',()=>{editor.hidden=!editor.hidden;if(!editor.hidden)inputs[0].focus();}),editor);
     }else if(state(row)==='Ativa')target.append(node('p','Edição da identificação ainda indisponível no servidor.'));
     if(state(row)==='Ativa'){const b=action('Revogar conexão',()=>{if(active()&&window.confirm('Revogar somente esta conexão?'))void refresh(id);});target.append(helpLabel('Revogação','revoke'),b);}return;}
    if(key==='permissions'){for(const [scope,label] of scopeLabels){const p=node('p');p.append(helpLabel(label,'permissions'),node('small',row.scopes?.includes(scope)?' · Concedida':' · Não concedida'));target.append(p);}target.append(node('p','Edição de permissões: requer evolução do consentimento OAuth; não disponível nesta candidata.'));return;}
    if(state(row)!=='Ativa'){target.append(node('p','Conexão inativa. Nenhuma alteração operacional disponível.'));return;}
    if(key==='history'){target.append(node('p','Os recibos individuais estão nas autorizações e operações desta conexão.'),action('Autorizações e recibos',()=>void section('authorization')),action('Operações e recibos',()=>void section('operations')));return;}
    const mountRoot=node('div');target.append(mountRoot);mountRoot.textContent='Verificando disponibilidade…';
    try{
     if(!await cloud.verifyConnectAISchedulingAdmin()){if(active())mountRoot.textContent='Acesso administrativo necessário.';return;}if(!active())return;
     if(key==='devices'){
      const [m,callbacks]=await Promise.all([loaders.devices(),cloud.schedulingDevicesBrowser()]);
      if(active())await m.mountSchedulingDevices(mountRoot,{...callbacks,connectionId:id});return;
     }
     const result=await cloud.connectAISchedulingOptions([id]);
     if(!active())return;
     const choice=result?.state==='ok'&&result.options?.length===1&&result.options[0].id===id?result.options[0]:null;
     if(choice?.state!=='eligible'){mountRoot.textContent='Conexão sem sessão dedicada elegível neste aparelho. Consulte Dispositivos.';return;}
     if(key==='authorization'){
      const sub=node('div'),mode=node('div');mode.className='neo-ux-choices';mountRoot.replaceChildren(mode,sub);
      let modeEpoch=0;let subDispose=null;localDispose=()=>{modeEpoch++;subDispose?.();subDispose=null;sub.replaceChildren();};
      const load=async auto=>{
       subDispose?.();subDispose=null;const n=++modeEpoch;sub.replaceChildren();const root=node('div');sub.append(root);root.textContent='Consultando…';
       const valid=()=>active()&&modeEpoch===n&&root.isConnected;
       try{
        if(auto){const [browser,m]=await Promise.all([cloud.autonomousScheduleBrowser(),loaders.autonomous()]);if(!valid())return;const bio=await cloud.stage04Biometric(id,'autonomous_grant',valid).catch(()=>null);if(valid()){root.replaceChildren();subDispose=m.mountAutonomousScheduleAdmin(root,{...browser,biometric:bio,connectionId:id,enabled:browser.enabled&&choice.autonomous===true,allowApp:choice.app,allowFutureCampaigns:true});}}
        else{const [browser,m]=await Promise.all([cloud.assistedScheduleBrowser(),loaders.assisted()]);if(valid()){root.replaceChildren();subDispose=m.mountAssistedScheduleAdmin(root,{...browser,connectionId:id,allowApp:choice.app,enabled:browser.enabled&&choice.assisted===true,initialProposal});initialProposal=null;}}
       }catch{if(valid())root.textContent='Modalidade indisponível nesta conexão.';}
      };
      mode.append(action('Autônomo',()=>void load(true)),action('Assistido',()=>void load(false)));await load(!initialProposal);return;
     }
     const [browser,m]=await Promise.all([cloud.campaignManagementV82Browser(),loaders.management()]);
     if(!active())return;const bio=await cloud.stage04Biometric(id,'management_confirmation',active).catch(()=>null);if(active()){
      mountRoot.replaceChildren();const single=node('div'),batch=node('div');mountRoot.append(batch,single);
      const disposeSingle=m.mountCampaignManagement(single,{...browser,biometric:bio,connectionId:id,enabled:browser.enabled,allowApp:choice.app,initialProposalId:initialProposal?.kind==='management_single'?initialProposal.proposalId:null});
      let disposeBatch=null;localDispose=()=>{disposeBatch?.();disposeSingle?.();};
      if(browser.enabled&&typeof cloud.campaignManagementBatchBrowser==='function'){
       const batchLive=()=>active()&&batch.isConnected;
       try{
        const [module,call,batchBio]=await Promise.all([
         import('./batch-management-browser.mjs?v=management-batch-v3-1'),
         cloud.campaignManagementBatchBrowser(id,batchLive),
         cloud.stage04Biometric(id,'management_batch_confirmation',batchLive)
        ]);
        if(batchLive())disposeBatch=module.mountBatchManagement(batch,{connectionId:id,call,biometric:batchBio,current:batchLive,initialBatchId:initialProposal?.kind==='management_batch'?initialProposal.batchId:null});
       }catch{if(batchLive())batch.textContent='Aprovações coletivas indisponíveis. A gestão individual continua disponível.';}
      }
     }
    }catch{if(active())mountRoot.textContent='Não foi possível consultar esta conexão. Atualize e tente novamente.';}
   }
   await section(['management_batch','management_single'].includes(initialProposal?.kind)?'operations':initialProposal?'authorization':'overview');
  }
  async function refresh(revokeId){
   if(busy||!live())return;busy=true;const token=++epoch;const current=()=>live()&&epoch===token;
   status.textContent='Consultando conexões…';
   try{
    if(revokeId&&account!==cloud.user?.id)throw Error('account_changed');
    const owner=cloud.user?.id;if(!owner)throw Error('account_required');
    if(revokeId){if(!rows.some(r=>r.id===revokeId)||selected!==revokeId)throw Error('selection_changed');if(!await cloud.connectAIConnections('revoke',revokeId))throw Error('revoke_failed');}
    const next=await cloud.connectAIConnections('list');if(!current())return;
    if(!Array.isArray(next)||next.some(r=>!r||typeof r.id!=='string')||new Set(next.map(r=>r.id)).size!==next.length)throw Error('connections_invalid');
    if(owner!==cloud.user?.id)throw Error('account_changed');account=owner;void refreshWindows(current,owner);rows=next;options=new Map();profiles=new Map();continuity=new Map();profileReady=false;
    if(typeof cloud.connectAIConnectionProfile==='function'){
     try{const p=await cloud.connectAIConnectionProfile('list');if(!current()||owner!==cloud.user?.id)return;
      const ids=new Set(rows.map(r=>r.id));if(p?.contract==='connection_display_profile_v1'&&Array.isArray(p.profiles)&&p.profiles.every(x=>ids.has(x.connection_id)&&typeof x.display_name==='string'&&Number.isInteger(x.revision))&&new Set(p.profiles.map(x=>x.connection_id)).size===p.profiles.length){profiles=new Map(p.profiles.map(x=>[x.connection_id,x]));profileReady=true;}
      if(p?.continuity_contract==='connection_continuity_v1'&&Array.isArray(p.continuity)&&p.continuity.length===ids.size&&new Set(p.continuity.map(x=>x?.connection_id)).size===ids.size&&p.continuity.every(x=>x&&ids.has(x.connection_id)&&['valid','expired','revoked'].includes(x.oauth_state)&&Object.hasOwn(sessionLabels,x.session_state)&&Number.isSafeInteger(x.stored_autonomous_grants)&&x.stored_autonomous_grants>=0&&Number.isSafeInteger(x.pending_stored_tickets)&&x.pending_stored_tickets>=0))continuity=new Map(p.continuity.map(x=>[x.connection_id,x]));
     }catch{/* Older server: retain verified identity and existing controls. */}
    }
    const candidates=rows.filter(r=>state(r)==='Ativa'&&r.scopes?.includes('campaigns:publish'));
    try{if(candidates.length&&await cloud.verifyConnectAISchedulingAdmin()){
     const pages=await Promise.all(Array.from({length:Math.ceil(candidates.length/50)},(_,i)=>cloud.connectAISchedulingOptions(candidates.slice(i*50,i*50+50).map(r=>r.id))));
     if(!current())return;const ids=new Set(candidates.map(r=>r.id)),all=pages.flatMap(p=>p?.options||[]);
     if(pages.every(p=>p?.state==='ok'&&Array.isArray(p.options))&&all.length===ids.size&&new Set(all.map(o=>o.id)).size===ids.size&&all.every(o=>ids.has(o.id)))options=new Map(all.map(o=>[o.id,o]));
    }}catch{}
    if(!current())return;if(owner!==cloud.user?.id)throw Error('account_changed');status.textContent=rows.filter(operational).length+' operacionais · '+rows.filter(attention).length+' precisam de atenção · '+rows.filter(r=>state(r)!=='Ativa').length+' inativas. As conexões e autorizações permanecem independentes.';back();const notice=pendingNavigation;pendingNavigation=null;if(notice?.owner===account&&rows.some(r=>r.id===notice.connectionId&&state(r)==='Ativa'))await openConnection(notice.connectionId,notice);
   }catch{if(current()){status.textContent='Não foi possível atualizar conexões. Nenhuma nova alteração será iniciada.';rows=[];options=new Map();continuity=new Map();back();}}
   finally{busy=false;if(live()&&(token!==epoch||pendingNavigation?.owner===cloud.user?.id))void refresh();}
  }
  details.addEventListener('toggle',()=>{if(details.open){if(!selected&&!busy)void refresh();}else{pendingNavigation=null;epoch++;if(windows){windows.querySelector('div').replaceChildren();windows.querySelector('p').textContent='Consultando conexão do WhatsApp…';}reset();selected=null;rows=[];account=null;options.clear();profiles.clear();continuity.clear();profileReady=false;list.replaceChildren();detail.hidden=true;toolbar.hidden=false;list.hidden=false;}});
  return {openPending(notice){if(!live()||notice?.owner!==cloud.user?.id||!(notice.kind==='management_batch'?[notice.connectionId,notice.batchId]:notice.kind==='management_single'?[notice.connectionId,notice.proposalId]:[notice.connectionId,notice.grantId,notice.requestId]).every(notificationId))return;pendingNavigation=notice;void refresh();}};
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
       const module=auto?await import('./autonomous-schedule-admin.mjs?v=stage04-replacement-v1-unified-1-media-1-composition-1-groups-1-albums-1'):await import('./campaign-management-v82.mjs?v=stage04-server-gate-1-face-id-ux02-agenda-review-1-content-edit-1-rich-1-direct-1-composition-1');
       if(!current()||selection!==selectionEpoch||select.value!==choice.id)return;
       const mount=auto?module.mountAutonomousScheduleAdmin:module.mountCampaignManagement;
       const active=()=>current()&&selection===selectionEpoch&&select.value===choice.id;
       const biometric=typeof cloud.stage04Biometric==='function'
        ?await cloud.stage04Biometric(choice.id,auto?'autonomous_grant':'management_confirmation',active).catch(()=>null):null;
       if(!active())return;
       dispose=mount(controls,{...browser,biometric,enabled:browser.enabled&&(auto?choice.autonomous===true:true),connectionId:choice.id,allowApp:choice.app,allowFutureCampaigns:auto});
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
  let reuseController, reuseEpoch=0,reuseSelect,reuseButton;
  const newConnectionChoice='__new_connection__';
  let connectionChoiceRequired=false;
  if(localEnvironment==='production'&&critical&&current.searchParams.get('connectAiReuse')==='1'&&!approve.disabled&&typeof cloud.prepareConnectAIOAuthReuse==='function'){
   const area=document.createElement('section');area.className='neo-ux-card';
   connectionChoiceRequired=true;approve.disabled=true;if(choice)choice.disabled=true;
   const heading=document.createElement('strong');heading.textContent='Escolha como conectar';
   const explanation=document.createElement('p');explanation.textContent='Reutilizar uma conexão ativa preserva suas autorizações, arquivos e histórico. Criar outra conexão não transfere autorizações. Após confirmar a reutilização com Face ID, os tokens de renovação anteriores dessa conexão deixam de funcionar.';
   reuseSelect=document.createElement('select');reuseSelect.setAttribute('aria-label','Conexão existente');
   const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Selecione uma opção';reuseSelect.append(placeholder);reuseSelect.disabled=true;
   reuseButton=document.createElement('button');reuseButton.type='button';reuseButton.disabled=true;reuseButton.textContent='Confirmar com Face ID';
   const feedback=document.createElement('p');feedback.setAttribute('role','status');
   area.append(heading,explanation,reuseSelect,reuseButton,feedback);approve.before(area);
   const owner=cloud.user?.id;
   const live=epoch=>!closed&&cloud.user?.id===owner&&!!owner&&reuseEpoch===epoch&&Date.now()<Number(expires);
   void(async()=>{
    try{const rows=await cloud.connectAIConnections('list');if(!live(0))return;
     if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'))throw Error('connections_invalid');
     let profiles=new Map(),continuity=new Map();
     if(typeof cloud.connectAIConnectionProfile==='function'){
      try{const p=await cloud.connectAIConnectionProfile('list');if(!live(0))return;
       if(p?.contract==='connection_display_profile_v1'&&Array.isArray(p.profiles))profiles=new Map(p.profiles.map(x=>[x.connection_id,x]));
       if(p?.continuity_contract==='connection_continuity_v1'&&Array.isArray(p.continuity))continuity=new Map(p.continuity.map(x=>[x.connection_id,x]));
      }catch{/* Labels are advisory only; the server still verifies reuse. */}
     }
     if(!live(0))return;
     const matches=rows.filter(r=>r.client_id===params.get('client_id')&&r.scopes?.join(' ')===scope);
     const valid=matches.filter(r=>!r.revoked_at&&Date.parse(r.expires_at)>Date.now()&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.id));
     const priority=r=>Number(continuity.get(r.id)?.stored_autonomous_grants)||0;
     valid.sort((a,b)=>priority(b)-priority(a)||Date.parse(b.created_at)-Date.parse(a.created_at));
     for(const r of valid){
      const opt=document.createElement('option');opt.value=r.id;
      const p=profiles.get(r.id);const label=p?.display_name||r.label||'Conexão';
      opt.textContent=label+(p?.account_alias?' · '+p.account_alias:'')+' · final '+r.id.slice(-8)+(priority(r)>0?' · autorizações registradas':'');
      reuseSelect.append(opt);
     }
     const create=document.createElement('option');create.value=newConnectionChoice;create.textContent='Criar nova conexão (sem transferir autorizações)';reuseSelect.append(create);
     reuseSelect.disabled=false;
     const revoked=matches.filter(r=>r.revoked_at&&priority(r)>0).length;
     feedback.textContent=(valid.length?'Selecione uma conexão existente para preservar permissões, ou escolha criar outra explicitamente.':'Nenhuma conexão ativa compatível. Se precisar conectar, escolha criar nova conexão.')+(revoked?' Há conexão revogada com autorização registrada; ela não pode ser reutilizada.':'');
    }catch{if(live(0))feedback.textContent='Não foi possível consultar conexões existentes. Reinicie a autorização antes de criar outra.';}
   })();
   reuseSelect.addEventListener('change',async()=>{
    const epoch=++reuseEpoch;reuseController?.cancel();reuseController=null;reuseButton.disabled=true;
    const creating=reuseSelect.value===newConnectionChoice;
    approve.disabled=!creating;if(choice){choice.disabled=!creating;if(!creating&&choice.checked){choice.checked=false;choice.dispatchEvent(new Event('change'));}}
    if(creating){feedback.textContent='Nova conexão selecionada. Autorizações anteriores não serão transferidas.';return;}
    if(!reuseSelect.value){feedback.textContent='Escolha como conectar.';return;}
    feedback.textContent='Preparando confirmação…';
    try{const prepared=await cloud.prepareConnectAIOAuthReuse(query,proof,expires,reuseSelect.value,()=>live(epoch));
     if(!live(epoch)){prepared.cancel();return;}reuseController=prepared;reuseButton.disabled=false;feedback.textContent='Confirme com Face ID para reutilizar esta conexão.';
    }catch{if(live(epoch))feedback.textContent='Não foi possível preparar. Confira o vínculo do dispositivo ou reinicie o consentimento.';}
   });
   reuseButton.addEventListener('click',async()=>{
    if(reuseButton.disabled||!reuseController)return;
    reuseButton.disabled=true;reuseSelect.disabled=true;approve.disabled=true;
    const epoch=reuseEpoch;
    try{const redirect=await reuseController.complete();if(live(epoch))window.location.assign(redirect);}
    catch{if(live(epoch))feedback.textContent='A confirmação não foi concluída. Reinicie a autorização pelo ChatGPT.';}
   });
  }
  approve.addEventListener('click',async()=>{
   if(approve.disabled||(connectionChoiceRequired&&reuseSelect?.value!==newConnectionChoice))return;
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
   for(const key of ['connectAiRequest','connectAiCsrf','connectAiExpires','connectAiReuse'])current.searchParams.delete(key);
   window.history.replaceState(window.history.state,'',current.href);
   closed=true;reuseEpoch++;reuseController?.cancel();if(password)password.value='';token='';issued=0;if(widget!==null&&window.turnstile)window.turnstile.remove(widget);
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
   <p>Escolha uma conexão para consultar permissões, autorizações, aparelhos e operações.</p>
   <nav class="neo-ai-grid" aria-label="Módulos do Connect AI"></nav>
  </section>
  <details data-connect-ai-assisted><summary>Agendamento assistido</summary><p role="status"></p><select aria-label="Conexão do agendamento assistido" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-autonomous><summary>Agendamento autônomo</summary><p role="status"></p><select aria-label="Conexão do agendamento autônomo" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-management><summary>Gerenciamento de campanhas</summary><p role="status"></p><select aria-label="Conexão do gerenciamento" hidden></select><button type="button" class="secondary">Verificar disponibilidade</button><div data-schedule-controls></div></details>
  <details data-connect-ai-connections><summary>Conexões</summary><p role="status">A gestão depende da autorização individual do NeoPep.</p><ul></ul><article class="neo-ux-card" data-connect-windows-health><h3>Connect Windows</h3><p role="status">Consultando conexão do WhatsApp…</p><div></div></article></details>
  <details data-connect-ai-tools><summary>Ferramentas</summary><article class="neo-ux-card"><h3>Disponibilidade desconhecida</h3><p>O catálogo autenticado ainda não está disponível nesta central.</p></article></details>
  <details data-connect-ai-knowledge><summary>Base de conhecimento da IA</summary><div data-knowledge-content></div></details>
  <details data-connect-ai-history><summary>Histórico e recibos</summary><div class="neo-ux-records"><button type="button" data-ux-go="assisted">Recibos de agendamento assistido ›</button><button type="button" data-ux-go="autonomous">Recibos de autorizações autônomas ›</button><button type="button" data-ux-go="management">Recibos de gerenciamento ›</button></div></details>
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
   ['connections','Minhas conexões','link','blue'],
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
    const reload=key==='connections'?panel.querySelector('[data-connection-reload]'):['assisted','autonomous','management'].includes(key)?panel.querySelector('button'):null;
    if(reload)reload.hidden=true;
   refresh.hidden=!reload;refresh.onclick=reload?()=>reload.click():null;
   };
   if(['connections','install','tools','knowledge'].includes(key))grid.append(card);return panel;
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
  const connectionCenter=mountConnections(dialog,window.NeoCloud);
  // Per-connection panels mount the existing authorization and management modules on demand.
  mountConsent(dialog,window.NeoCloud);
  trigger.addEventListener('click',()=>{if(!dialog.open){dialog.showModal();grid.querySelector('[data-ai-module-card="connections"]')?.click();}});
  dialog.addEventListener('close',()=>{showHome(false);if(trigger.isConnected)trigger.focus({preventScroll:true});});
  // Notifications inside the Campaigns administration screen. No background push in this candidate.
  if(localEnvironment==='production'&&connectionCenter){
   const inbox=document.createElement('section');inbox.className='neo-ux-card';inbox.hidden=true;inbox.setAttribute('aria-live','polite');inbox.setAttribute('aria-label','Autorizações pendentes da IA');trigger.before(inbox);
   let openedDeepLink=false;
   const openNotice=notice=>{if(window.NeoCloud?.user?.id!==notice.owner)return;if(!dialog.open)dialog.showModal();const connections=dialog.querySelector('[data-connect-ai-connections]');if(!connections?.open)grid.querySelector('[data-ai-module-card="connections"]')?.click();connectionCenter.openPending(notice);};
   const refreshInbox=async(current)=>{const owner=window.NeoCloud?.user?.id;
    try{
     if(!openedDeepLink&&new URL(location.href).searchParams.has('neoApproval')){
      const m=await import('./collective-notices.mjs?v=general-1-single-1-target-1');
      const requested=await m.resolveRequestedManagementNotice(window.NeoCloud,location.href,current);
      if(!current()||window.NeoCloud?.user?.id!==owner)return;
      if(requested){openedDeepLink=true;const u=new URL(location.href);u.searchParams.delete('neoApproval');u.searchParams.delete('neoConnection');history.replaceState(history.state,'',u);openNotice(requested);}
     }
     const results=await Promise.allSettled([collectPendingAssisted(window.NeoCloud,current),collectPendingCollective(window.NeoCloud,current)]);if(results.every(r=>r.status==='rejected'))throw Error('notice_inbox_unavailable');const pending=results.flatMap(r=>r.status==='fulfilled'?r.value:[]);if(!current()||window.NeoCloud?.user?.id!==owner){inbox.replaceChildren();inbox.hidden=true;return;}inbox.replaceChildren();inbox.hidden=!pending.length;for(const notice of pending){const button=document.createElement('button');button.type='button';button.className='primary';button.textContent=(notice.kind==='management_batch'?'Revisar aprovação coletiva · ':notice.kind==='management_single'?'Revisar alteração · ':'Autorizar agendamento · ')+notice.title;button.onclick=()=>openNotice(notice);inbox.append(button);}
    if(!openedDeepLink){
     const m=await import('./collective-notices.mjs?v=general-1-single-1-target-1');
     if(!current()||window.NeoCloud?.user?.id!==owner)return;
     const requested=m.requestedCollectiveNotice(location.href,pending,owner);
     if(requested){openedDeepLink=true;const u=new URL(location.href);u.searchParams.delete('neoApproval');u.searchParams.delete('neoConnection');history.replaceState(history.state,'',u);
      openNotice(requested);}
    }}
    catch(e){inbox.replaceChildren();inbox.hidden=true;throw e;}
   };
   const poll=createNoticePoll({active:()=>root.isConnected,visible:()=>!document.hidden,refresh:refreshInbox});
   const changed=()=>{if(!root.isConnected){disposePoll();return;}if(document.hidden){inbox.replaceChildren();inbox.hidden=true;}poll.visibilityChanged();};
   const disposePoll=()=>{poll.stop();document.removeEventListener('visibilitychange',changed);removal.disconnect();};
   const removal=new MutationObserver(()=>{if(!root.isConnected)disposePoll();});
   removal.observe(document.documentElement,{childList:true,subtree:true});
   document.addEventListener('visibilitychange',changed);poll.start();
  }
 }
 return {mount};
})();
