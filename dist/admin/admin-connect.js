'use strict';

function connectHeartbeatFresh(value,now=Date.now()){
 const age=now-Date.parse(value);
 return Number.isFinite(age)&&age>=0&&age<70000;
}
function connectComputerStatus(device,connections=[],now=Date.now()){
 const online=device.state==='approved'&&connectHeartbeatFresh(device.last_seen,now);
 const current=connections.filter(connection=>connection.device_id===device.id&&
  connectHeartbeatFresh(connection.last_seen_at,now));
 const whatsapp=online&&current.some(connection=>connection.status==='connected');
 const whatsappState=whatsapp?'connected':online&&current.some(connection=>connection.status==='disconnected')?'disconnected':'unknown';
 return {online,whatsapp,whatsappState};
}

function mountNeoConnect(root,cloud){
 const rpc=(action,data)=>cloud.connectAdmin(action,data);
 const tabs=[['overview','Visão geral'],['computers','Computadores'],['updates','Atualizações'],['accounts','Contas'],['links','Vínculos'],['simulation','Simulação'],['history','Histórico'],['help','Ajuda']];
 const canManageUpdates=typeof cloud.connectUpdateAdmin==='function';
 const productionUpdates=window.NEO_CONFIG?.supabaseUrl==='https://cpslafpzjtbpmoxxysaa.supabase.co';
 const channelLabel=productionUpdates?'Produção':'Teste';
 const inChannel=release=>!productionUpdates||release.profile==='production';
 const verifiedEvidence=(r,info)=>{const e=info?.evidence?.[r.version];return e&&e.sha256===r.sha256&&Number(e.bytes)===Number(r.bytes)&&e.artifact===r.artifact&&/^[a-f0-9]{40}$/.test(e.commit_sha)&&/^\d+$/.test(e.run_id)&&e.verified_at?e:null;};
 const downloadable=release=>inChannel(release)&&(productionUpdates?release.distribution_state==='approved':!release.distribution_state||['legacy','approved'].includes(release.distribution_state));
 let snapshot,groups=[],queue=[],loadVersion=0,savingRelease=false;
 const html=(node,value)=>{node.innerHTML=value;};
 const opt=(rows,label)=>rows.map(x=>`<option value="${esc(x.id)}">${esc(label(x))}</option>`).join('');
 const time=value=>value?new Date(value).toLocaleString('pt-BR'):'—';
 const actor=account=>snapshot.accounts.find(row=>row.id===account)?.identity||'—';
 const computer=id=>snapshot.devices.find(row=>row.id===id)?.label||'—';
 const group=id=>groups.find(row=>row.id===id)?.name||id;
 const job=id=>queue.find(row=>row.id===id)?.title||id;
 const releaseStates={draft:'Rascunho',approved:'Aprovada',blocked:'Bloqueada',legacy:'Legada'};
 const events={update_approve:'Aprovação de atualização',update_block:'Bloqueio de atualização',update_register:'Cadastro de rascunho de atualização',register:'Registro',approved:'Aprovado',approve:'Aprovação',revoke:'Revogação',priority:'Prioridade',leased:'Reserva',started:'Início',simulated:'Simulado',uncertain:'Incerto',queued:'Em fila',cancelled:'Cancelado'};
 root.innerHTML=`<nav class="neo-connect-tabs" role="tablist" aria-label="NeoPep Connect">${tabs.map(([id,label])=>`<button type="button" role="tab" data-connect-tab="${id}" id="connect-tab-${id}" aria-controls="connect-panel-${id}">${label}</button>`).join('')}</nav>
 <p role="status" data-connect-status></p><div class="neo-campaign-actions"><button type="button" class="secondary" data-connect="refresh">Atualizar diagnóstico</button></div>
 <section data-connect-pane="overview"><article class="monitor-block"><h4>Estado do sistema</h4><p data-connect-health>Consultando estado…</p></article>
 <article class="monitor-block"><h4>Computadores</h4><div data-connect-devices></div></article>
 <article class="monitor-block"><h4>Contas WhatsApp</h4><ul data-connect-connections></ul></article>
 <article class="monitor-block"><h4>Grupos sincronizados</h4><div data-wa-selected>
 <p role="status" data-wa-selected-status></p>
 <label>Conexão<select data-wa-connection></select></label><ul data-wa-selected-groups></ul>
 <button type="button" class="secondary" data-wa-more hidden>Carregar mais</button></div></article></section>
 <section data-connect-pane="help"><p class="sub">Cliente Windows 10/11 x64. Consulte Atualizações para obter uma versão aprovada. Entre com a conta administrativa e aprove o dispositivo em Computadores. Confira o SHA-256 antes de executar o instalador.</p></section>
 <div data-connect-content></div>`;
 let activeTab='overview';
 function switchConnectTab(next){
  activeTab=next;
  for(const tab of root.querySelectorAll('[data-connect-tab]')){
   const selected=tab.dataset.connectTab===next;
   tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
  }
  for(const pane of root.querySelectorAll('[data-connect-pane]')){
   const id=pane.dataset.connectPane;
   pane.id='connect-panel-'+id;pane.setAttribute('role','tabpanel');
   pane.setAttribute('aria-labelledby','connect-tab-'+id);pane.hidden=id!==next;
  }
 }
 switchConnectTab(activeTab);
 root.querySelector('.neo-connect-tabs').addEventListener('click',event=>{
  const tab=event.target.closest('[data-connect-tab]');if(tab)switchConnectTab(tab.dataset.connectTab);
 });
 root.querySelector('.neo-connect-tabs').addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const index=tabs.findIndex(([id])=>id===activeTab);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  switchConnectTab(tabs[next][0]);root.querySelector('[aria-selected=true]').focus();
 });
 let releaseInfo;
 const status=root.querySelector('[data-connect-status]'),body=root.querySelector('[data-connect-content]');
 const wa=root.querySelector('[data-wa-selected]'),waStatus=wa.querySelector('[data-wa-selected-status]');
 const waConnection=wa.querySelector('[data-wa-connection]'),waGroups=wa.querySelector('[data-wa-selected-groups]');
 const waMore=wa.querySelector('[data-wa-more]');
 let waRevision=0,waAfter=null,waConnections=[],waConnectionError=false;
 function renderConnections(){
  const items=waConnections.map(row=>`<li>${esc(row.label)} · ${esc(({connected:'Conectada',disconnected:'Desconectada',revoked:'Revogada',stale:'Desatualizada'})[row.status]||'Estado desconhecido')} · ${esc(time(row.last_synced_at))} · ${Number(row.group_count||0)} grupo(s)</li>`);
  const empty=waConnectionError?'Diagnóstico de conexões indisponível.':'Nenhuma conexão sincronizada.';
  for(const list of root.querySelectorAll('[data-connect-connections]'))list.innerHTML=items.join('')||`<li>${empty}</li>`;
 }
 async function loadWaGroups(append=false){
  const request=++waRevision,id=waConnection.value;
  if(!append){waAfter=null;waGroups.replaceChildren();}
  waMore.hidden=true;
  if(!id)return;
  waStatus.textContent="Consultando grupos…";
  try{
   const rows=await cloud.connectWaGroups(id,waAfter);
   if(request!==waRevision||!wa.isConnected)return;
   for(const row of rows){
    const li=document.createElement('li');
    li.textContent=row.display_name+(row.participant_count==null?'':' · '+row.participant_count+' participantes')+' · '+time(row.updated_at);
    waGroups.append(li);
   }
   waAfter=rows.at(-1)?.group_jid??waAfter;
   waStatus.textContent=waGroups.childElementCount?'':'Nenhum grupo sincronizado nesta conexão.';
   waMore.hidden=rows.length<50;
  }catch{if(request===waRevision)waStatus.textContent="Não foi possível consultar os grupos.";}
 }
 async function loadWaConnections(){
  const request=++waRevision,chosen=waConnection.value;
  waStatus.textContent="Consultando conexões…";
  waMore.hidden=true;waGroups.replaceChildren();waConnection.replaceChildren();
  try{
   const rows=await cloud.connectWaConnections();
   if(request!==waRevision||!wa.isConnected)return;
   waConnections=rows;waConnectionError=false;renderConnections();
   for(const row of rows){
    const option=document.createElement('option');
    option.value=row.id;option.textContent=row.label+' · '+time(row.last_synced_at);waConnection.append(option);
   }
   if(rows.some(row=>row.id===chosen))waConnection.value=chosen;
   if(!rows.length){waStatus.textContent="Nenhuma conexão sincronizada.";return;}
   await loadWaGroups();
  }catch{
   if(request===waRevision){
    waConnectionError=true;waConnections=[];renderConnections();
    waStatus.textContent='Sincronização de grupos indisponível neste ambiente.';
   }
  }
 }

 waConnection.addEventListener('change',()=>{void loadWaGroups();});
 waMore.addEventListener('click',()=>{void loadWaGroups(true);});
 function note(text){status.textContent=text}
 let reconnectStatus=null;
 const reconnectPending=new Map();
 const reconnectLabels={queued:'Aguardando o computador',claimed:'Reconectando — aguardando confirmação',connected:'Reconexão confirmada',failed:'Não foi possível reconectar',expired:'Solicitação expirada'};
 const reconnectReasons={no_saved_session:'Sessão local indisponível',busy:'Connect ocupado com outra operação',connection_changed:'Conta vinculada mudou',local_error:'Falha local'};
 function reconnectControls(device,connections){
  if(!Array.isArray(reconnectStatus)||!snapshot?.devices?.some(d=>d.id===device.id&&d.owner_id===cloud.user?.id)||device.state!=='approved')return '';
  const links=connections.filter(c=>c.device_id===device.id&&c.status!=='revoked');
  const command=reconnectStatus.find(c=>c.device_id===device.id);
  const waiting=command&&['queued','claimed'].includes(command.state);
  const syncLabels={claimed:'Atualizando grupos — aguardando confirmação',connected:'Grupos sincronizados',failed:'Não foi possível atualizar os grupos'};
  const label=command?'<p class="sub">'+esc((command.command==='sync_groups'&&syncLabels[command.state])||reconnectLabels[command.state]||'Estado desconhecido')+' · '+esc(time(command.created_at))+(reconnectReasons[command.result]?' · '+esc(reconnectReasons[command.result]):'')+'</p>':'';
  if(links.length!==1)return label+'<p class="sub">Vincule uma única sessão WhatsApp para usar o controle remoto.</p>';
  const disabled=waiting||reconnectPending.get(device.id)?.busy?'disabled':'';
  const sync=device.version==='0.2.30'?`<button type="button" class="secondary" data-connect="wa_sync_groups" data-id="${esc(device.id)}" ${disabled}>Atualizar grupos</button>`:'';
  return label+`<button type="button" class="secondary" data-connect="wa_reconnect" data-id="${esc(device.id)}" ${waiting||reconnectPending.get(device.id)?.busy?'disabled':''}>Reconectar WhatsApp</button>`+sync;
 }
 function renderHeartbeat(data){
  const node=root.querySelector('[data-connect-devices]');
  if(!node)return;
  const clock=Date.parse(data?.server_now);
  if(!Number.isFinite(clock)||!Array.isArray(data?.devices)||!Array.isArray(data?.connections)){
   node.textContent='Sem confirmação atual do Connect ou WhatsApp. Atualize o diagnóstico.';
   return;
  }
  node.innerHTML=data.devices.map(device=>{
   const state=connectComputerStatus(device,data.connections,clock);
   return `<article class="monitor-block"><strong>${esc(device.label)}</strong>
    <p>Connect ${state.online?'online':'offline'} · WhatsApp ${state.whatsappState==='connected'?'conectado':state.whatsappState==='disconnected'?'desconectado':'sem conexão confirmada'}</p>
    <p class="sub">Versão ${esc(device.version||'—')} · Última comunicação ${esc(time(device.last_seen))}</p>
    ${reconnectControls(device,data.connections)}</article>`;
  }).join('')||'<p>Nenhum computador registrado.</p>';
 }
 let heartbeatPending=false,heartbeatStarted=0;
 const heartbeat=setInterval(async()=>{
  if(!root.isConnected){clearInterval(heartbeat);return;}
  if(document.hidden||activeTab!=='overview')return;
  if(heartbeatPending){
   if(Date.now()-heartbeatStarted>=30000)renderHeartbeat(null);
   return;
  }
  heartbeatPending=true;heartbeatStarted=Date.now();
  const version=loadVersion,owner=cloud.user?.id;
  try{
   const [data,commands]=await Promise.all([rpc('health'),rpc('wa_reconnect_status',{}).catch(()=>null)]);
   if(root.isConnected&&owner===cloud.user?.id&&version===loadVersion){reconnectStatus=commands;renderHeartbeat(data);}
  }catch{
   if(root.isConnected&&owner===cloud.user?.id&&version===loadVersion)
    root.querySelector('[data-connect-devices]').textContent='Sem confirmação atual do Connect. Atualize o diagnóstico.';
  }finally{heartbeatPending=false;}
 },15000);
 async function load(){
  void loadWaConnections();
  const version=++loadVersion;
  const result=await Promise.all([rpc('snapshot'),cloud.campaignWhatsApp('groups').catch(()=>null),cloud.campaignWhatsApp('queue').catch(()=>null),
   canManageUpdates?cloud.connectUpdateAdmin('list').catch(()=>null):null,rpc('health').catch(()=>null),rpc('wa_reconnect_status',{}).catch(()=>null)]);
  if(!root.isConnected||version!==loadVersion)return;
  [snapshot,groups,queue]=result;
  groups??=[];queue=(queue??[]).filter(row=>!row.synced_target);
  releaseInfo=result[3];
  const enabled=snapshot.accounts.filter(x=>x.enabled);
  const evidenceFor=r=>verifiedEvidence(r,releaseInfo);
  const needsEvidence=r=>{const [major,minor,patch]=r.version.split('.').map(Number);return productionUpdates||major>0||minor>2||minor===2&&patch>=5;};
  const online=d=>connectComputerStatus(d,[]).online;
  const lastIssue=snapshot.audit.find(row=>['uncertain','failed','rejected'].includes(row.event)||row.release_result==='rejected');
  root.querySelector('[data-connect-health]').textContent=`Diagnóstico disponível · Simulação ${snapshot.paused?'pausada':'habilitada'}. ${lastIssue?'Ocorrência recente: '+(events[lastIssue.event]||lastIssue.event)+' · '+time(lastIssue.created_at):'Sem erros recentes no diagnóstico carregado.'}`;
  reconnectStatus=result[5];renderHeartbeat(result[4]);
  html(body,`<section data-connect-pane="updates"><h4>Instaladores aprovados</h4>
   ${snapshot.releases.filter(downloadable).map(r=>`<article class="monitor-block"><p>Versão ${esc(r.version)} · ${esc(time(r.approved_at))} · ${Number(r.bytes).toLocaleString('pt-BR')} bytes</p>
   <p class="sub">SHA-256 <code>${esc(r.sha256)}</code></p><button class="secondary" type="button" data-connect="download" data-version="${esc(r.version)}">Preparar download privado</button></article>`).join('')||'<p>Nenhuma versão aprovada disponível.</p>'}
   <div data-connect-link></div>
   ${canManageUpdates?`<div data-connect-updates>
    <h4>Atualizações de ${channelLabel}</h4>
    ${releaseInfo?`${productionUpdates?'<p>Os rascunhos chegam automaticamente pelo assinador autorizado de produção. A aprovação exige evidências verificadas.</p>':`<form data-connect-form="update_import" class="space">
     <label>Manifesto assinado<input name="manifest" type="file" accept=".json,application/json" required></label>
     <button type="submit" class="secondary">Importar como rascunho</button>
    </form>
    <details><summary>Cadastro manual de contingência</summary>
    <form data-connect-form="update_register" class="space">
     <label>Versão<input name="version" required pattern="[0-9]{1,8}[.][0-9]{1,8}[.][0-9]{1,8}"></label>
     <label>Identificador do artefato<input name="artifact" required maxlength="120" pattern="[A-Za-z0-9._\\-]{1,120}"></label>
     <label>Tamanho em bytes<input name="bytes" type="number" required min="1" max="52428800" step="1"></label>
     <label>SHA-256<input name="sha256" required pattern="[0-9a-f]{64}" spellcheck="false"></label>
     <label>Assinatura do manifesto (Base64)<textarea name="signature" required minlength="344" maxlength="1024" spellcheck="false"></textarea></label>
     <label>Notas da atualização<textarea name="notes" maxlength="4000"></textarea></label>
     <button type="submit" class="secondary">Cadastrar rascunho</button>
    </form>
    </details>`}
    ${releaseInfo.approval_policy===1?'':`<p>Aprovação e bloqueio aguardam a atualização do servidor de ${channelLabel}.</p>`}
    ${releaseInfo.releases.filter(inChannel).map(r=>{const e=evidenceFor(r);return `<article class="monitor-block">
     <p>Versão ${esc(r.version)} · ${esc(releaseStates[r.distribution_state]||r.distribution_state)}</p>
     <p class="sub">Artefato ${esc(r.artifact||'—')} · ${Number(r.bytes).toLocaleString('pt-BR')} bytes</p>
     <p>SHA-256 <code style="overflow-wrap:anywhere">${esc(r.sha256)}</code></p>
     <p>${esc(r.notes||'Sem notas da atualização.')}</p>
     <p>Cadastro ${esc(time(r.created_at))} · Aprovação ${esc(time(r.distribution_state==='draft'?null:r.approved_at))}</p>
     ${e?`<p>${r.distribution_state==='draft'?'Pronto para aprovar · ':''}assinatura e arquivo privado verificados · ${esc(time(e.verified_at))}</p>
      <p>Commit <code>${esc(e.commit_sha)}</code> · <a href="https://github.com/neopep/NeoPep-Connect-Build-Privado/actions/runs/${esc(e.run_id)}">Execução e testes de CI</a></p>`:
      r.distribution_state==='draft'&&needsEvidence(r)?'<p>Aguardando evidências de CI, assinatura e arquivo privado verificado.</p>':''}
     ${r.distribution_state==='draft'&&(!needsEvidence(r)||e)?`<form class="space" data-connect-form="update_approve" data-version="${esc(r.version)}">
      <label class="check"><input type="checkbox" name="required" ${releaseInfo.approval_policy===1?'':'disabled'}> Indicar como obrigatória</label>
      <button type="submit" class="secondary" ${releaseInfo.approval_policy===1?'':'disabled'}>Aprovar versão</button></form>`:''}
     ${r.distribution_state==='approved'?`<button type="button" class="secondary" data-connect="update_block" data-version="${esc(r.version)}" ${releaseInfo.approval_policy===1?'':'disabled'}>Bloquear versão</button>`:''}
     </article>`;}).join('')||'<p>Nenhuma versão cadastrada. Aguardando um build assinado e verificado.</p>'}
    <details><summary>Resultados dos computadores</summary>
     ${(releaseInfo.events||[]).map(e=>`<p>${esc(time(e.created_at))} · Versão ${esc(e.version)} · ${esc(({download_requested:'Download solicitado',installed:'Instalado',failed:'Falha na instalação',rollback:'Versão anterior restaurada'})[e.outcome]||e.outcome)} · ${esc(computer(e.device_id))}</p>`).join('')||'<p>Nenhum resultado recebido.</p>'}
    </details>
    <details><summary>Histórico de ações</summary>
     ${(releaseInfo.audit||snapshot.audit.filter(a=>['update_register','update_approve','update_block'].includes(a.event))).map(a=>
      `<p>${esc(time(a.created_at))} · ${esc(events[a.event]||a.event)} · Versão ${esc(a.release_version||'—')} · ${esc(a.release_result==='ok'?'Concluída':a.release_result==='rejected'?'Recusada':'—')} · Administrador ${esc(a.actor_id||'—')}</p>`).join('')||'<p>Nenhuma ação registrada.</p>'}
    </details>`:
    '<p>Canal de atualizações indisponível para esta sessão.</p>'}
   </div>`:''}
   </section><section data-connect-pane="computers"><h4>Computadores</h4>
   ${snapshot.devices.map(d=>{
    const deviceOnline=online(d);
    const sessions=(snapshot.sessions||[]).filter(s=>s.device_id===d.id);
    return `<article class="monitor-block"><h5>${esc(d.label)}</h5>
     <p>${esc(d.state)} · ${deviceOnline?'Online':'Offline'} · versão ${esc(d.version||'—')} · ${esc(d.working_set_mb??'—')} MB</p>
     <p class="sub">Responsável ${esc(d.owner_id)} · Última atividade ${esc(time(d.last_seen))}</p>
     <p>Simulação: ${sessions.map(s=>esc(actor(s.account_id))+' · '+(s.connected&&deviceOnline&&connectHeartbeatFresh(s.last_seen)?'Ativa':'Inativa')).join(' | ')||'Sem sessão simulada'}</p>
     <div class="neo-campaign-actions">
     ${d.state==='pending'?`<button type="button" class="secondary" data-connect="approve" data-id="${esc(d.id)}">Aprovar</button>`:''}
     ${d.state!=='revoked'?`<button type="button" class="secondary" data-connect="revoke" data-id="${esc(d.id)}">Revogar</button>`:''}
     <form data-connect-form="priority" data-id="${esc(d.id)}"><label>Prioridade <input required name="priority" type="number" min="0" max="100" value="${Number(d.priority)}"></label><button class="secondary">Salvar</button></form>
     </div></article>`;
   }).join('')||'<p>Nenhum computador registrado.</p>'}
   </section><section data-connect-pane="accounts"><h4>Conexões WhatsApp sincronizadas</h4><ul data-connect-connections></ul><h4>Contas simuladas</h4>
   <form data-connect-form="create_account"><label>Identidade fictícia<input required name="identity" pattern="fixture-[A-Za-z0-9_-]{1,40}" placeholder="fixture-principal"></label><button class="secondary">Criar para minha conta administrativa</button></form>
   ${snapshot.accounts.map(a=>`<p>${esc(a.identity)} · ${a.enabled?'Disponível':'Revogada'} · ${esc(a.owner_id)}
   ${a.enabled&&a.owner_id===cloud.user?.id?`<button type="button" class="secondary" data-connect="disable_account" data-id="${esc(a.id)}">Revogar conexão</button>`:''}</p>`).join('')}
   </section><section data-connect-pane="links"><h4>Autorização por grupo</h4>${result[1]===null?'<p>Cadastro legado indisponível. Atualize o diagnóstico.</p>':''}
   <form data-connect-form="associate" class="space">
    <label>Grupo<select name="group" required><option value="">Selecione</option>${opt(groups,x=>x.name)}</select></label>
    <label>Conta simulada<select name="account" required><option value="">Selecione</option>${opt(enabled,x=>x.identity)}</select></label>
    <label>Prioridade como reserva<input name="priority" type="number" required min="0" max="100" value="0"></label>
    <label class="check"><input name="verified" type="checkbox">Participação verificada no cenário fictício</label>
    <label class="check"><input name="may_publish" type="checkbox">Publicação autorizada no cenário fictício</label>
    <button class="secondary">Salvar vínculo</button>
   </form>
   ${snapshot.groups.map(g=>`<p>${esc(group(g.group_id))} · ${esc(actor(g.account_id))} · ${g.verified&&g.may_publish?'Elegível':'Sem autorização'} · Prioridade ${Number(g.priority)}</p>`).join('')}
   </section><section data-connect-pane="simulation"><h4>Fila de simulação</h4>${result[2]===null?'<p>Fila de divulgações indisponível. Atualize o diagnóstico.</p>':''}<p>O painel registra resultados fictícios.</p><button type="button" class="secondary" data-connect="pause">${snapshot.paused?'Retomar simulação':'Pausar simulação'}</button>
   <form data-connect-form="queue" class="space">
    <label>Divulgação por grupo<select name="id" required><option value="">Selecione</option>${opt(queue.filter(x=>x.scheduled_at&&['scheduled','late'].includes(x.state)),x=>x.title+' · '+x.group_name)}</select></label>
    <label>Conta preferencial<select name="account" required><option value="">Selecione</option>${opt(enabled,x=>x.identity)}</select></label>
    <label>Seleção de remetente<select name="mode"><option value="fixed">Número fixo</option><option value="fallback">Principal e reservas autorizadas</option><option value="linked">Mesma conta em computadores vinculados</option></select></label>
    <button class="secondary">Enfileirar simulação</button>
   </form>
   ${snapshot.tasks.map(t=>`<p>${esc(job(t.publication_id))} · ${esc(events[t.state]||t.state)} · ${esc(actor(t.account_id))} · ${esc(computer(t.device_id))} · ${esc(time(t.occurrence))}</p>`).join('')}
   </section><section data-connect-pane="history"><details><summary>Tentativas e auditoria</summary>${snapshot.audit.map(a=>`<p>${esc(time(a.created_at))} · ${esc(events[a.event]||a.event)} · ${esc(computer(a.device_id))} · ${esc(actor(a.account_id))}</p>`).join('')}</details></section>`);
  renderConnections();switchConnectTab(activeTab);
 }
 async function perform(action){
  try{note('Consultando NeoPep Connect…');await action();note('Atualizado.');}
  catch(error){note(error.message||'Não foi possível executar a operação.');}
 }
 async function changeDistribution(action,version,button,required=false){
  const expected=action==='approve'?'draft':'approved';
  if(savingRelease||releaseInfo?.approval_policy!==1||
     !releaseInfo.releases.some(r=>inChannel(r)&&r.version===version&&r.distribution_state===expected))return;
  if(productionUpdates&&action==='approve'&&!verifiedEvidence(releaseInfo.releases.find(r=>inChannel(r)&&r.version===version),releaseInfo))return;
  const message=action==='approve'
   ?`Aprovar a versão ${version} como ${required?'obrigatória':'opcional'} no canal de ${channelLabel}? Confirme que você conferiu o SHA-256 do EXE e a assinatura do manifesto fora do painel.`
   :`Bloquear a versão ${version} para novas ofertas e autorizações de instalação?`;
  if(!confirm(message))return;
  savingRelease=true;
  button.disabled=true;
  note('Atualizando distribuição…');
  try{
   const result=await cloud.connectUpdateAdmin(action,action==='approve'?{version,required}:{version});
   if(result?.ok!==true){
    const message=result?.code==='release_state'?'O estado da versão mudou. Confira a lista atualizada.':
     'Operação recusada. Confira o objeto privado e os dados do manifesto.';
    await load();
    note(message);
    return;
   }
   const updatedState=action==='approve'?'approved':'blocked';
   const listed=releaseInfo?.releases.find(r=>r.version===version);
   if(listed)listed.distribution_state=updatedState;
   if(action==='block'){
    const release=snapshot.releases.find(r=>r.version===version);
    if(release)release.distribution_state=updatedState;
    body.querySelector('[data-connect-link]')?.replaceChildren();
   }
   try{await load();note(action==='approve'?'Versão aprovada.':'Versão bloqueada.');}
   catch{note('Operação concluída. Atualize o diagnóstico para revisar a lista.');}
  }catch(error){
   note(error.code==='42501'?'Uma sessão administrativa é necessária.':'Não foi possível confirmar a operação. Atualize o diagnóstico antes de tentar novamente.');
  }finally{
   savingRelease=false;
   button.disabled=false;
  }
 }
 root.addEventListener('submit',event=>{
  const form=event.target;if(!form.dataset.connectForm)return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form)),action=form.dataset.connectForm;
  if(action==='update_approve'){
   void changeDistribution('approve',form.dataset.version,form.querySelector('button[type="submit"]'),data.required==='on');
   return;
  }
  if(action==='update_import'){
   if(productionUpdates||!canManageUpdates||!cloud.importConnectRelease||savingRelease)return;
   const button=form.querySelector('button[type="submit"]');
   savingRelease=true;button.disabled=true;
   void (async()=>{
    try{
     const file=data.manifest;
     if(!file?.size||file.size>16384)throw Error('Selecione um manifesto JSON de até 16 KiB.');
     let manifest;
     try{manifest=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}catch{throw Error('O arquivo selecionado não contém JSON válido.');}
     if(!manifest||typeof manifest.version!=='string'||!/^\d{1,8}(\.\d{1,8}){2}$/.test(manifest.version)||
        manifest.profile!=='staging'||manifest.channel!=='stable'||! /^[a-f0-9]{64}$/.test(manifest.sha256))
      throw Error('Confira a versão, o perfil Teste, o canal e o SHA-256.');
     if(!confirm('Registrar como rascunho no Teste?\nArquivo: '+file.name+'\nVersão: '+manifest.version+'\nSHA-256: '+manifest.sha256))return;
     note('Verificando assinatura e instalador no bucket privado…');
     const result=await cloud.importConnectRelease(manifest);
     form.reset();
     try{await load();}catch{}
     note('Rascunho '+result.version+' • '+result.path+' • SHA-256 '+result.sha256);
    }catch(error){note(error.message||'Falha ao importar o manifesto.');}
    finally{savingRelease=false;button.disabled=false;}
   })();
   return;
  }
  if(action==='update_register'){
   if(productionUpdates||!canManageUpdates||savingRelease)return;
   const signature=data.signature.trim();
   if(!/^[A-Za-z0-9+/]+={0,2}$/.test(signature)||signature.length<344||signature.length>1024||signature.length%4){
    note('Informe a assinatura Base64 do manifesto.');
    return;
   }
   const draft={version:data.version,artifact:data.artifact,bytes:Number(data.bytes),sha256:data.sha256,signature,notes:data.notes};
   const button=form.querySelector('button[type="submit"]');
   savingRelease=true;
   button.disabled=true;
   void (async()=>{
    note('Cadastrando rascunho…');
    try{
     await cloud.connectUpdateAdmin('register',draft);
     form.reset();
     try{await load();note('Rascunho cadastrado.');}
     catch{note('Rascunho cadastrado. Atualize o diagnóstico para revisar a lista.');}
    }catch(error){
     note(error.code==='42501'?'Uma sessão administrativa é necessária.':
      error.code==='23505'?'Essa versão já está cadastrada.':'Não foi possível cadastrar o rascunho. Confira os dados do manifesto.');
    }finally{
     savingRelease=false;
     button.disabled=false;
    }
   })();
   return;
  }
  if(action==='priority')data.id=form.dataset.id;
  if(action==='associate'){
   data.verified=Boolean(data.verified);data.may_publish=Boolean(data.may_publish);
  }
  void perform(async()=>{await rpc(action,data);await load();});
 });
 root.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-connect]');
  if(!button)return;
  const {connect:action,id,version}=button.dataset;
  if(action==='wa_reconnect'||action==='wa_sync_groups'){
   const owner=cloud.user?.id;
   if(!owner||!Array.isArray(reconnectStatus)||!snapshot?.devices?.some(d=>d.id===id&&d.owner_id===owner&&d.state==='approved'))return;
   const command=action==='wa_sync_groups'?'sync_groups':'reconnect';
   const existing=reconnectPending.get(id);
   if(existing?.busy)return;
   const request=existing?.owner===owner&&existing.command===command?existing:{owner,command,id:crypto.randomUUID(),busy:false};
   request.busy=true;reconnectPending.set(id,request);button.disabled=true;
   void (async()=>{
    try{
     const result=await rpc('wa_reconnect_request',{id,request_id:request.id,...(command==='sync_groups'?{command}:{})});
     if(!result?.id)throw Error('Solicitação sem confirmação do servidor.');
     reconnectPending.delete(id);
     if(root.isConnected&&cloud.user?.id===owner){await load();note('Solicitação registrada. Aguarde a confirmação do Connect.');}
    }catch{
     request.busy=false;
     if(root.isConnected&&cloud.user?.id===owner){button.disabled=false;note('Não foi possível confirmar a solicitação. Atualize o diagnóstico antes de tentar novamente.');}
    }
   })();return;
  }
  if(action==='update_block'){
   void changeDistribution('block',version,button);
   return;
  }
  if(['revoke','disable_account'].includes(action)&&!confirm('Revogar acesso ao NeoPep Connect?'))return;
  void perform(async()=>{
   if(action==='download'){
    const release=snapshot.releases.find(x=>x.version===version&&downloadable(x));
    if(!release)return;
    const url=await cloud.connectReleaseURL(release.path);
    if(!root.isConnected||!snapshot.releases.some(r=>r.version===version&&downloadable(r)))return;
    const link=document.createElement('a');link.href=url;link.textContent='Baixar instalador aprovado (link válido por 2 minutos)';
    link.className='secondary';root.querySelector('[data-connect-link]').replaceChildren(link);return;
   }
   if(action!=='refresh')await rpc(action,action==='pause'?{paused:!snapshot.paused}:{id});
   await load();
  });
 });
 return {load:()=>perform(load)};
}
