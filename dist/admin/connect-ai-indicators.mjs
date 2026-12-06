const make=(tag,text)=>{const element=document.createElement(tag);if(text!=null)element.textContent=text;return element;};
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const date=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'Não informado';
const channels={app:'App',whatsapp:'WhatsApp'};
const states={pending:'Pendente',recorded:'Registrada',expired:'Expirada'};
const commands={queued:'Na fila',claimed:'Em execução',connected:'Confirmado pelo Connect',failed:'Falhou',expired:'Expirado'};
const actionLabels={app_pause:'Pausar campanha',app_resume:'Retomar campanha',app_archive:'Arquivar campanha',app_delete:'Excluir campanha',app_delete_publication:'Excluir publicação',app_series_cancel:'Cancelar série',app_series_create:'Criar série',app_series_replace:'Substituir série',app_schedule_cancel:'Cancelar agendamento',app_schedule_replace:'Reprogramar',app_schedule_batch:'Agendar lote',wa_archive:'Arquivar campanha',wa_delete:'Excluir campanha',wa_delete_publication:'Excluir publicação',wa_series_pause:'Pausar série',wa_series_cancel:'Cancelar série',wa_series_replace:'Substituir série',cancel:'Cancelar agendamento',pause:'Pausar campanha',resume:'Retomar campanha',replace_schedule:'Reprogramar',retry:'Recuperar falha'};
const option=(value,text)=>{const el=make('option',text);el.value=value;return el;};
const button=text=>{const el=make('button',text);el.type='button';el.className='secondary';return el;};
const info=(parent,label,value)=>parent.append(make('dt',label),make('dd',value));

export function windowsIndicators(health,links,queue,accountId){
 if(!accountId||!Array.isArray(health?.devices)||!Array.isArray(health?.connections)||!Number.isFinite(Date.parse(health.server_now)))throw Error('diagnostic_unavailable');
 const fresh=value=>{const age=Date.parse(health.server_now)-Date.parse(value);return age>=0&&age<70000;};
 return health.devices.filter(device=>device?.owner_id===accountId).map(device=>{
  const ownedLinks=(Array.isArray(links)?links:[]).filter(link=>link.device_id===device.id&&link.status!=='revoked');
  const online=device.state==='approved'&&fresh(device.last_seen);
  const connections=health.connections.filter(link=>link.device_id===device.id&&fresh(link.last_seen_at));
  const command=Array.isArray(queue)?queue.filter(item=>item.device_id===device.id).sort((a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0))[0]:null;
  return {label:device.label,version:device.version,lastSeen:device.last_seen,online,
   whatsapp:online&&connections.some(item=>item.status==='connected')?'Conectado':online&&connections.some(item=>item.status==='disconnected')?'Desconectado':'Sem conexão recente confirmada',
   links:ownedLinks.map(link=>({label:link.label,count:Number.isSafeInteger(link.group_count)?link.group_count:null,syncedAt:link.last_synced_at})),
   command:command?{name:command.command==='sync_groups'?'Sincronizar grupos':command.command==='reconnect'?'Reconectar WhatsApp':'Comando administrativo',state:commands[command.state]||'Estado indisponível',when:command.created_at}:null};
 });
}

export function mountWindowIndicators(card,cloud,current){
 const owner=cloud.user?.id;
 const body=card.querySelector('[data-ai-windows-result]');
 const active=()=>current()&&cloud.user?.id===owner;
 if(!owner||typeof cloud.readConnectAIWindows!=='function'){
  body.textContent='Diagnóstico por titular indisponível nesta sessão.';
  return;
 }
 body.textContent='Consultando diagnóstico do Connect Windows…';
 void Promise.resolve().then(()=>cloud.readConnectAIWindows()).then(result=>{
  if(!active())return;
  if(result?.state!=='ok'||result.accountId!==owner)throw Error('diagnostic_unavailable');
  const {health,links,commands}=result;
  const rows=windowsIndicators(health,links,commands,owner);
  body.replaceChildren();
  if(!rows.length)body.append(make('p','Nenhum computador do titular identificado no diagnóstico.'));
  for(const row of rows){
   const device=make('section'),facts=make('dl');device.append(make('strong',row.label||'Computador'),facts);
   info(facts,'Connect Windows',row.online?'Online':'Offline');
   info(facts,'Versão',row.version||'Não informada');
   info(facts,'Última comunicação',date(row.lastSeen));
   info(facts,'WhatsApp',row.whatsapp);
   for(const link of row.links)info(facts,link.label||'Grupos', (link.count??'Quantidade indisponível')+' · '+date(link.syncedAt));
   if(row.command)info(facts,row.command.name,row.command.state+' · '+date(row.command.when));
   else info(facts,'Último comando',Array.isArray(commands)?'Nenhum comando retornado':'Consulta indisponível');
   body.append(device);
  }
 }).catch(()=>{if(active())body.textContent='Diagnóstico do Connect Windows indisponível.';});
}

