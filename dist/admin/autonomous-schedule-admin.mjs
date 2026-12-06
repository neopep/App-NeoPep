const node=(tag,text)=>{const element=document.createElement(tag);if(text)element.textContent=text;return element;};
const label=(text,input)=>{const field=node('label',text);field.append(input);return field;};
const add=(select,value,text)=>{const option=node('option',text);option.value=value;select.append(option);};
const selected=select=>[...select.selectedOptions].map(option=>option.value);
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// The native SQL contract accepts UTC with whole seconds, never fractional seconds.
export function autonomousUtc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('invalid_local_time');
 const date=new Date(value+'-03:00');
 if(!Number.isFinite(date.getTime())||new Date(date.getTime()-3*3600000).toISOString().slice(0,16)!==value)throw Error('invalid_local_time');
 return date.toISOString().replace('.000Z','Z');
}
export function mountAutonomousScheduleAdmin(container,{rpc,challengeTotp,biometric,listOptions,connectionId,enabled,allowApp=true}){
 const root=node('section'), heading=node('h3','Agendamento autônomo');
 const status=node('p'), list=node('ul'),face=node('button','Confirmar com Face ID / biometria'),fallback=node('button','Autorizar com autenticador');
 face.type=fallback.type='button';face.hidden=true;fallback.hidden=!biometric||!enabled;
 status.setAttribute('role','status');
 root.className='monitor-block';
 root.append(heading,node('p','Delimite as campanhas, os destinos, o período e a cota antes de autorizar.'));
 const form=node('form'), channel=node('select'), campaigns=node('select'), targets=node('select');
 const from=node('input'), until=node('input'), limit=node('input'), grant=node('button',biometric?'Preparar Face ID / biometria':'Autorizar com autenticador');
 add(channel,'whatsapp','WhatsApp');if(allowApp)add(channel,'app','App');
 campaigns.multiple=targets.multiple=true;campaigns.required=targets.required=true;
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
 const picker=(name,select,max)=>{
  const group=node('fieldset'), search=node('input'), options=node('div'), count=node('p');
  group.className='neo-ux-picker';search.type='search';search.placeholder='Buscar '+name.toLowerCase();
  search.setAttribute('aria-label',search.placeholder);count.setAttribute('aria-live','polite');select.hidden=true;
  options.className='neo-ux-picker-options';group.append(node('legend',name),search,count,options,select);
  const sync=()=>{
   options.replaceChildren();
   const query=search.value.trim().toLocaleLowerCase('pt-BR');
   const controls=[];
   for(const option of select.options){
    if(!option.textContent.toLocaleLowerCase('pt-BR').includes(query))continue;
    const checkbox=node('input'), row=node('label');checkbox.type='checkbox';checkbox.checked=option.selected;
    controls.push(checkbox);
    checkbox.onchange=()=>{option.selected=checkbox.checked;update();};
    row.append(checkbox,node('span',option.textContent));options.append(row);
   }
   if(!controls.length)options.append(node('p','Nenhum resultado.'));
   function update(){
    const n=selected(select).length;
    count.textContent=n+' de '+max+' selecionados';
    for(const control of controls)control.disabled=n>=max&&!control.checked;
   }
   update();
  };
  search.oninput=sync;
  return {group,sync};
 };
 const campaignPicker=picker('Campanhas',campaigns,6), targetPicker=picker('Destinos',targets,30);
 const channels=node('div');channels.className='neo-ux-choices';channels.setAttribute('role','group');channels.setAttribute('aria-label','Canal');
 for(const option of channel.options){
  const choice=node('button',option.textContent);choice.type='button';choice.setAttribute('aria-pressed',String(option.value===channel.value));
  choice.onclick=()=>{
   if(working||channel.value===option.value)return;
   channel.value=option.value;channel.onchange();
   for(const sibling of channels.children)sibling.setAttribute('aria-pressed',String(sibling===choice));
  };
  channels.append(choice);
 }
 channel.hidden=true;
 panes[0].append(channels,channel,campaignPicker.group,targetPicker.group);
 panes[1].append(label('Início em Brasília',from),label('Fim em Brasília',until),label('Máximo de ocorrências',limit));
 const alternative=node('details');alternative.hidden=!biometric;alternative.append(node('summary','Usar autenticador'),fallback);
 panes[3].append(grant,face,alternative);
 form.append(steps,title,...panes,buttons);
 list.className='neo-ux-records';form.className='neo-ux-wizard';
 root.append(open,form,status,list);container.append(root);
 let step=-1;
 const show=index=>{
  if(index!==3)clearProof();
  step=index;form.hidden=index<0;list.hidden=index>=0;open.hidden=index>=0||!enabled;
  if(index<0){if(!open.hidden)open.focus();return;}
  panes.forEach((pane,i)=>{pane.hidden=i!==index;pane.className='neo-ux-pane';});
  steps.replaceChildren(...headings.map((name,i)=>{const item=node('li',name);if(i===index)item.setAttribute('aria-current','step');return item;}));
  title.textContent=headings[index];title.focus();next.hidden=index===3;back.textContent=index===0?'Cancelar':'Voltar';
 };
 const terms=()=>{
  const ch=channel.value;
  const t={[ch]:selected(campaigns),targets:{[ch]:selected(targets)},from:autonomousUtc(from.value),until:autonomousUtc(until.value),max:Number(limit.value)};
  if(!t[ch].length||t[ch].length>6||!t.targets[ch].length||t.targets[ch].length>30||!Number.isInteger(t.max)||t.max<1||t.max>60||Date.parse(t.from)>=Date.parse(t.until)||Date.parse(t.until)>Date.now()+7*86400000||Date.parse(t.from)<Date.now()-300000)throw Error('invalid_scope');
  return t;
 };
 open.onclick=()=>show(0);
 back.onclick=()=>{if(!working)show(step-1);};
 next.onclick=()=>{
  if(step===0&&(!selected(campaigns).length||!selected(targets).length)){report('Selecione ao menos uma campanha e um destino.');return;}
  if(step===1){
   try{terms();}catch{report('Confira as datas em Brasília e informe de 1 a 60 ocorrências.');return;}
   panes[2].replaceChildren(...[
    ['Canal',channel.selectedOptions[0].textContent],
    ['Campanhas',[...campaigns.selectedOptions].map(x=>x.textContent).join(', ')],
    ['Destinos',[...targets.selectedOptions].map(x=>x.textContent).join(', ')],
    ['Período',from.value.replace('T',' ')+' a '+until.value.replace('T',' ')+' (Brasília)'],
    ['Limite',limit.value+' ocorrências']
   ].map(([name,value])=>{const card=node('div');card.append(node('strong',name),node('p',value));return card;}));
  }
  report('');show(step+1);
 };
 const selections=new Map();let previousChannel=channel.value;
 let generation=0;
 const call=async(phase,data={})=>{
  if(!root.isConnected)throw Error('detached');
  if(!enabled&&!['list','status_browser','revoke'].includes(phase))throw Error('autonomy_disabled');
  const {data:value,error}=await rpc('neo_campaign_autonomous_v1',{p_phase:phase,p_data:data});
  if(error||!root.isConnected)throw Error('autonomy_unavailable');
  return value;
 };
 const load=async()=>{
  const turn=++generation;grant.disabled=true;
  const ch=channel.value;
  campaigns.replaceChildren();targets.replaceChildren();campaignPicker.sync();targetPicker.sync();
  const options=await listOptions(ch);
  if(!root.isConnected||turn!==generation)return;
  for(const c of options.campaigns)if(uuid.test(c.campaign_id))add(campaigns,c.campaign_id,c.title);
  for(const target of options.targets)add(targets,target.id,target.name);
  const saved=selections.get(ch);
  for(const option of campaigns.options)option.selected=saved?.campaigns.includes(option.value)||false;
  for(const option of targets.options)option.selected=saved?.targets.includes(option.value)||false;
  campaignPicker.sync();targetPicker.sync();
  grant.disabled=!enabled||!campaigns.options.length||!targets.options.length;
 };
 const report=msg=>{if(root.isConnected)status.textContent=msg;};
 const refresh=async()=>{
  const records=await call('list');
  list.replaceChildren(...records.filter(x=>x.connection_id===connectionId).map(row=>{
   const li=node('li'), active=row.activated_at&&!row.revoked_at&&Date.parse(row.expires_at)>Date.now();
   li.append(node('p',(row.revoked_at?'Revogada':active?'Ativa':'Inativa')+' · '+String(row.remaining)+' ocorrências restantes'));
   if(active){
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
 let armedId=null,working=false;
 const clearProof=()=>{armedId=null;face.hidden=true;biometric?.cancel();};
 form.addEventListener('input',clearProof);
 const finish=async(id,proof)=>{
  const issued=await call('grant_confirm',{id,...(proof?{biometric_proof_id:proof}:{})});
  if(issued?.id!=null&&issued.id!==id)throw Error('autonomy_receipt_mismatch');
  if(issued.state==='active')show(-1);
  report(issued.state==='active'?'Autorização ativa. A execução respeitará o período, os destinos e a cota selecionados.':'Autorização indisponível.');
  await refresh();
 };
 face.onclick=async()=>{
  if(working||!armedId||!root.isConnected)return;
  const id=armedId;armedId=null;face.hidden=true;working=true;
  try{const proof=await biometric.complete();await finish(id,proof);}
  catch{report('Confirmação não concluída. Consulte a lista antes de tentar novamente.');}
  finally{working=false;}
 };
 channel.onchange=()=>{selections.set(previousChannel,{campaigns:selected(campaigns),targets:selected(targets)});previousChannel=channel.value;void load().catch(()=>report('Campanhas ou destinos indisponíveis.'));};
 const submit=async useBiometric=>{
  if(!enabled||step!==3||grant.disabled||working||armedId)return;
  clearProof();working=true;
  grant.disabled=channel.disabled=campaigns.disabled=targets.disabled=from.disabled=until.disabled=limit.disabled=true;
  try{
   const scope=terms();
   if(useBiometric&&!await biometric.ready()){report('Biometria indisponível nesta sessão. Você pode escolher o autenticador.');return;}
   const armed=await call('grant_arm',{connection_id:connectionId,terms:scope});
   if(armed.state!=='armed'||!uuid.test(armed.id))throw Error('autonomy_not_armed');
   if(useBiometric){
    await biometric.prepare(armed.id);
    armedId=armed.id;face.hidden=false;report('Toque em Confirmar com Face ID / biometria.');
   }else if(await challengeTotp()===true)await finish(armed.id);
  }catch{report('Não foi possível confirmar a concessão. Confira a lista antes de tentar de novo.');}
  finally{working=false;channel.disabled=campaigns.disabled=targets.disabled=from.disabled=until.disabled=limit.disabled=false;grant.disabled=!enabled||!campaigns.options.length||!targets.options.length;}
 };
 form.onsubmit=event=>{event.preventDefault();void submit(Boolean(biometric));};
 fallback.onclick=async()=>{
  if(!armedId){void submit(false);return;}
  if(working||step!==3||!root.isConnected)return;
  const id=armedId;clearProof();working=true;
  try{if(await challengeTotp()===true)await finish(id);}
  catch{report('Resultado indisponível. Confira a lista antes de tentar novamente.');}
  finally{working=false;}
 };
 show(-1);
 if(!enabled){form.hidden=true;report('Em homologação: novas autorizações ainda não estão liberadas.');}
 if(enabled)void load().catch(()=>report('Campanhas ou destinos indisponíveis.'));
 void refresh().catch(()=>report('Autorizações indisponíveis.'));
 return ()=>{clearProof();root.remove();};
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