export async function biometricIndicators(cloud){
 const account=cloud.user?.id;
 const capability=globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable;
 const probe=typeof capability==='function'?Promise.resolve().then(()=>capability.call(globalThis.PublicKeyCredential)).catch(()=>null):Promise.resolve(null);
 const status=Promise.resolve().then(()=>cloud.accountBiometricPilot()).then(pilot=>pilot.status()).catch(()=>null);
 const [available,result]=await Promise.all([probe,status]);
 if(!account||account!==cloud.user?.id)throw Error('account_changed');
 return {available,registered:typeof result?.registered==='boolean'?result.registered:null};
}

export function mountReadHistory(panel,cloud,isOpen){
 const root=panel.querySelector('[data-ai-history-results]');
 const status=make('p'),connection=make('select'),kind=make('select'),state=make('select'),from=make('input'),until=make('input');
 const controls=make('div'),out=make('div'),more=button('Carregar mais'),reload=button('Atualizar histórico');
 status.setAttribute('role','status');controls.className='neo-ux-pane';out.className='neo-ux-records';reload.hidden=more.hidden=true;
 for(const [control,label] of [[connection,'Conexão'],[kind,'Canal'],[state,'Situação'],[from,'Desde (Brasília)'],[until,'Até (Brasília)']]){
  const field=make('label',label);field.append(control);controls.append(field);
 }
 from.type=until.type='date';from.disabled=until.disabled=true;
 controls.append(make('p','Filtro por período indisponível. O servidor informa a validade da proposta.'));
 kind.append(option('','Todos os canais'),option('app','App'),option('whatsapp','WhatsApp'));
 state.append(option('','Todas as situações'),...Object.entries(states).map(([key,label])=>option(key,label)));
 root.append(reload,status,controls,out,more);
 let generation=0,rows=[],cursor=null,browser,owner;
 const live=(token,id)=>isOpen()&&token===generation&&owner===cloud?.user?.id&&connection.value===id;
 const show=()=>{
  const visible=rows.filter(row=>(!kind.value||row.channel===kind.value)&&(!state.value||row.state===state.value));
  out.replaceChildren();
  if(!visible.length)out.append(make('p','Nenhum registro nas páginas lidas para estes filtros.'));
  for(const row of visible){
   const item=make('article'), title=actionLabels[row.action], receipt=button('Consultar recibo'), result=make('p');
   item.append(make('strong',title),make('p',[channels[row.channel],states[row.state],Number.isFinite(Date.parse(row.expires_at))?'Validade da proposta: '+date(row.expires_at):null].filter(Boolean).join(' · ')));
   if(row.state==='recorded'){
    receipt.onclick=async()=>{
     const token=generation,id=connection.value;
     receipt.disabled=true;
     try{
      const {data,error}=await browser.rpc('neo_campaign_management_v82',{p_phase:'status',p_data:{connection_id:id,request_id:row.request_id}});
      if(!live(token,id)||!result.isConnected)return;
      if(error||!data||data.connection_id!=null&&data.connection_id!==id||data.request_id!=null&&data.request_id!==row.request_id)throw Error();
      result.textContent=({confirmed:'Confirmada pelo servidor',completed:'Concluída',registered:'Agendamento registrado',recorded:'Recibo registrado',failed:'Falha registrada',cancelled:'Cancelada',expired:'Expirada'})[data.state]||'Estado do recibo indisponível.';
     }catch{if(live(token,id)&&result.isConnected)result.textContent='Recibo indisponível.';}
     finally{receipt.disabled=false;}
    };
    result.setAttribute('role','status');item.append(receipt,result);
   }
   out.append(item);
  }
 };
 const page=async append=>{
  const token=++generation,id=connection.value;
  if(!append){rows=[];cursor=null;out.replaceChildren();}
  more.hidden=true;
  if(!browser||!uuid.test(id)){status.textContent='Selecione uma conexão elegível.';return;}
  status.textContent='Consultando histórico de gerenciamento…';
  try{
   const result=await browser.listOptions({connection_id:id,after:cursor});
   if(!live(token,id))return;
   if(result?.state!=='ok'||!Array.isArray(result.items))throw Error();
   const next=result.next;
   if(next!=null&&!uuid.test(next))throw Error();
   const unique=new Map(rows.map(row=>[row.id,row]));
   for(const row of result.items)if(uuid.test(row?.id)&&uuid.test(row.request_id)&&Object.hasOwn(actionLabels,row.action)&&Object.hasOwn(states,row.state)&&Object.hasOwn(channels,row.channel)&&(row.connection_id==null||row.connection_id===id))unique.set(row.id,row);
   rows=[...unique.values()];cursor=uuid.test(next)&&next!==cursor?next:null;more.hidden=!cursor;
   show();status.textContent='Gerenciamento · '+rows.length+' registros carregados · '+(cursor?'há mais páginas.':'fim da listagem.');
  }catch{if(live(token,id)){status.textContent='Histórico indisponível para esta conexão.';more.hidden=!cursor;}}
 };
 const refresh=async()=>{
  const token=++generation;owner=cloud?.user?.id;browser=null;rows=[];cursor=null;
  const selected=connection.value;connection.replaceChildren();out.replaceChildren();more.hidden=true;controls.hidden=true;
  status.textContent='Consultando conexões…';
  try{
   if(!owner||!cloud.campaignManagementV82Available)throw Error();
   const [links,adapter]=await Promise.all([cloud.connectAIConnections('list'),cloud.campaignManagementV82Browser()]);
   if(!live(token,''))return;
   browser=adapter;
   const all=links.filter(link=>uuid.test(link.id)&&link.scopes?.some(x=>x==='campaigns:manage'||x==='campaigns:publish'));
   if(!all.length){status.textContent='Nenhuma conexão de gerenciamento disponível.';return;}
   connection.append(...all.map(link=>option(link.id,link.label||'Conexão NeoPep')));
   if(all.some(link=>link.id===selected))connection.value=selected;
   controls.hidden=false;void page(false);
  }catch{if(live(token,''))status.textContent='A leitura do histórico de gerenciamento está indisponível.';}
 };
 reload.onclick=refresh;connection.onchange=()=>void page(false);more.onclick=()=>void page(true);
 for(const field of [kind,state])field.onchange=show;
 panel.addEventListener('toggle',()=>{if(isOpen())void refresh();else{generation++;browser=null;rows=[];out.replaceChildren();}});
}

// UI contract only. The caller supplies an authenticated reader after the backend contract is confirmed.
export function mountToolCatalog(panel,cloud,isOpen,readCatalog){
 if(typeof readCatalog!=='function')return;
 const card=panel.querySelector('[data-ai-tool-results]'),status=make('p'),select=make('select'),search=make('input'),list=make('div');
 const refresh=button('Atualizar ferramentas');
 status.setAttribute('role','status');select.setAttribute('aria-label','Conexão');
 search.type='search';search.placeholder='Buscar ferramenta';search.setAttribute('aria-label',search.placeholder);
 list.className='neo-ux-records';refresh.hidden=true;
 card.replaceChildren(refresh,status,select,search,list);
 let turn=0,items=[];
 const render=()=>{
  const query=search.value.trim().toLocaleLowerCase('pt-BR');
  const groups=new Map();
  for(const item of items){
   if(![item.title,item.category,item.description].join(' ').toLocaleLowerCase('pt-BR').includes(query))continue;
   if(!groups.has(item.category))groups.set(item.category,[]);
   groups.get(item.category).push(item);
  }
  list.replaceChildren();
  for(const [category,entries] of groups){
   const section=make('section');section.append(make('h3',category));
   for(const item of entries)section.append(make('h4',item.title),make('p',item.description),
    make('p',({available:'Disponível',restricted:'Acesso restrito',unavailable:'Indisponível',unknown:'Disponibilidade desconhecida'})[item.availability]+
     (item.confirmationRequired===true?' · exige confirmação':'')));
   list.append(section);
  }
 };
 const load=async renew=>{
  const owner=cloud.user?.id,token=++turn,current=()=>isOpen()&&owner===cloud.user?.id&&token===turn;
  const previous=select.value;items=[];render();status.textContent='Consultando catálogo…';
  try{
   if(!owner)throw Error();
   if(renew){
    const links=await cloud.connectAIConnections('list');
    if(!current())return;
    select.replaceChildren(...links.filter(row=>uuid.test(row.id)&&!row.revoked_at&&Date.parse(row.expires_at)>Date.now()).map(row=>option(row.id,row.label||'Conexão NeoPep')));
    if([...select.options].some(row=>row.value===previous))select.value=previous;
   }
   const id=select.value;if(!uuid.test(id))throw Error();
   const result=await readCatalog({connectionId:id});
   if(!current()||select.value!==id)return;
   if(result?.state!=='ok'||result.connectionId!==id||!Array.isArray(result.items)||!Number.isFinite(Date.parse(result.observedAt)))throw Error();
   const unique=new Map();
   for(const item of result.items){
    if(typeof item?.id==='string'&&typeof item.title==='string'&&typeof item.category==='string'&&
     typeof item.description==='string'&&['available','restricted','unavailable','unknown'].includes(item.availability))unique.set(item.id,item);
   }
   items=[...unique.values()];
   status.textContent=items.filter(item=>item.availability==='available').length+' disponíveis de '+items.length+' listadas nesta consulta · '+date(result.observedAt);
   render();
  }catch{if(current())status.textContent='Catálogo autenticado indisponível para esta conexão.';}
 };
 refresh.onclick=()=>void load(true);select.onchange=()=>void load(false);search.oninput=render;
 panel.addEventListener('toggle',()=>{if(isOpen())void load(true);else{turn++;items=[];render();}});
}
