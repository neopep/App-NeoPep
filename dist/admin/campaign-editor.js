(() => {
 'use strict';
 const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // Real connection diagnostics are informational; they never authorize a dispatch.
 function campaignConnectView(health,commands,elapsed=0){
  const clock=Date.parse(health?.server_now)+elapsed;
  if(!Number.isFinite(clock)||!Array.isArray(health?.devices)||!Array.isArray(health?.connections))return [];
  const fresh=value=>{const age=clock-Date.parse(value);return Number.isFinite(age)&&age>=0&&age<70000;};
  return health.devices.filter(d=>d.state==='approved').map(d=>{
   const links=health.connections.filter(c=>c.device_id===d.id&&c.status!=='revoked');
   const online=fresh(d.last_seen);
   const connected=online&&links.length===1&&links[0].status==='connected'&&fresh(links[0].last_seen_at);
   const disconnected=online&&links.length===1&&links[0].status==='disconnected'&&fresh(links[0].last_seen_at);
   const command=Array.isArray(commands)?commands.find(c=>c.device_id===d.id):null;
   const commandState=command&&['queued','claimed'].includes(command.state)&&Date.parse(command.expires_at)<=clock?'expired':command?.state;
   return {id:d.id,label:d.label,online,whatsapp:connected?'connected':disconnected?'disconnected':'unknown',
    command:commandState,commandKind:command?.command||'reconnect',canRequest:Array.isArray(commands)&&links.length===1&&!['queued','claimed'].includes(commandState)};
  });
 }
 function mountCampaignConnectStatus({root,cloud,active=()=>true,onPoll}){
  const owner=cloud.user?.id;
  let stopped=false,busy=false,started=0,requesting=false,rows=[],health=null,commands=null,received=0;
  let nextPoll=0,failures=0;
  const pending=new Map();
  const current=()=>!stopped&&root.isConnected&&cloud.user?.id===owner&&Boolean(owner);
  const text=(tag,value,cls)=>{const node=document.createElement(tag);node.textContent=value;if(cls)node.className=cls;return node;};
  const stateLabels={connected:'WhatsApp conectado',disconnected:'WhatsApp desconectado',unknown:'WhatsApp sem confirmação'};
  const commandLabels={queued:'Reconexão aguardando o computador',claimed:'Reconexão em andamento',connected:'Última reconexão confirmada',failed:'Última reconexão falhou',expired:'Solicitação expirada'};
  function render(){
   if(!current()||!active())return;
   rows=campaignConnectView(health,commands,Math.max(0,Date.now()-received));
   const fragment=document.createDocumentFragment();
   if(!rows.length)fragment.append(text('p','Connect: conexão sem confirmação atual.','sub'));
   for(const row of rows){
    const line=document.createElement('div');line.className='inline-actions';
    line.append(text('span',row.label+' · Connect '+(row.online?'online':'offline')+' · '+stateLabels[row.whatsapp],'sub'));
    if(row.canRequest){
     const button=text('button','Reconectar','secondary');button.type='button';button.dataset.campaignReconnect=row.id;button.disabled=requesting;line.append(button);
    }
    fragment.append(line);
    const syncLabels={queued:'Atualização de grupos aguardando o computador',claimed:'Atualizando grupos',connected:'Grupos sincronizados',failed:'Atualização de grupos falhou',expired:'Atualização de grupos expirada'};
    const commandLabel=row.commandKind==='sync_groups'?syncLabels[row.command]:commandLabels[row.command];
    if(commandLabel)fragment.append(text('p',commandLabel,'sub'));
   }
   root.replaceChildren(fragment);
  }
  async function refresh(force=true){
   if(!current()||!active()||document.hidden)return;
   render();
   if(busy){if(Date.now()-started>30000){health=null;commands=null;render();}return;}
   if(!force&&Date.now()<nextPoll)return;
   busy=true;started=Date.now();
   const begin=performance.now();
   let calls=0,failed=false;
   const read=async action=>{calls++;return cloud.connectAdmin(action,{});};
   try{
    if(typeof cloud.connectAdmin!=='function')throw Error('unavailable');
    // Wait for both reads, even if one failed, before allowing another poll.
    const [next,requests]=await Promise.allSettled([read('health'),read('wa_reconnect_status')]);
    failed=next.status!=='fulfilled'||requests.status!=='fulfilled';
    if(current()&&active()){
     health=next.status==='fulfilled'?next.value:null;
     commands=health&&requests.status==='fulfilled'?requests.value:null;
     received=started;render();
    }
   }catch{failed=true;if(current()){health=null;commands=null;render();}}
   finally{
    failures=failed?Math.min(failures+1,2):0;
    const awaiting=Array.isArray(commands)&&commands.some(c=>['queued','claimed'].includes(c.state));
    nextPoll=Date.now()+(failed?15000*2**failures:awaiting?15000:30000);
    busy=false;
    try{onPoll?.({operation:'connect_diagnostics',transport:'supabase_rpc',calls,
     durationMs:performance.now()-begin,failed});}catch{}
   }
  }
  async function click(event){
   const button=event.target.closest?.('[data-campaign-reconnect]');
   if(!button||!root.contains(button)||!current()||!active()||requesting)return;
   const row=rows.find(d=>d.id===button.dataset.campaignReconnect&&d.canRequest);
   if(!row||!window.confirm('Solicitar reconexão da sessão salva no Connect '+row.label+'?'))return;
   requesting=true;button.disabled=true;
   const id=pending.get(row.id)||crypto.randomUUID();pending.set(row.id,id);
   try{
    const result=await cloud.connectAdmin('wa_reconnect_request',{id:row.id,request_id:id});
    if(!result?.id)throw Error('not confirmed');
    pending.delete(row.id);
    if(current()){commands=[...(commands||[]).filter(c=>c.device_id!==row.id),{device_id:row.id,state:result.state,command:'reconnect'}];render();}
   }catch{if(current())root.append(text('p','Solicitação não confirmada. Atualize ou tente novamente; a mesma chave será reutilizada.','sub'));}
   finally{requesting=false;if(current()){button.disabled=false;void refresh();}}
  }
  root.addEventListener('click',click);
  const visible=()=>{if(!document.hidden)void refresh();};
  document.addEventListener('visibilitychange',visible);
  const interval=setInterval(()=>{if(!current()){stop();return;}void refresh(false);},15000);
  function stop(){stopped=true;clearInterval(interval);root.removeEventListener('click',click);
   document.removeEventListener('visibilitychange',visible);}
  void refresh();return {refresh,stop};
 }
 function richHistoryGroups(rows){
  const grouped=new Map();
  for(const row of rows){
   const key=JSON.stringify([row.batch_id,row.connection_id??null,row.group_jid??row.id]);
   if(!grouped.has(key))grouped.set(key,{label:row.group_name||row.group_jid||'Grupo sem identificação nesta versão do servidor',rows:[]});
   grouped.get(key).rows.push(row);
  }
  return [...grouped.values()];
 }
 const states={eligible:'Elegível',stale:'Desatualizado',disconnected:'Desconectado',unavailable:'Indisponível'};
 const videoOriginal=mime=>['video/mp4','video/quicktime'].includes(mime);
 const originalLimit=mime=>mime==='text/plain'?5*1024*1024:50*1024*1024;
 const stableDraft=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const sameDraft=(saved,draft)=>{try{return stableDraft(typeof saved==='string'?JSON.parse(saved):saved)===stableDraft(draft);}catch{return false;}};
 // Reserved marker IDs preserve the editable general caption; only new explicit attachments are folded at send time.
 const generalCaptionPrefixes={separate:'01421000-',first:'01432001-',last:'01432002-'};
 const generalCaptionMode=block=>block?.type==='text'?Object.keys(generalCaptionPrefixes).find(mode=>String(block.id).startsWith(generalCaptionPrefixes[mode]))||null:null;
 const isGeneralCaption=block=>Boolean(generalCaptionMode(block));
 function generalCaptionPlan(blocks){
  const out=[],attachments=new Map(),attached=new Set();
  let error='';
  for(const block of blocks){
   const mode=generalCaptionMode(block);
   if(!mode||mode==='separate'){out.push(block);continue;}
   let pos=out.length-1,target=out[pos],slot=null;
   const caption=String(block.text||'').trim();
   if(target?.type==='product_draft'){
    const n=target.product_media?.length||0;if(n)slot=mode==='first'?0:n-1;
    else target=null;
   }else if(target?.type==='image'){
    if(mode==='first')while(pos>0&&out[pos-1]?.type==='image'&&(out[pos-1].album_id||null)===(target.album_id||null))pos--;
    target=out[pos];
   }else target=null;
   const key=target&&(slot===null?target.id:target.id+':'+slot);
   const individual=target?(slot===null?target.text:target.product_media[slot].caption):'';
   const combined=[String(individual||'').trim(),caption].filter(Boolean).join('\n\n');
   if(!key||attachments.has(key)||!caption||caption.length>1000||combined.length>1000||
    slot!==null&&/(https?:\/\/|www\.|\/storage\/v1\/|[?&](token|signature|apikey)=)/i.test(combined)){
    error='Confira a legenda geral: selecione uma foto válida, respeite o limite de 1.000 caracteres somados e não inclua links nas legendas do produto.';
    out.push(block);continue;
   }
   attachments.set(key,{caption,mode,combined});attached.add(block.id);
   if(slot===null)out[pos]={...target,text:combined,layout:'caption'};
   else out[pos]={...target,product_media:target.product_media.map((p,i)=>i===slot?{...p,caption:combined}:p)};
  }
  return {blocks:out,attachments,attached,error};
 }
 const originalExt=mime=>mime==='application/pdf'?'.pdf':mime==='video/quicktime'?'.mov':'.mp4';
 // iOS Photos can label an MP4 as QuickTime, or return a real MOV. Inspect
 // the container before normalizing the MIME; preserve QuickTime as MOV.
 async function selectedVideo(file){
  if(!file.size||file.size>originalLimit('video/mp4'))throw Error('O vídeo deve ter até 50 MB (arquivo selecionado: '+(file.size/1048576).toFixed(1)+' MB).');
  const bytes=await file.arrayBuffer(),head=new Uint8Array(bytes);
  const tag=offset=>String.fromCharCode(...head.subarray(offset,offset+4));
  if(head.length<16||tag(4)!=='ftyp')throw Error('Formato de vídeo incompatível. Selecione um arquivo MP4 ou MOV válido.');
  const size=new DataView(bytes).getUint32(0);
  if(size<16||size>head.length)throw Error('O arquivo de vídeo está incompleto. Selecione novamente.');
  const major=tag(8),brands=[major];
  for(let i=16;i+4<=Math.min(size,256);i+=4)brands.push(tag(i));
  const mime=major==='qt  '?'video/quicktime':'video/mp4';
  if(mime==='video/mp4'&&!brands.some(x=>/^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|cmfc|cmfs|hvc1|hev1)$/.test(x)))throw Error('Formato incompatível. Escolha MP4 ou MOV.');
  const name=(file.name||'video').replace(/\.[^.]+$/,'').slice(0,110)+originalExt(mime);
  return new File([bytes],name,{type:mime,lastModified:file.lastModified});
 }
 const labels={text:'Texto',image:'Imagem',file:'Documento',link:'Link',product:'Produto',product_draft:'Produto',document:'Biblioteca',community:'Comunidade · referência interna'};
 let stopOpen;
 const uuid=()=>crypto.randomUUID();
 const groupIdentity=id=>String(id).split(':').at(-1);
 const endpoint=(cloud,action,payload={})=>cloud.campaignEditor(action,payload);

 // Native album draft contract. No dispatch or automatic decomposition until the transport is homologated.
 function albumDraftIssue(blocks){
  const groups=new Map(),ids=new Set();
  for(const [i,b] of blocks.entries()){
   if(Object.prototype.hasOwnProperty.call(b,'album_id')){
    if(b.type!=='image'||!/^([a-f0-9]{8})(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(b.album_id||'')||
     !/^([a-f0-9]{8})(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(b.id||'')||String(b.text||'').length>1000)return 'INVALID_ALBUM';
    const rows=groups.get(b.album_id)||[];rows.push(i);groups.set(b.album_id,rows);ids.add(b.id);
   }
  }
  for(const id of ids)if(blocks.filter(b=>b.id===id).length!==1)return 'INVALID_ALBUM';
  for(const rows of groups.values())if(rows.length<2||rows.length>4||rows.at(-1)-rows[0]+1!==rows.length)return 'INVALID_ALBUM';
  return null;
 }
 const productMediaLimit=12;
 const productDraft=block=>block?.type==='product_draft'&&block.product_version===1;
 const hasProductDraft=blocks=>blocks.some(block=>block?.type==='product_draft');
 const productHold='Galeria privada: envio e agendamento deste formato aguardam autorização. Para o envio atual, adicione somente a referência pelo seletor Produto.';
 const productFlags=row=>[row.hidden?'Oculto':row.visibility&&row.visibility!=='public'?'Restrito':'Público',
  row.active===false?'Inativo':'',row.stock===0?'Sem estoque':''].filter(Boolean).join(' · ');
 function productOffer(row,now=Date.now()){
  const offer=row?.offer,base=Number(row?.price_cents),sale=Number(offer?.price_cents),stock=Number(row?.stock);
  const expiry=offer?.valid_until?Date.parse(offer.valid_until):null;
  if(!offer||row.visibility!=='public'||row.hidden||row.active!==true||!Number.isSafeInteger(stock)||stock<=0||
     !Number.isSafeInteger(base)||!Number.isSafeInteger(sale)||sale<1||sale>=base||
     Number(offer.original_price_cents)!==base||expiry!==null&&(!Number.isFinite(expiry)||expiry<=now))return null;
  return {sale,percentage:Math.floor((base-sale)*10000/base)/100,validUntil:offer.valid_until||null};
 }
 function hasNativeAlbum(blocks){return blocks.some(b=>Object.prototype.hasOwnProperty.call(b,'album_id'));}
 function usesNativeAlbum(blocks){return hasNativeAlbum(blocks)||blocks.some(b=>productDraft(b)&&b.album_native===true&&b.product_media?.length>1);}
 function moveAlbumBlock(blocks,index,direction){
  const to=index+direction;if(!blocks[index]||!blocks[to])return null;
  const a=blocks[index],b=blocks[to],next=blocks.slice();
  if(a.album_id&&a.album_id===b.album_id){[next[index],next[to]]=[next[to],next[index]];return next;}
  const range=i=>{const id=blocks[i].album_id;if(!id)return [i,i];let start=i,end=i;while(start>0&&blocks[start-1].album_id===id)start--;while(end+1<blocks.length&&blocks[end+1].album_id===id)end++;return [start,end];};
  const ar=range(index),br=range(to),left=ar[0]<br[0]?ar:br,right=ar[0]<br[0]?br:ar;
  next.splice(left[0],right[1]-left[0]+1,...blocks.slice(right[0],right[1]+1),...blocks.slice(left[0],left[1]+1));
  return albumDraftIssue(next)?null:next;
 }

 async function renderOfferBadge(source,pct){
  const local=URL.createObjectURL(source);
  try{
   const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=local;});
    if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error('Resolução inválida.');
   const scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   const edge=Math.min(canvas.width,canvas.height),diameter=edge*.22,r=diameter/2,margin=edge*.03,x=margin+r,y=margin+r;
   ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle='#161616';ctx.fill();ctx.lineWidth=Math.max(1,diameter*.025);ctx.strokeStyle='#ffdb37';ctx.stroke();
   ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#ffdb37';ctx.font='bold '+Math.max(5,diameter*.15)+'px sans-serif';ctx.fillText('OFERTA',x,y-r*.28,diameter*.83);
   ctx.fillStyle='#fff';ctx.font='bold '+Math.max(7,diameter*.25)+'px sans-serif';ctx.fillText('-'+pct+'%',x,y+r*.28,diameter*.85);
   return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Imagem indisponível.')),'image/jpeg',.9));
  }finally{URL.revokeObjectURL(local);}
 }

 function formatted(text){
  const syntax=/(\`\`\`[^\`]+\`\`\`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  return String(text||'').split(syntax).map(part=>{
   if(!/^(`{3}|\*|_|~)/.test(part)||!part.match(/^(\`\`\`[^\`]+\`\`\`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)$/))return e(part);
   if(part.startsWith('`'))return '<code>'+e(part.slice(3,-3))+'</code>';
   const tag={'*':'strong','_':'em','~':'s'}[part[0]];
   return '<'+tag+'>'+e(part.slice(1,-1))+'</'+tag+'>';
  }).join('');
 }

 // Keep the actual wire format unambiguous: media caption lives in text;
 // independent messages are real ordered text blocks, not a presentation flag.
 function mediaCaptionMode(blocks,index,mode,newId){
  const block=blocks[index];
  if(!block||!['image','file'].includes(block.type))return 'INVALID_MEDIA';
  const text=String(block.text||'');
  if(mode==='separate'){
   if(text.trim()&&blocks.length>=32)return 'BLOCK_LIMIT';
   if(text.trim()){
    let end=index+1;
    if(block.type==='image'){
     while(blocks[end]?.type==='image'&&(blocks[end].album_id||null)===(block.album_id||null))end++;
     if(block.album_id||isGeneralCaption(blocks[end])){
      while(isGeneralCaption(blocks[end]))end++;
     }else end=index+1;
    }
    blocks.splice(end,0,{id:newId(),type:'text',text});
   }
   block.text='';block.layout='separate';return null;
  }
  if(mode==='join'){
   const next=blocks[index+1];
   if(!next||next.type!=='text'||isGeneralCaption(next)||!String(next.text||'').trim())return 'NO_TEXT';
   const joined=[text,String(next.text)].filter(x=>x.trim()).join('\n\n');
   if(joined.length>1000)return 'CAPTION_LIMIT';
   block.text=joined;block.layout='caption';blocks.splice(index+1,1);return null;
  }
  return 'INVALID_MODE';
 }
 // Locally generated canvas covers are data URLs. Decode bytes without fetch:
 // img-src permits data: for previews, but connect-src intentionally does not.
 function localCoverBlob(source){
  if(typeof source!=='string'||!source.startsWith('data:'))return null;
  const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(source);
  if(!match||match[2].length>4*1024*1024)throw Error('A capa local não é uma imagem válida. Gere outra capa.');
  let raw;try{raw=atob(match[2]);}catch{throw Error('A capa local não pôde ser lida. Gere outra capa.');}
  if(!raw.length||raw.length>3*1024*1024)throw Error('A capa local está acima do limite.');
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  return new Blob([bytes],{type:match[1]});
 }
 async function referenceCoverBlob(reference,signal,origin){
  if(reference.coverBlob)return reference.coverBlob;
  const local=localCoverBlob(reference.image);
  if(local)return local;
  if(signal.aborted)throw Error('Editor fechado. Reabra a publicação.');
  let url;try{url=new URL(reference.image);}catch{throw Error('Capa indisponível. Selecione outra imagem.');}
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||!/^\/storage\/v1\/object\/sign\/(?:neo-campaign-images|neo-library|neo-campaign-thumbnails)\//.test(url.pathname))throw Error('Capa indisponível ou não autorizada.');
  try{
   const response=await fetch(url.href,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
   if(!response.ok)throw Error('cover_http');
   const blob=await response.blob();
   if(!/^image\/(jpeg|png|webp)$/.test(blob.type)||!blob.size||blob.size>10*1024*1024)throw Error('cover_invalid');
   return blob;
  }catch{throw Error('Não foi possível recuperar a capa autorizada. Reabra o material ou escolha outra capa. Seu rascunho foi mantido.');}
 }
 async function communityPhotoBlob(cloud,path,signal,origin){
  if(!path||signal.aborted||typeof cloud.communityPhotoURL!=='function')throw Error('Imagem da postagem indisponível.');
  const url=new URL(await cloud.communityPhotoURL(path));
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||!url.pathname.startsWith('/storage/v1/object/sign/neo-community/'))throw Error('Origem da imagem da comunidade não autorizada.');
  const response=await fetch(url.href,{signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
  if(!response.ok||Number(response.headers.get('content-length'))>10*1024*1024)throw Error('Não foi possível recuperar a imagem publicada.');
  const blob=await response.blob();
  if(!/^image\/(jpeg|png|webp)$/.test(blob.type)||!blob.size||blob.size>10*1024*1024)throw Error('Imagem publicada inválida ou acima do limite.');
  return blob;
 }
 const communitySummaryChoices=[['change','Variação de peso'],['days','Dias de acompanhamento'],['current','Peso atual'],['goal','Meta de peso'],['initial','Peso inicial'],['height','Altura'],['weights','Peso · últimos 3 registros'],['measures','Medidas · últimos 3 registros'],['journal','Diário · últimos 3 registros'],['doses','Aplicações · últimos 3 registros'],['protocols','Protocolos · últimos 3 registros'],['reminders','Lembretes · últimos 3 registros']];
 const communitySummaryCard=s=>{if(!s||typeof s!=='object')return '';const labels={change_kg:'Variação de peso',current_kg:'Peso atual',goal_kg:'Meta de peso',days:'Dias de acompanhamento',initial_kg:'Peso inicial',height_cm:'Altura'};const names={date:'Data',value:'Peso (kg)',fat:'Gordura (%)',waist:'Cintura (cm)',hip:'Quadril (cm)',chest:'Tórax (cm)',arm:'Braço (cm)',thigh:'Coxa (cm)',note:'Observações',wellbeing:'Bem-estar',energy:'Energia',sleep:'Sono (h)',appetite:'Apetite',water:'Hidratação (L)',activity:'Atividade (min)',product:'Produto',amount:'Quantidade',unit:'Unidade',site:'Local',name:'Nome',end:'Fim',status:'Status',title:'Título',time:'Horário',repeat:'Repetição',weekday:'Dia da semana',enabled:'Ativo'};const value=v=>v==null?'Sem registro':typeof v==='boolean'?(v?'Sim':'Não'):typeof v==='object'?e(JSON.stringify(v)):e(String(v));return `<div class="chat-summary"><strong>Meu resumo de evolução</strong><dl>${Object.entries(labels).filter(([key])=>Object.hasOwn(s,key)).map(([key,label])=>`<div><dt>${label}</dt><dd>${s[key]==null?'Sem registro':e(key.endsWith('_kg')?window.NeoCore.formatWeight(s[key]):Number(s[key]).toLocaleString('pt-BR'))+(key==='days'?' dias':key==='height_cm'?' cm':' kg')}</dd></div>`).join('')}</dl>${communitySummaryChoices.filter(([key])=>Array.isArray(s[key])).map(([key,label])=>`<details class="shared-records" open><summary>${label}</summary>${s[key].map(row=>`<dl>${Object.entries(row).filter(([k])=>!['id','protocolId','_revision'].includes(k)).map(([k,v])=>`<div><dt>${e(names[k]||k)}</dt><dd>${key==='weights'&&k==='value'&&v!=null?e(window.NeoCore.formatWeight(v)):value(v)}</dd></div>`).join('')}</dl>`).join('')||'<p>Sem registros</p>'}</details>`).join('')}<small>Retrato de ${e(s.as_of||'')} · Selecionado pelo autor</small></div>`};
 function communityTextBlocks(text){
  const out=[];let remaining=String(text||'').trim();
  while(remaining.length>2000){
   let end=remaining.lastIndexOf('\n',2000);if(end<1000)end=remaining.lastIndexOf(' ',2000);
   if(end<1000)end=2000;
   if(/[\uD800-\uDBFF]/.test(remaining[end-1]))end--;
   out.push({type:'text',text:remaining.slice(0,end)});remaining=remaining.slice(end).trimStart();
  }
  if(remaining)out.push({type:'text',text:remaining});
  return out;
 }
 function validLink(value){
  try{
   const url=new URL(value);
   return url.protocol==='https:'&&!url.username&&!url.password&&!/\/storage\/v1\/object\/(sign|authenticated)\//i.test(url.pathname)
    &&![...url.searchParams.keys()].some(key=>/^(token|signature|apikey|x-amz-)/i.test(key))&&url.href.length<=2000 ? url.href : '';
  }catch{return '';}
 }
 function linkFor(block){
  if(['product','product_draft'].includes(block.type))return '';
  if(block.type==='document')return new URL('/?material='+encodeURIComponent(block.ref)+'#comunidade',location.origin).href;
  if(block.type==='community')return new URL('/#comunidade',location.origin).href;
  return validLink(block.url);
 }
 async function prepareImage(file,quality){
  const native=/^image\/(jpeg|png|webp|avif)$/.test(file.type);
  const suffix=/\.(heic|heif)$/i.exec(file.name)?.[1].toLowerCase();
  const source=suffix&&!file.type.startsWith('image/')?new Blob([file],{type:'image/'+suffix}):file;
  const url=URL.createObjectURL(source);
  let bitmap;
  try{
   let image;
   try{
    image=await new Promise((resolve,reject)=>{
     const loader=new Image();loader.onload=()=>resolve(loader);loader.onerror=reject;loader.src=url;
    });
   }catch{if(typeof createImageBitmap==='function')try{image=bitmap=await createImageBitmap(source);}catch{}}
   if(!image)throw Error('Formato ilegível neste navegador. Exporte uma cópia em JPEG e tente novamente.');
   const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
   if(!width||!height||width*height>100000000)throw Error('Resolução da imagem acima do limite local.');
   if(quality==='original'&&native)return file;
   if(quality==='original')throw Error('Original indisponível para esse formato. Escolha HD ou Otimizada.');
   if(native&&file.size<=512000&&Math.max(width,height)<=1600)return file;
   const edge=quality==='hd'?2560:1600,scale=Math.min(1,edge/Math.max(width,height));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Não foi possível preparar a imagem.')),'image/jpeg',quality==='hd'?.91:.82));
  }finally{bitmap?.close();URL.revokeObjectURL(url);}
 }
 function storeMedia(mode,operation){
  return new Promise((resolve,reject)=>{
   const opening=indexedDB.open('neo-campaign-editor-media',1);
   opening.onupgradeneeded=()=>opening.result.createObjectStore('files');
   opening.onerror=()=>reject(opening.error);
   opening.onsuccess=()=>{
    const database=opening.result,txn=database.transaction('files',mode);
    let request;
    txn.oncomplete=()=>{database.close();resolve(request?.result);};
    txn.onerror=txn.onabort=()=>{database.close();reject(txn.error);};
    request=operation(txn.objectStore('files'));
   };
  });
 }

 const paths={
  search:'M15 15l5 5M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0',back:'M19 12H5m7-7-7 7 7 7',group:'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m9-12a3 3 0 1 1-6 0 3 3 0 0 1 6 0m5 5a3 3 0 0 1 4 3v4m-5-15a3 3 0 0 1 0 6',
  gear:'M3 6h18M3 12h18M3 18h18M7 4v4m10 2v4m-7 2v4',more:'M12 5v1m0 5v1m0 5v1',
  expand:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6',up:'M12 19V5m-6 6 6-6 6 6',plus:'M12 5v14M5 12h14',send:'m3 4 18 8-18 8 4-8-4-8Zm4 8h14',
  text:'M5 6h14M12 6v13m-4 0h8',photo:'M4 4h16v16H4zM4 16l5-5 4 4 2-2 5 5m-4-9h.01',
  video:'M3 5h13v14H3zM16 10l5-3v10l-5-3',file:'M6 3h8l4 4v14H6zM9 12h6m-6 4h5',link:'m10 13 4-4m-5 6-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 2a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-2 2',
  product:'M4 8h16v12H4zM8 8V6a4 4 0 0 1 8 0v2',book:'M12 6c-3-2-6-2-9-2v14c3 0 6 0 9 2 3-2 6-2 9-2V4c-3 0-6 0-9 2Zm0 0v14',
  clock:'M4 6h16v14H4zM8 3v5m8-5v5m-4 2v5l3 2',repeat:'M4 11a8 8 0 0 1 14-4l2 2m0-5v5h-5M20 13a8 8 0 0 1-14 4l-2-2m0 5v-5h5',
  audience:'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a7 7 0 0 1 14 0v2m1-8 2 2 3-4',
  save:'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-7h8v7',audio:'M10 4h4v10h-4zM7 10v3a5 5 0 0 0 10 0v-3m-5 8v3'
 };
 const icon=name=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
 const iconButton=(name,label,attrs='')=>`<button type="button" class="structured-icon" aria-label="${label}" title="${label}" ${attrs}>${icon(name)}</button>`;
 function whatsappReadiness(gates,groups){
  const rich=gates.whatsapp_rich;
  if(rich?.ready===true)return '';
  if(rich?.diagnosticError==='authorization'||rich?.enabled===false)
   return 'Publicação WhatsApp sem autorização neste ambiente.';
  if(rich?.diagnosticError==='server'||!rich)
   return 'Diagnóstico do servidor indisponível. Atualize antes de publicar.';
  const eligible=groups.some(group=>group?.state==='eligible');
  if(!eligible&&groups.some(group=>group?.state==='disconnected'))
   return 'WhatsApp desconectado. Confira o estado no NeoPep Connect.';
  if(!eligible&&(groups.length===0||groups.some(group=>group?.state==='stale')))
   return 'Sem grupos atualizados. Confira a sincronização no NeoPep Connect.';
  const recent=Array.isArray(gates.devices)?gates.devices.filter(device=>device?.ready===true):[];
  if(eligible&&rich.enabled===true&&recent.length===1&&/^\d+\.\d+\.\d+$/.test(recent[0].version||''))
   return 'Connect '+recent[0].version+' com sessão recente e grupos elegíveis. Confira a compatibilidade e a liberação no servidor.';
  return 'Publicação não liberada pelo servidor. Confira a autorização do destino e do dispositivo.';
 }
 function whatsappDiagnosticError(error){
  return error?.code==='42501'||[401,403].includes(Number(error?.status))?'authorization':'server';
 }
 const operationLabels={
  app_pause:['Pausar campanha','Suspende a campanha e preserva os registros existentes.','paused'],
  app_resume:['Retomar campanha','A retomada pode reativar entregas existentes. Confira o público e os horários antes de confirmar.','resumed'],
  app_archive:['Arquivar campanha','Disponível inicialmente para rascunhos sem histórico de envio.','archived'],
  app_delete:['Excluir campanha','Exclui a campanha elegível e seus rascunhos. Disponível inicialmente sem histórico de envio.','deleted'],
  app_delete_publication:['Excluir publicação','Exclui somente a publicação elegível. Disponível inicialmente sem histórico de envio.','deleted'],
  wa_archive:['Arquivar campanha WhatsApp','Disponível inicialmente para rascunhos sem histórico de envio.','archived'],
  wa_delete:['Excluir campanha WhatsApp','Exclui a campanha elegível e seus rascunhos. Disponível inicialmente sem histórico de envio.','deleted'],
  wa_delete_publication:['Excluir publicação WhatsApp','Exclui somente a publicação elegível sem histórico de envio.','deleted'],
  app_series_cancel:['Cancelar série App','Encerra as ocorrências elegíveis e conserva as ocorrências indicadas na revisão.','series_cancelled'],
  wa_series_pause:['Pausar série WhatsApp','Cancela mensagens aguardando ou reservadas. Envios iniciados podem terminar. A pausa não restaura automaticamente mensagens canceladas.','series_paused'],
  wa_series_cancel:['Cancelar série WhatsApp','Cancela as pendências elegíveis. Envios iniciados podem terminar.','series_cancelled'],
  app_series_create:['Criar série App','Cria somente rascunhos nas datas revisadas.','series_created'],
  app_series_replace:['Substituir série App','Substitui ocorrências elegíveis e cria novos rascunhos.','series_replaced'],
  wa_series_replace:['Substituir série WhatsApp','Cancela pendências elegíveis. Envios iniciados podem terminar.','series_replaced'],
  app_schedule_cancel:['Cancelar agendamento App','Cancela o agendamento revisado.','cancelled'],
  app_schedule_replace:['Substituir agendamento App','Registra o novo horário e cancela o lote anterior.','registered'],
  app_schedule_batch:['Agendar publicações App','Registra todos os agendamentos em uma única operação.','registered'],
  app_publish:['Publicar no App','Pode iniciar a exibição ou notificações autorizadas.','registered'],
  app_activate:['Ativar no App','Pode iniciar a exibição ou notificações autorizadas.','registered'],
  app_schedule:['Agendar no App','Registra a entrega no horário revisado.','registered'],
  publish:['Publicar no WhatsApp','Pode iniciar o envio aos destinos revisados.','registered'],
  schedule:['Agendar no WhatsApp','Registra os envios nos horários revisados.','registered'],
  schedule_batch:['Agendar publicações','Registra os envios do cronograma revisado.','registered'],
  recurrence:['Registrar recorrência','Registra as ocorrências apresentadas.','registered'],
  replace_schedule:['Substituir agendamento','Substitui o horário anterior pelo horário revisado.','registered'],
  cancel:['Cancelar agendamento','Cancela o envio pendente revisado.','cancelled'],
  pause:['Pausar campanha','Suspende a execução da campanha.','paused'],
  resume:['Retomar campanha','A retomada pode reativar entregas existentes.','resumed'],
  retry:['Recuperar envios elegíveis','Pode enviar novamente somente mensagens cuja falha tenha sido comprovada.','registered']
 };
 const seriesActions=new Set(['app_series_cancel','wa_series_pause','wa_series_cancel']);
 const draftManagement=new Set(['app_pause','app_resume','app_archive','app_delete','app_delete_publication',
  'wa_archive','wa_delete','wa_delete_publication']);
 const countLabels={closed:'Encerradas',retained:'Preservadas',waiting:'Aguardando',pending:'Pendentes',
  reserved:'Reservadas',processing:'Em processamento',sending:'Em envio',started:'Iniciadas',
  sent:'Enviadas',accepted:'Aceitas',delivered:'Entregues',failed:'Falhas',cancelled:'Canceladas',
  uncertain:'Resultado incerto'};
 const validCount=value=>Number.isSafeInteger(value)&&value>=0;
 const validRevision=value=>validCount(value)&&value>0&&value<=2147483647;
 const operationUuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
 function reviewedDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)||value.startsWith('0000'))return false;
  const date=new Date(value+'Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,16)===value;
 }
 const whatsappDelivery=new Set(['publish','schedule']);
 const hasReviewText=items=>Array.isArray(items)&&items.length>0&&
  items.every(value=>typeof value==='string'&&value.trim().length>0);
 const scheduleChanges=new Set(['app_schedule_cancel','app_schedule_replace']);
 const seriesChanges=new Set(['app_series_create','app_series_replace','wa_series_replace']);
 const isUuid=value=>typeof value==='string'&&operationUuid.test(value);
 const uniqueIds=items=>items.every(isUuid)&&new Set(items.map(value=>value.toLowerCase())).size===items.length;
 const validDates=dates=>Array.isArray(dates)&&dates.length>0&&dates.length<=24&&
  dates.every(reviewedDate)&&new Set(dates).size===dates.length;
 const validCounts=counts=>counts&&typeof counts==='object'&&!Array.isArray(counts)&&
  Object.keys(counts).length>0&&Object.values(counts).every(validCount);
 function matchesOperationReceipt(result,proposal,spec){
  if(!result||!spec[2]||(result.state!==spec[2]&&!(result.state==='registered'&&result.action===proposal.action)))return false;
  const action=proposal.action;
  if(scheduleChanges.has(action)||seriesChanges.has(action)||action==='app_schedule_batch'){
   if(result.state!==spec[2]||result.action!==action||result.campaign_id!==proposal.campaign_id)return false;
   if(action==='app_schedule_batch'){
    const receipts=result.publications;
    return result.publication_count===proposal.items.length&&Array.isArray(receipts)&&
     receipts.length===proposal.items.length&&uniqueIds(receipts.map(item=>item?.batch_id))&&
     uniqueIds(receipts.map(item=>item?.publication_id))&&proposal.items.every(expected=>
      receipts.some(item=>item.publication_id===expected.publication_id&&item.revision===expected.revision&&
       item.planned_local===expected.planned_local&&item.state==='registered'));
   }
   if(result.publication_id!==proposal.publication_id)return false;
   if(action==='app_schedule_cancel')return result.batch_id===proposal.batch_id&&result.revision===proposal.revision;
   if(action==='app_schedule_replace')return result.batch_id===proposal.id&&result.batch_id!==proposal.batch_id&&
    result.previous_batch_id===proposal.batch_id&&result.previous_revision===proposal.revision&&
    result.revision===proposal.revision+1&&result.planned_local===proposal.new_local;
   if(result.new_series_id!==proposal.id||result.created_count!==proposal.dates.length||!validCount(result.affected_count))return false;
   if(action==='app_series_create')return result.series_id===result.new_series_id&&result.affected_count===0&&result.retained_count===0;
   if(result.series_id!==proposal.series_id||result.new_series_id===proposal.series_id)return false;
   if(action==='app_series_replace')return result.affected_count===proposal.occurrence_counts.closed&&
    result.retained_count===proposal.occurrence_counts.retained;
   return result.affected_count===(proposal.message_counts.waiting??0)+(proposal.message_counts.leased??0)&&
    Array.isArray(result.publications)&&result.publications.length===result.created_count&&
    uniqueIds(result.publications.map(item=>item?.publication_id))&&uniqueIds(result.publications.map(item=>item?.batch_id))&&
    result.publications.every(item=>item.state==='registered');
  }
  if(seriesActions.has(proposal.action))return result.state===spec[2]&&result.action===proposal.action&&
   result.campaign_id===proposal.campaign_id&&result.series_id===proposal.series_id&&validCount(result.affected_count)&&
   (proposal.action==='app_series_cancel'||result.retained_count!==undefined?validCount(result.retained_count):true);
  if(whatsappDelivery.has(action)&&!isUuid(result.batch_id))return false;
  const stableFields=['action','campaign_id','publication_id','series_id','revision','proposal_id'];
  if(proposal.action==='cancel')stableFields.push('batch_id');
  return stableFields.every(key=>{
   const expected=key==='proposal_id'?proposal.id:proposal[key];
   return expected==null||!Object.hasOwn(result,key)||result[key]===expected;
  });
 }
 function proposalSummary(proposal,context,id,now=Date.now()){
  const {channel,campaignId,publicationId,revision}=context;
  const action=proposal?.action,spec=operationLabels[action];
  if(!Object.hasOwn(operationLabels,action)||action.startsWith('app_')!==(channel==='app')||
    proposal.id!==id||proposal.campaign_id!==campaignId)throw Error('Proposta incompatível.');
  const appBatch=action==='app_schedule_batch';
  const batch=appBatch||action==='schedule_batch';
  const scheduleChange=scheduleChanges.has(action),seriesChange=seriesChanges.has(action);
  const items=appBatch?proposal.items:proposal.publications;
  if(appBatch&&(!Array.isArray(items)||items.length<2||items.length>30||
    proposal.publication_count!==items.length||proposal.affected_publication_count!==items.length||
    !uniqueIds(items.map(item=>item?.publication_id))||
    items.some(item=>!validRevision(item?.revision)||!reviewedDate(item.planned_local)||
     !item.settings||!Array.isArray(item.blocks)||!item.blocks.length||typeof item.title!=='string'||!item.title.trim())))
   throw Error('A proposta não informa os horários e revisões do lote.');
  if(publicationId&&(proposal.publication_id||batch)){
   const reviewedItems=batch?items:[proposal];
   if(!Array.isArray(reviewedItems)||!reviewedItems.some(item=>item.publication_id===publicationId&&item.revision===revision))
    throw Error('Revise a publicação e a versão atuais.');
  }
  const deadline=Date.parse(proposal.expires_at);
  const series=seriesActions.has(action);
  if(((channel==='app'||series||seriesChange||draftManagement.has(action))&&(!Number.isFinite(deadline)||!/^[a-f0-9]{64}$/i.test(proposal.fingerprint||'')))||
    (proposal.expires_at!=null&&!(deadline>now)))throw Error('Proposta expirada ou incompleta.');
  const waDelivery=whatsappDelivery.has(action);
  if(waDelivery&&(!isUuid(proposal.publication_id)||!validRevision(proposal.revision)||
    !hasReviewText(proposal.destinations)||!hasReviewText(proposal.messages)||
    (action==='schedule'&&!reviewedDate(proposal.planned_local))))
   throw Error('Confira a publicação, os grupos, o conteúdo e o horário da proposta.');
  const management=draftManagement.has(action);
  const knownTitle=proposal.campaign_title||context.campaignTitle||(management?proposal.title:null);
  const expected=proposal.expected_state??(typeof proposal.expected_enabled==='boolean'?
   (proposal.expected_enabled?'Ativa':'Pausada'):null);
  const affected=proposal.affected_publication_count??proposal.affected_publications_count??
   (Array.isArray(proposal.affected_publications)?proposal.affected_publications.length:proposal.affected_publications);
  if(management&&(!knownTitle||typeof expected!=='string'||!expected.trim()||!Number.isInteger(affected)||affected<0||
    (action.endsWith('_delete_publication')&&(!operationUuid.test(proposal.publication_id||'')||!validCount(proposal.revision)))))
   throw Error('A proposta não informa todo o impacto da operação.');
  const counts=channel==='app'?proposal.occurrence_counts:proposal.message_counts;
  if(series&&(!operationUuid.test(proposal.series_id||'')||typeof proposal.title!=='string'||!proposal.title.trim()||
    typeof expected!=='string'||!expected.trim()||!Array.isArray(proposal.dates)||!proposal.dates.every(reviewedDate)||
    !counts||typeof counts!=='object'||Array.isArray(counts)||!Object.entries(counts).length||
    !Object.values(counts).every(validCount)||(channel==='app'&&
     (!validCount(counts.closed)||!validCount(counts.retained)||typeof proposal.draft_only!=='boolean'))))
   throw Error('A proposta não informa todo o impacto da série.');
  if((scheduleChange||seriesChange)&&(!isUuid(proposal.publication_id)||!validRevision(proposal.revision)||
    typeof expected!=='string'||!expected.trim()))
   throw Error('A proposta não informa a publicação e a revisão.');
  if(scheduleChange&&(!isUuid(proposal.batch_id)||!reviewedDate(proposal.planned_local)||
    (action==='app_schedule_replace'&&(!reviewedDate(proposal.new_local)||proposal.new_local===proposal.planned_local))))
   throw Error('A proposta não informa o lote e os horários.');
  if(seriesChange){
   const create=action==='app_series_create';
   if(!validDates(proposal.dates)||(!create&&!isUuid(proposal.series_id))||
     (!create&&(!validDates(proposal.previous_dates)||!validCounts(counts)))||
     (channel==='app'&&(proposal.draft_only!==true||proposal.new_count!==proposal.dates.length||
      (!create&&(!validCount(counts.closed)||!validCount(counts.retained)))))||
     (channel==='whatsapp'&&(!Array.isArray(proposal.destinations)||!proposal.destinations.length||
      proposal.destinations.some(group=>typeof group!=='string'||!group.trim())||
      !Array.isArray(proposal.messages)||!proposal.messages.length)))
    throw Error('A proposta não informa todo o impacto da série.');
  }
  const publication=proposal.publication_title||
   context.publications?.find(item=>item.id===proposal.publication_id)?.title||proposal.title||proposal.publication_id;
  const when=value=>typeof value==='string'?value.replace('T',' ')+' (São Paulo)':'';
  const content=item=>[
   item.title||(appBatch?item.publication_id:null),when(item.planned_local),
   appBatch&&validCount(item.revision)?'Revisão: '+item.revision:null,
   ...(waDelivery?[]:[...(item.destinations||[]),...(item.messages||[])])
  ].filter(Boolean).join(' · ');
  return {spec,deadline,destructive:scheduleChange||seriesChange||action.includes('delete')||action.endsWith('_archive')||series,
   details:[
    knownTitle&&'Campanha: '+knownTitle,
    proposal.publication_id&&'Publicação: '+publication,
    Number.isInteger(proposal.revision)&&'Revisão: '+proposal.revision,
    expected&&'Estado esperado: '+expected,
    Number.isInteger(affected)&&'Publicações afetadas: '+affected,
    Number.isFinite(deadline)&&'Expira às '+new Date(deadline).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (São Paulo)',
    proposal.series_id&&'Série: '+(proposal.title||proposal.series_id),
    proposal.draft_only===true&&'Somente rascunhos são afetados.',
    ...((series||seriesChange)&&counts?Object.entries(counts).map(([state,count])=>(Object.hasOwn(countLabels,state)?countLabels[state]:state)+': '+count):[]),
    ...((series||seriesChange)&&Array.isArray(proposal.dates)?proposal.dates.map(when):[]),
    ...((seriesChange&&Array.isArray(proposal.previous_dates))?proposal.previous_dates.map(value=>'Data anterior: '+when(value)):[]),
    proposal.new_local&&'Novo horário: '+when(proposal.new_local),
    proposal.batch_id&&'Lote: '+proposal.batch_id,
    ...[proposal,...(items||[])].map(content),
    ...(waDelivery?proposal.destinations.map(group=>'Grupo: '+group):[]),
    ...(waDelivery?proposal.messages.map((message,index)=>'Mensagem '+(index+1)+': '+message):[]),
    ...(appBatch?items.flatMap(item=>[
     'Público de '+item.title+': '+item.settings.audience,
     item.settings.audience==='users'?null:(item.settings.targets||[]).join(', '),
     item.settings.popup_enabled?'Pop-up ativo':'Sem pop-up',
     item.settings.push_requested?'Push solicitado':'Sem push',
     item.settings.ends_local&&'Encerramento: '+when(item.settings.ends_local),
     ...item.blocks.map(block=>[block.text,block.url].filter(Boolean).join(' · '))
    ]):[]),
    ...(proposal.weekly_dates||[]).map(when),
    proposal.settings&&('Público: '+proposal.settings.audience+' · '+(proposal.settings.popup_enabled?'Pop-up ativo':'Sem pop-up')+
     ' · '+(proposal.settings.push_requested?'Push solicitado':'Sem push')),
    ...(proposal.settings?.audience==='users'?[]:proposal.settings?.targets||[]),
    proposal.push_body&&'Notificação: '+proposal.push_body,
    ...(proposal.blocks||[]).map(block=>[block.text,block.url].filter(Boolean).join(' · '))
   ].filter(Boolean)};
 }

 async function reviewConnectOperation(cloud,context,trigger){
  const {channel,current,onSaved}=context;
  if(!cloud.campaignOperationAvailable?.(channel)||!current())return;
  const id=window.prompt('Informe o ID da proposta do Connect AI.')?.trim().toLowerCase();
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id||'')||!current())return;
  const call=phase=>cloud.campaignOperationBrowser(phase,id,channel);
  const initial=await call('status');
  if(!current())return;
  if(initial?.state!=='pending')throw Error(initial?.state==='expired'?'Proposta expirada.':'Proposta indisponível ou já registrada.');
  const proposal=await call('review');
  if(!current())return;
  const {spec,deadline,destructive,details}=proposalSummary(proposal,context,id);
  const dialog=document.createElement('dialog');
  dialog.className='neo-connect-operation-review';
  dialog.setAttribute('aria-label',spec[0]);
  const heading=document.createElement('h3');
  heading.textContent=spec[0];
  const summary=document.createElement('ul');
  for(const detail of details){
   const row=document.createElement('li');
   row.textContent=detail;
   summary.append(row);
  }
  const effects=document.createElement('p');
  effects.textContent=spec[1];
  const status=document.createElement('p');
  status.setAttribute('role','status');
  const confirm=document.createElement('button'), close=document.createElement('button');
  confirm.type=close.type='button';
  confirm.className=destructive?'danger':'primary';
  confirm.textContent=spec[0]+' com TOTP';
  close.className='secondary';
  close.textContent='Voltar';
  const actions=document.createElement('div');
  actions.className='inline-actions';
  actions.append(confirm);
  actions.append(close);
  dialog.append(heading,summary,effects,status,actions);
  document.body.append(dialog);
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('cancel',event=>{if(close.disabled)event.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();if(current()&&trigger.isConnected)trigger.focus();},{once:true});
  const reviewOpen=()=>dialog.open&&current();
  const valid=()=>reviewOpen()&&(!Number.isFinite(deadline)||deadline>Date.now());
  const completed=result=>matchesOperationReceipt(result,proposal,spec);
  confirm.addEventListener('click',async()=>{
   if(confirm.disabled)return;
   if(!valid()){status.textContent='Proposta expirada ou sessão alterada.';confirm.disabled=true;return;}
   confirm.disabled=close.disabled=true;
   let retry=false;
   try{
    let result;
    try{result=await cloud.confirmCampaignOperation(id,channel,valid);}
    catch{
     if(!reviewOpen())throw Error('Sessão ou revisão alterada.');
     result=await call('status');
     if(!completed(result))throw Error('Confirmação não registrada. Consulte a Central antes de revisar novamente.');
    }
    if(!current()||!dialog.open)return;
    if(result===null){retry=true;return;}
    if(!completed(result))throw Error('Não foi possível confirmar o recibo.');
    dialog.close();
    onSaved?.();
   }catch(error){if(current()&&dialog.open)status.textContent=error.message;}
   finally{close.disabled=false;if(retry&&valid())confirm.disabled=false;}
  });
  dialog.showModal();
  close.focus();
 }
 function open({cloud,row={},channel='whatsapp',remote=null,trigger,onSaved,onConnect,fresh=false,readOnly=false,previewBlocks=[],previewImages=new Map(),onEdit,previewModes,publication=null,onClosed}){
  const account=cloud.user?.id;
  const staging=window.NEO_CONFIG?.campaignTestEnabled===true;
  const testApp=staging&&channel==='app';
  const officialWA=window.NEO_CONFIG?.campaignOfficialCentralEnabled===true&&channel==='whatsapp'&&Boolean(publication);
  const testWA=(staging&&channel==='whatsapp')||officialWA;
  const authorizedDestination=()=>officialWA?gates.whatsapp_rich?.destination:gates.whatsapp_test?.destination;
  const officialDestinations=()=>officialWA&&Array.isArray(gates.whatsapp_rich?.destinations)?gates.whatsapp_rich.destinations:[];
  const groupSelectable=id=>!testWA||(officialWA?officialDestinations().includes(id):id===authorizedDestination());

  if(!account)return;
  stopOpen?.();
  const source=remote?remote.source_id:(row.id||null);
  const key='neo-campaign-editor:'+account+':'+channel+':'+(publication?publication.campaignId+':'+publication.id:(remote?.editor_id||source||'new'));
  const initial={title:row.title||'',blocks:row.whatsapp_message||row.body?[{id:uuid(),type:'text',text:row.whatsapp_message||row.body}]:[],
   groups:publication?.destination?[publication.destination]:[],timezone:'America/Sao_Paulo',planned_local:'',audience:'all'};
  const recovered=()=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
  const local=fresh||readOnly?null:recovered();
  const state=local&&(!remote||local.revision>=remote.revision)?local:{
   editorId:remote?.editor_id||publication?.id||uuid(),revision:remote?.revision||0,remoteId:remote?.productRemote&&publication?publication.id:remote?.campaign_id||null,
   draft:remote?.draft||initial,productRemote:remote?.productRemote===true,productSavedDraft:remote?.productRemote?JSON.stringify(remote.draft):null
  };
  const draft=state.draft;
  if(readOnly&&previewBlocks.length)draft.blocks=previewBlocks;
  if(readOnly&&previewModes){const model=previewModes('web');draft.blocks=model.blocks;previewImages=model.images;}
  if(channel==='app')draft.groups=[];
  const advancedApp=channel==='app'&&Boolean(publication);
  const defaultsApp=()=>({audience:draft.audience==='all'?'all':'plan',targets:draft.audience==='all'?[]:[draft.audience||'free'],popup_enabled:true,push_requested:false,frequency_hours:24,max_views:1,priority:0,weekdays:[0,1,2,3,4,5,6],opens_at:'00:00',closes_at:'24:00',ends_local:''});
  const settingsApp=()=>({...defaultsApp(),...(draft.app_settings||{})});
  function appSettingsPane(){
   const a=settingsApp(),week=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
   const info=(label,text)=>`<details class="campaign-field-help"><summary aria-label="${label}">i</summary><p>${text}</p></details>`;
   const intervals=[[1,'1 hora'],[6,'6 horas'],[12,'12 horas'],[24,'24 horas'],[48,'48 horas'],[168,'7 dias']];
   const custom=!intervals.some(([value])=>value===a.frequency_hours);
   const priorities=[[0,'Baixa'],[50,'Normal'],[100,'Alta']];
   if(!priorities.some(([value])=>value===a.priority))priorities.push([a.priority,'Valor atual ('+a.priority+')']);
   return `${testApp?'<p class="sub">Somente contas autorizadas em Teste recebem o pop-up. O push fica registrado para revisão.</p>':''}
    <fieldset><legend>Quem vai receber?</legend>
    <label>Público<select name="app_audience">${[['all','Todos'],['plan','Planos'],['segment','Segmentos']].map(([v,n])=>`<option value="${v}" ${a.audience===v?'selected':''}>${n}</option>`).join('')}</select></label>
    <fieldset data-app-users hidden><legend>Usuários selecionados</legend>
     <label>Nome ou e-mail<input type="search" name="app_user_search" maxlength="100"></label>
     <button type="button" class="secondary" data-editor="app_user_search">Buscar usuários</button>
     <p data-app-user-count role="status"></p><div data-app-user-selected></div><div data-app-user-results></div>
     <button type="button" class="secondary" data-editor="app_user_more" hidden>Próxima página</button>
    </fieldset>
    <fieldset data-app-plans hidden><legend>Planos cadastrados</legend><div data-app-plan-options></div><p role="status" data-app-plan-status></p></fieldset>
    <fieldset data-app-segments hidden><legend>Segmentos</legend>${[['recent','Cadastros recentes','Contas que entraram recentemente.'],['established','Cadastros antigos','Contas com cadastro mais antigo.'],['community','Membros da comunidade','Contas que participam da Comunidade.']].map(([v,n,description])=>`<label class="check"><input type="checkbox" name="app_segment" value="${v}" ${a.targets.includes(v)?'checked':''}> ${n}</label>${info('Sobre '+n,description)}`).join('')}</fieldset></fieldset>
    <fieldset><legend>Como deseja publicar?</legend>
    <label class="check"><input type="checkbox" name="app_popup" ${a.popup_enabled?'checked':''}> Mostrar dentro do aplicativo</label>
    <label class="check"><input type="checkbox" name="app_push" ${a.push_requested?'checked':''}> Enviar notificação push</label>
    ${info('Sobre notificação push','Usa somente dispositivos autorizados e depende da disponibilidade do processamento no ambiente.')}</fieldset>
    <fieldset><legend>Regras de exibição</legend>
    <div data-app-popup-rules hidden>
    <label>Mostrar quantas vezes por usuário<input type="number" name="app_views" min="1" max="100" value="${a.max_views}"></label>${info('Sobre limite por conta','Quantidade máxima de exibições por usuário.')}
    <div data-app-frequency hidden><label>Repetir após<select name="app_frequency_choice">${intervals.map(([v,n])=>`<option value="${v}" ${v===a.frequency_hours?'selected':''}>${n}</option>`).join('')}<option value="custom" ${custom?'selected':''}>Personalizado</option></select></label>
    <label data-app-frequency-custom hidden>Horas<input type="number" name="app_frequency" min="1" max="8760" value="${a.frequency_hours}"></label>${info('Sobre intervalo','Tempo mínimo antes de mostrar novamente para a mesma conta.')}</div>
    <label>Prioridade<select name="app_priority">${priorities.map(([v,n])=>`<option value="${v}" ${v===a.priority?'selected':''}>${n}</option>`).join('')}</select></label>${info('Sobre prioridade','Define qual publicação aparece primeiro quando há várias disponíveis.')}
    <details><summary>Configurações avançadas</summary>
    <div class="form-grid"><label>A partir das<input type="time" name="app_open" value="${e(a.opens_at)}"></label><label>Até (vazio = meia-noite)<input type="time" name="app_close" value="${e(a.closes_at==='24:00'?'':a.closes_at)}"></label></div>
    <div class="inline-actions">${week.map((n,i)=>`<label class="check"><input type="checkbox" name="app_day" value="${i}" ${a.weekdays.includes(i)?'checked':''}> ${n}</label>`).join('')}</div></details></div>
    <label>Disponível até<input type="datetime-local" name="app_end" value="${e(a.ends_local)}"></label>${info('Sobre encerramento','Após esta data, a publicação deixa de ficar disponível.')}</fieldset>`;
  }
  const dialog=document.createElement('dialog');
  dialog.className='neo-structured-editor';dialog.dataset.channel=channel;
  dialog.setAttribute('aria-labelledby','neo-campaign-structured-title');
  const pane=(name,title,body)=>`<section class="structured-pane" data-editor-pane="${name}" aria-label="${title}" hidden><h3>${title}</h3>${body}</section>`;
  const tile=(name,label,target,disabled=false)=>`<button type="button" data-pane-open="${target}" ${disabled?'disabled':''}>${icon(name)}<span>${label}</span></button>`;
  const tools=readOnly?'':`
   <aside class="structured-sheet" data-editor-sheet hidden>
    <div class="structured-sheet-top"><button type="button" class="text-btn" data-pane-open="menu">Ferramentas</button><button type="button" class="text-btn" data-editor="sheet_close">Fechar painel</button></div>
    ${pane('menu','Adicionar ou configurar',`<div class="structured-tiles">
      ${tile('text','Texto','compose')}${tile('photo','Foto','photo')}${tile('video','Vídeo','video')}${tile('file','Documento','file')}${tile('link','Link','link')}
      ${tile('product','Produto','product')}${tile('book','Biblioteca','document')}${channel==='whatsapp'?tile('group','Grupos','groups'):tile('audience','Público','audience')}${tile('clock','Agendar','schedule')}
      ${channel==='whatsapp'&&!testWA?tile('repeat','Recorrência','recurrence'):''}${tile('gear','Ajustes','settings')}${tile('audio','Áudio indisponível','audio',true)}
      ${tile('group','Comunidade','community')}${tile('more','Destinos','destinations')}
    </div>`)}
    ${pane('settings','Configurações',`${publication?.paused?'<p class="central-pause-notice">Campanha desligada. Volte à Central para reativar.</p>':''}<label>${publication?'Nome da publicação':'Nome da campanha'}<input name="title" maxlength="120" value="${e(draft.title)}"></label><button type="button" class="secondary" data-editor="name_continue">Salvar nome e continuar</button><p class="sub" data-structured-connection role="status">Conexão ainda não verificada.</p>
     <div class="inline-actions">${publication?'':'<button type="button" class="secondary" data-editor="fresh">Novo rascunho</button>'}${channel==='whatsapp'&&!publication?'<button type="button" class="secondary" data-editor="cross">Criar versão App</button>':''}</div>`)}
    ${channel==='app'?pane('audience','Públicos, planos e exibição',advancedApp?appSettingsPane():testApp?'<p>Somente as contas de homologação autorizadas no servidor. Esta campanha não envia push.</p>':'<label>Público App<select name="audience"><option value="all">Todos</option><option value="free">Free</option><option value="premium">Premium</option></select></label><label class="check"><input name="push" type="checkbox"> Solicitar push App para contas com consentimento</label>'):
    pane('groups','Grupos sincronizados','<div class="inline-actions"><button type="button" class="secondary" data-editor="groups">Atualizar grupos e diagnóstico</button><button type="button" class="secondary" data-editor="connect">Abrir NeoPep Connect</button></div><label class="central-search editor-search"><input name="group_search" type="search" aria-label="Pesquisar grupo ou conexão" placeholder="Pesquisar grupo ou conexão"><span class="search-decoration" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg></span></label><div data-editor-connect-status role="status" aria-live="polite"><p class="sub">Verificando conexão…</p></div><p class="sub" data-editor-group-count></p><div data-editor-groups></div>')}
    ${pane('photo','Foto','<label>Modo da imagem<select name="layout"><option value="caption">Com legenda</option><option value="separate">Sem legenda / texto em outra mensagem</option></select></label><label>Qualidade local<select name="photo_quality"><option value="optimized">Otimizada</option><option value="hd">HD</option><option value="original">Original (quando legível)</option></select></label><button type="button" class="secondary" data-editor="hd" aria-label="Alternar qualidade da foto">HD</button><p class="sub">Escolha o modo de envio. O texto separado será uma mensagem independente. Salve e confira a prévia antes de publicar.</p><button type="button" class="secondary" data-editor="choose_image">Selecionar foto</button>'+ ('<button type="button" class="secondary" data-editor="choose_album">Selecionar várias fotos (2–4)</button>'+ (channel==='whatsapp'?'<p class="sub">Selecione 2–4 fotos para enviar agrupadas em álbum nativo. Requer Connect 0.2.33.</p>':'')))}
    ${pane('file','Documento','<label>Modo do anexo<select name="file_layout"><option value="caption">Com legenda</option><option value="separate">Sem legenda / texto em outra mensagem</option></select></label><button type="button" class="secondary" data-editor="choose_document">Escolher PDF ou TXT</button>')}
    ${pane('video','Vídeo','<label>Modo do vídeo<select name="video_layout"><option value="caption">Com legenda</option><option value="separate">Sem legenda / texto em outra mensagem</option></select></label><p class="sub">MP4 ou MOV de até 50 MB. O original será preservado. No WhatsApp, o Connect prepara uma cópia MP4 para reprodução nativa, sem cortes. Se não for possível, o vídeo não será enviado como documento.</p><button type="button" class="secondary" data-editor="choose_video">Selecionar vídeo</button><p class="sub" data-video-select-status role="status" aria-live="polite"></p>')}
    <input type="file" name="media" accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime,text/plain" hidden>
    ${pane('link','Link','<label>Link HTTPS<input name="link" type="url" maxlength="2000"></label><button type="button" class="secondary" data-editor="link">Adicionar link</button>')}
    ${pane('catalog','Referências','<div class="central-search editor-search"><input name="catalog_search" type="search" maxlength="100" aria-label="Buscar referências" placeholder="Buscar referências"><button type="button" class="structured-icon" data-editor="catalog_search" aria-label="Buscar referências" title="Buscar referências"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg></button></div><div class="structured-catalog-tools"><button type="button" class="secondary" data-editor="prepare_thumbs" hidden>Preparar miniaturas faltantes</button><p class="sub" data-catalog-thumb-status role="status"></p></div><div data-editor-catalog></div><p class="sub">As referências preservam as permissões de acesso e consentimento.</p>')}
    ${pane('community_share','Publicação da Comunidade','<div data-community-share-preview></div><div class="inline-actions"><button type="button" class="secondary" data-editor="community_reference">Manter referência à publicação</button><button type="button" class="primary" data-editor="community_import">Importar texto e imagem editáveis</button></div><p class="sub">Use a referência para manter o acesso restrito à Comunidade. Para republicar conteúdo a outro público, confirme a autorização do autor. Nenhuma mensagem será enviada nesta etapa.</p><p class="sub" role="status" data-community-share-status></p>')}
    ${pane('library_share','Como deseja compartilhar?','<p class="sub" data-library-share-name></p><div class="inline-actions"><button type="button" class="secondary" data-editor="library_share_cover">Capa + link</button><button type="button" class="secondary" data-editor="library_share_preview" disabled>Prévia curta + link</button><button type="button" class="secondary" data-editor="library_share_original" disabled>Arquivo original</button></div><div data-library-share-policy hidden class="monitor-block"><strong>Compartilhamento em campanhas</strong><p class="sub" data-library-member-download></p><label>Autorização deste arquivo<select data-library-share-mode><option value="cover">Somente capa + link</option><option value="preview">Somente prévia curta + link</option><option value="original">Permitir arquivo completo</option></select></label><button type="button" class="secondary" data-editor="library_permission_apply">Salvar autorização</button><p class="sub">Esta opção não altera o download dos membros. Arquivos enviados ao WhatsApp podem ser salvos pelos destinatários.</p></div><div data-library-share-video></div><p class="sub" data-library-share-status role="status"></p>')}
    ${pane('file_help','Envio de arquivos','<p>O envio de arquivos originais e prévias em vídeo depende da liberação no servidor e de um NeoPep Connect compatível. O documento pode permanecer no rascunho sem ser enviado.</p><p>Use Capa + link para materiais disponíveis na Biblioteca. Para liberar a modalidade de arquivo, confira a configuração do canal e os dispositivos autorizados.</p><button type="button" class="secondary" data-editor="connect">Abrir NeoPep Connect</button>')}
    ${pane('schedule','Publicação e horário','<label>Horário planejado (São Paulo)<input name="planned_local" type="datetime-local" value="'+e(draft.planned_local)+'"></label>'+ (channel==='whatsapp'&&publication?'<details><summary>Aguardar conexão por até</summary><p class="sub">ⓘ Se o WhatsApp estiver indisponível, o envio poderá começar após o horário programado.</p><label>Prazo<select name="wait_minutes"><option value="">Política atual</option><option value="15">15 minutos</option><option value="30">30 minutos</option><option value="60">1 hora</option><option value="360">6 horas</option><option value="1440">24 horas</option><option value="0">Até reconectar</option></select></label></details>':'')+'<p data-editor-summary class="sub"></p><div class="inline-actions"><button type="button" class="secondary" data-editor="schedule" disabled>Agendar</button><button type="button" class="secondary" data-editor="simulate">Ver prévia</button><button type="button" class="primary" data-editor="publish_now_panel">Publicar agora</button></div><div class="structured-issues" data-editor-issues role="status"></div><section class="structured-campaign-preparation" data-campaign-preparation hidden><strong data-campaign-progress-label role="status">Preparando campanha…</strong><progress data-campaign-progress aria-label="Progresso da preparação"></progress><small class="sub" data-campaign-progress-count></small><small class="sub">Nenhuma mensagem é enviada antes da confirmação.</small></section><p role="status" class="sub" data-editor-simulation></p><p class="sub">A prévia não envia mensagens. '+(channel==='app'?'Confira público, exibição e horário antes de confirmar.':'Escolha os grupos autorizados e confirme o envio.')+'</p><p class="sub" data-dispatch-gate></p>')}
    ${pane('confirmation','Confirmar campanha','<p data-confirm-question></p><p class="sub" data-confirm-summary></p><p class="structured-confirm-content" data-confirm-content></p><button type="button" class="primary" data-editor="confirm_dispatch">Confirmar</button> <button type="button" class="secondary" data-editor="sheet_close">Voltar à composição</button>')}
    ${channel==='whatsapp'&&!testWA?pane('recurrence','Recorrência','<label>Ocorrências semanais<input name="weekly_count" type="number" min="1" max="6" step="1" value="1"></label>'):''}
    ${pane('format','Formatação do trecho selecionado','<div class="inline-actions"><button type="button" class="secondary" data-format="*" aria-label="Aplicar negrito">Negrito</button><button type="button" class="secondary" data-format="_" aria-label="Aplicar itálico">Itálico</button><button type="button" class="secondary" data-format="~">Riscado</button><button type="button" class="secondary" data-format="&#96;">Monoespaçado</button></div>')}
    ${pane('destinations','Acompanhar destinos','<button type="button" class="secondary" data-editor="dispatch_status">Atualizar tentativas</button><div data-dispatch-results></div>')}
   </aside>`;
  dialog.innerHTML=`
   <header class="structured-header" ${publication?'title="'+e(publication.title)+' › '+e(draft.title||'Nova publicação')+'"':''}>
    ${iconButton('back','Voltar','data-editor="close" autofocus')}<span class="structured-avatar">${icon('group')}</span>
    <div><h2 id="neo-campaign-structured-title">${channel==='app'?'Rascunho App':e(row.group_name||(publication?'Publicação WhatsApp':'Grupo de exemplo'))}</h2>
    ${!readOnly&&channel==='whatsapp'?'<button type="button" class="text-btn structured-group-more" data-pane-open="groups" data-selected-groups>Selecionar grupos</button>':''}
    <p class="sub">${officialWA?'Campanha oficial · WhatsApp · Prévia':'Simulação de campanha · '+(channel==='app'?'App':'WhatsApp')+(staging?' · TESTE':'')}</p></div>
    ${readOnly?(onEdit?iconButton('gear','Editar conteúdo','data-editor="edit_preview"'):''):iconButton('save','Registrar rascunho na Central','data-editor="save"')}
   </header>
   <main class="neo-structured-scroll"><h3 class="structured-campaign-name" ${publication?'data-parent-campaign="'+e(publication.title)+'"':''} data-campaign-name>${e(draft.title)}</h3><div class="neo-structured-preview" aria-label="${channel==='app'?'Prévia da notificação no aplicativo':'Conversa simulada'}" data-editor-preview></div>${readOnly?'':'<section class="structured-visual-review" data-visual-review hidden><p class="sub">Prévia visual · nenhuma publicação enviada</p><div class="inline-actions"><button type="button" class="secondary" data-editor="end_visual_review">Voltar à edição</button><button type="button" class="secondary" data-editor="review_schedule">Agendar</button><button type="button" class="primary" data-editor="review_publish">Publicar agora</button></div></section>'}<div class="structured-live" data-editor-live hidden></div></main>
   ${readOnly?`<footer>${previewModes?'<label class="structured-preview-mode">Modo da simulação<select name="preview_mode"><option value="web">Painel · compartilhamento manual</option><option value="connect">Connect · imagem com legenda</option></select></label>':''}<p class="sub">Simulação visual. A disponibilidade de envio depende do canal e dos anexos.</p></footer>`:`<footer>
    <div class="structured-issues structured-issues-compact" data-editor-issues-compact aria-label="Pendências da publicação"></div><p role="status" class="sub structured-compose-status" data-editor-status></p>
    <button type="button" class="text-btn structured-revert" data-editor="revert" hidden>Desfazer exclusão</button>
    <div class="structured-compose">
     <div class="structured-compose-marks"><button type="button" class="structured-icon" data-editor="caption" aria-label="Editar legenda do conteúdo" aria-pressed="false" disabled>L</button><button type="button" class="structured-icon" data-format="*" aria-label="Negrito" aria-pressed="false"><b>B</b></button><button type="button" class="structured-icon" data-format="_" aria-label="Itálico" aria-pressed="false"><i>I</i></button><button type="button" class="structured-icon extended-mark" data-format="~" aria-label="Riscado"><s>S</s></button><button type="button" class="structured-icon extended-mark" data-format="&#96;" aria-label="Monoespaçado">M</button></div>
     <label><span class="sr-only">Compor texto</span><textarea name="message" maxlength="4000" rows="2" placeholder="Escreva sua mensagem…"></textarea></label>
     ${iconButton('expand','Expandir campo','data-editor="expand" aria-expanded="false"')}
     ${iconButton('up','Adicionar texto ou salvar legenda','data-editor="text"')}
    </div>
    ${tools}
    <div class="structured-toolbar">
     ${iconButton('plus','Adicionar conteúdo','data-pane-open="menu"')}
     ${iconButton('photo','Anexos','data-pane-open="photo"')}
     ${channel==='whatsapp'?iconButton('group','Grupos','data-pane-open="groups"'):iconButton('audience','Públicos, planos e exibição','data-pane-open="audience"')}
     ${iconButton('clock','Publicação e agendamento','data-pane-open="schedule"')}
     ${iconButton('gear','Configurações','data-pane-open="settings"')}
     ${iconButton('send','Publicar agora','data-editor="publish" disabled')}
    </div>
   </footer>`}`;
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s),field=name=>$('[name="'+name+'"]');
  const status=$('[data-editor-status]'),message=field('message')||document.createElement('textarea');
  const live=$('[data-editor-live]');
  const preview=$('[data-editor-preview]'),connection=$('[data-structured-connection]');
  const objectUrls=new Set(),localMedia=new Map(),sheet=$('[data-editor-sheet]');let pickingVideo=false,pickingAlbum=false,mediaSelectionBusy=false,replacingImage=null;
  const isTyping=element=>element?.matches('textarea,input:not([type=checkbox]):not([type=radio]):not([type=file]),[contenteditable]:not([contenteditable=false])');
  function dismissKeyboard(){
   const focused=document.activeElement;
   if(dialog.contains(focused)&&isTyping(focused))focused.blur();
  }
  let sheetTrigger=null,catalogKind='document',catalogGallery=false,captionTarget=state.captionTarget||null,pendingDispatch=null;
  const products=new Map(),draftProducts=new Map(),contentPreviews=new Map(),previewAbort=new AbortController();let shopCatalog,communityFeed,openedReference=false;
  let testGate={};
  let gates={},dispatchReady={schedule:false,publish:false},dispatching=false,groups=[],pending,active=true,editing=null,removed=null,saving=false,revision=0,loadToken=0,catalogToken=0,selection=[0,0],catalogRows=[];
  let catalogController=null,catalogReady=false,catalogGenerating=false,libraryShare=null,communityShare=null;
  const current=()=>active&&cloud.user?.id===account;
  const mediaKey=id=>account+':'+state.editorId+':'+id;
  async function readDraftMedia(id){
   if(localMedia.has(id))return localMedia.get(id);
   const blob=await storeMedia('readonly',store=>store.get(mediaKey(id)));
   if(blob||!state.recoveryEditorId||!current())return blob;
   const recovered=await storeMedia('readonly',store=>store.get(account+':'+state.recoveryEditorId+':'+id));
   if(recovered&&current())await storeMedia('readwrite',store=>store.put(recovered,mediaKey(id)));
   return current()?recovered:null;
  }
  const draftIsClean=()=>Boolean(state.remoteId&&sameDraft(state.savedDraft,draft)&&!pendingGeneralCaptions.size&&!productPhotoEditing&&!state.productAttempt&&
   (editing?draft.blocks.some(b=>b.id===editing&&String(b.text||'').trim()===message.value.trim()):!message.value.trim()));
  let lastLocalWrite=local?JSON.stringify(local):null;
  function clearConfirmedLocal(){
   const alias='neo-campaign-editor:'+account+':'+channel+':'+state.editorId;
   for(const k of new Set([key,alias]))if(lastLocalWrite&&localStorage.getItem(k)===lastLocalWrite)localStorage.removeItem(k);
  }
  let noticeTimer,composing=false,provisional=Number.isInteger(state.provisional)?state.provisional:null;
  let productPhotoEditing=null,productPhotoCaptionsReady=false,preparingDispatch=false,preparation=null,captionRepaint=0,captionPointerDown=false,captionDirty=false,renderedBlockIds=[];
  if(state.photoCaptionEditing){const saved=state.photoCaptionEditing,b=draft.blocks.find(row=>row.id===saved.block),p=b?.product_media?.[saved.slot];if(p&&(p.id||p.path)===saved.identity)productPhotoEditing={block:b,photo:p};}
  const captionTypes=['image','product','product_draft','document','community','file','link'];
  const tell=text=>{
   if(!current()||!status)return;
   clearTimeout(noticeTimer);status.textContent=text;
   if(!sheet?.hidden&&sheet?.dataset.activePane==='video'){const note=$('[data-video-select-status]');if(note)note.textContent=text;}
   if(/^(Rascunho salvo|Versão .* registrada|Legenda atualizada)/.test(text))noticeTimer=setTimeout(()=>{if(current())status.textContent='';},5000);
  };
  function commitEdit(){
   const block=draft.blocks.find(row=>row.id===editing);
   if(!block)return false;
   const text=message.value.trim(),max=block.type==='link'?160:captionTypes.includes(block.type)?1000:4000;
   if(text.length>max){tell('O texto deste bloco deve ter até '+max+' caracteres.');return false;}
   block.text=text;
   if(['image','file'].includes(block.type))block.layout=text?'caption':'separate';
   editing=null;message.value='';return true;
  }
  function selectCaption(block,useCompose=false){
   if(!block||!captionTypes.includes(block.type))return false;
   let text=message.value;
   if(editing&&editing!==block.id){
    if(message.value!==(draft.blocks.find(row=>row.id===editing)?.text||'')){if(!commitEdit())return false;}
    else{editing=null;message.value='';}
    text='';
   }
   if(!editing&&text.trim()&&block.text&&text!==block.text){
    if(!useCompose){tell('Confirme o texto provisório antes de abrir uma legenda existente.');return false;}
    text=block.text+'\n'+text;
   }
   captionTarget=editing=block.id;
   message.value=text.trim()?text:block.text||'';
   composeAction();changed();return true;
  }
  if(field('audience'))field('audience').value=draft.audience;
  message.value=state.compose||'';editing=state.editing||null;
  if(field('photo_quality'))field('photo_quality').value=state.photoQuality||'optimized';
  if(field('weekly_count'))field('weekly_count').value=state.weeklyCount||1;
  if(field('push'))field('push').checked=state.push===true;
  function composeAction(){
   const action=$('[data-editor=text]');
   if(!action)return;
   const target=draft.blocks.find(block=>block.id===captionTarget&&captionTypes.includes(block.type));
   const caption=$('[data-editor=caption]');
   caption.disabled=!target;
   caption.setAttribute('aria-pressed',String(Boolean(target&&editing===target.id)));
   caption.setAttribute('aria-label',target?'Editar legenda do bloco':'Selecionar um bloco para editar a legenda');
   for(const bubble of preview.querySelectorAll('[data-block-id]'))bubble.classList.toggle('structured-caption-target',bubble.dataset.blockId===captionTarget);
   message.placeholder=productPhotoEditing?'Escreva a legenda desta foto…':editing?(channel==='app'?'Escreva o texto deste conteúdo…':'Escreva a legenda deste bloco…'):(channel==='app'?'Escreva o texto da notificação…':'Escreva sua mensagem…');
   action.setAttribute('aria-label',editing||productPhotoEditing?'Salvar legenda do bloco':'Adicionar texto');
   action.title=editing?'Salvar legenda no mesmo bloco':'Adicionar texto à simulação';
  }
  composeAction();
  function visualReview(open){
   const panel=$('[data-visual-review]');if(!panel)return;
   if(open&&!flushCaptions())return;
   if(open&&captionDirty)render();
   if(open&&(editing||message.value.trim())){tell('Confirme o texto ou legenda antes de abrir a prévia.');return;}
   if(open)closeSheet(false);
   dialog.classList.toggle('structured-visual-review-mode',open);panel.hidden=!open;
   if(open){panel.querySelector('button').focus({preventScroll:true});}
   else $('[data-pane-open=schedule]')?.focus({preventScroll:true});
  }
  function closeSheet(focus=true){
   if(!sheet||sheet.hidden)return;
   dismissKeyboard();cancelCatalog();libraryShare=null;communityShare=null;$('[data-library-share-video]')?.replaceChildren();
   sheet.hidden=true;pendingDispatch=null;if(focus&&!isTyping(sheetTrigger))sheetTrigger?.focus({preventScroll:true});sheetTrigger=null;
  }
  function openPane(name,trigger){
   if(!sheet)return;
   const pane=$('[data-editor-pane="'+name+'"]');
   if(!pane)return;
   if(name!=='format')dismissKeyboard();
   if(name==='audience'&&advancedApp)void loadAppPlans();
   if(name!=='catalog')cancelCatalog();
   if(name!=='community_share')communityShare=null;
   if(name!=='library_share'){libraryShare=null;$('[data-library-share-video]')?.replaceChildren();}
   if(sheet.hidden)sheetTrigger=trigger;
   sheet.hidden=false;
   sheet.dataset.activePane=name;
   if(name==='video'){const note=$('[data-video-select-status]');if(note)note.textContent='';}
   sheet.scrollTop=0;
   for(const section of sheet.querySelectorAll('[data-editor-pane]'))section.hidden=section!==pane;
   if(document.activeElement!==message){const heading=pane.querySelector('h3');heading.tabIndex=-1;heading.focus({preventScroll:true});}
  }
  function paintLive(){
   const value=message.value;
   if(productPhotoEditing){live.hidden=true;return;}
   const selected=editing&&preview.querySelector('[data-block-id="'+CSS.escape(editing)+'"] [data-block-text]');
   if(selected)selected.innerHTML=formatted(value);
   const index=Math.max(0,Math.min(provisional??draft.blocks.length,draft.blocks.length));
   const target=preview.querySelectorAll('[data-block-id]')[index];
   preview.insertBefore(live,target?.closest('.structured-photo-set')||target||null);
   live.hidden=Boolean(selected)||!value.trim();
   live.innerHTML=live.hidden?'':`<article class="neo-structured-bubble"><div class="neo-structured-text">${formatted(value)}</div><div class="structured-draft-actions">
    <button type="button" class="text-btn" data-editor="draft_up" aria-label="Subir texto provisório" ${index===0?'disabled':''}>↑</button>
    <button type="button" class="text-btn" data-editor="draft_down" aria-label="Descer texto provisório" ${index===draft.blocks.length?'disabled':''}>↓</button>
    ${captionTypes.includes(draft.blocks[index-1]?.type)?'<button type="button" class="text-btn" data-editor="draft_caption">Usar como legenda do bloco acima</button>':''}${generalCaptionTransferControl(null,index)}</div></article>`;
  }
  function boundary(value,position,mark){
   if(mark.length!==1)return null;
   let start=-1;
   for(let index=0;index<value.length;index++){
    if(value[index]!==mark)continue;
    if(start<0)start=index;
    else{
     if(position>start&&position<=index)return [start,index];
     start=-1;
    }
   }
   return null;
  }
  function retainSelection(){
   selection=[message.selectionStart,message.selectionEnd];
   for(const button of dialog.querySelectorAll('.structured-compose-marks [data-format]')){
    button.setAttribute('aria-pressed',String(Boolean(boundary(message.value,selection[0],button.dataset.format))));
   }
  }
  for(const type of ['select','keyup','pointerup','input','blur'])message.addEventListener(type,retainSelection);
  message.addEventListener('compositionstart',()=>{composing=true;});
  message.addEventListener('compositionend',()=>{composing=false;retainSelection();});
  function toggleFormat(mark){
   if(composing)return;
   const wrap=mark===String.fromCharCode(96)?String.fromCharCode(96).repeat(3):mark;
   const [first,last]=selection,value=message.value;
   const range=boundary(value,first,wrap),selected=value.slice(first,last);
   let left=first,right=last;
   if(first===last&&range){
    if(range[1]===range[0]+1){message.setRangeText('',range[0],range[1]+1);left=right=range[0];}
    else left=right=range[1]+1;
   }else if(selected.startsWith(wrap)&&selected.endsWith(wrap)&&selected.length>=wrap.length*2){
    message.setRangeText(selected.slice(wrap.length,-wrap.length),first,last);right=last-wrap.length*2;
   }else if(first!==last&&value.slice(first-wrap.length,first)===wrap&&value.slice(last,last+wrap.length)===wrap){
    message.setRangeText(selected,first-wrap.length,last+wrap.length);left=first-wrap.length;right=last-wrap.length;
   }else{
    if(selected.includes(wrap)||value.length+wrap.length*2>4000){tell('A seleção já contém a marcação ou excede o limite.');return;}
    message.setRangeText(wrap+selected+wrap,first,last);left+=wrap.length;right+=wrap.length;
   }
   if(!sheet.hidden)closeSheet(false);message.setSelectionRange(left,right);retainSelection();changed();
  }

  function saveLocal(){
   clearTimeout(pending);
   if(readOnly)return true;
   if(!current())return false;
   state.pendingGeneralCaptions=Object.fromEntries(pendingGeneralCaptions);state.generalCaptionPositions=Object.fromEntries(generalCaptionPositions);state.photoCaptionEditing=productPhotoEditing?{block:productPhotoEditing.block.id,slot:productPhotoEditing.block.product_media.indexOf(productPhotoEditing.photo),identity:productPhotoEditing.photo.id||productPhotoEditing.photo.path}:null;
   state.compose=message.value;state.provisional=provisional;state.editing=editing;state.captionTarget=captionTarget;state.photoQuality=field('photo_quality')?.value;state.weeklyCount=field('weekly_count')?.value;state.push=field('push')?.checked===true;
   try{
    if(publication&&draftIsClean()&&!state.attempt&&(!state.dispatchAttempt||state.dispatchConfirmed)){
     clearConfirmedLocal();return true;
    }
    const saved=JSON.stringify(state);
    localStorage.setItem(key,saved);
    localStorage.setItem('neo-campaign-editor:'+account+':'+channel+':'+state.editorId,saved);
    lastLocalWrite=saved;
    tell('Rascunho salvo neste dispositivo.');return true;}
   catch{tell('Falha ao salvar neste dispositivo. Mantenha o editor aberto.');return false;}
  }
  function changed(){
   pendingDispatch=null;paintLive();showGate();clearTimeout(pending);tell('Salvando rascunho…');pending=setTimeout(saveLocal,300);
  }
  const generalCaptionPrefix=generalCaptionPrefixes.separate;
  const generalCaptionPositions=new Map(Object.entries(state.generalCaptionPositions||{}).filter(([id,mode])=>draft.blocks.some(b=>b.id===id)&&['first','last','separate'].includes(mode)));
  const captionPosition=(id,next)=>channel==='whatsapp'&&(draft.blocks.find(b=>b.id===id)?.type==='image'||draft.blocks.find(b=>b.id===id)?.product_media?.length)?'first':'separate';
  const pendingGeneralCaptions=new Map(Object.entries(state.pendingGeneralCaptions||{}).filter(([id,value])=>draft.blocks.some(b=>b.id===id)&&typeof value==='string'));
  function generalCaptionTargets(){
   return draft.blocks.filter((b,i)=>b.type==='product_draft'&&b.product_media?.length||b.type==='image'&&!(draft.blocks[i+1]?.type==='image'&&(draft.blocks[i+1].album_id||null)===(b.album_id||null)));
  }
  function generalCaptionTransferControl(source,index){
   if(readOnly||channel!=='whatsapp')return '';
   const targets=generalCaptionTargets();if(!targets.length)return '';
   return '<span class="structured-caption-transfer">'+(targets.length>1?'<select aria-label="Destino da legenda geral" data-caption-transfer-target>'+targets.map((b,i)=>'<option value="'+e(b.id)+'">'+e(b.type==='product_draft'?(draftProducts.get(b.ref)?.label||'Produto'):'Conjunto de fotos')+' '+(i+1)+'</option>').join('')+'</select>':'')+'<button type="button" class="text-btn" data-editor="'+(source?'transfer_general_saved':'transfer_general_live')+'" data-index="'+index+'" data-target="'+e(targets[0].id)+'">Adicionar à legenda geral</button></span>';
  }
  function transferGeneralCaption(control,source){
   const targetId=control.closest('.structured-caption-transfer')?.querySelector('select')?.value||control.dataset.target;
   const target=generalCaptionTargets().find(b=>b.id===targetId);
   const value=String(source?source.text:message.value).trim();
   if(!target||!value||source&&isGeneralCaption(source))return;
   const blocks=draft.blocks.map(b=>({...b})).filter(b=>!source||b.id!==source.id);
   const i=blocks.findIndex(b=>b.id===targetId),next=blocks[i+1],existing=isGeneralCaption(next);
   const combined=[existing?String(next.text||'').trim():'',value].filter(Boolean).join('\n\n');
   const marker={id:generalCaptionPrefixes.first+(existing?next.id:uuid()).slice(9),type:'text',text:combined};
   if(existing)blocks.splice(i+1,1,marker);else blocks.splice(i+1,0,marker);
   if(blocks.length>32||generalCaptionPlan(blocks).error){tell('Confira o limite e o conteúdo da legenda geral. O texto original foi preservado.');return;}
   draft.blocks=blocks;pendingGeneralCaptions.delete(targetId);
   if(!source){message.value='';provisional=null;}else if(editing===source.id){editing=null;message.value='';}
   render();composeAction();changed();saveLocal();
  }
  function applyGeneralCaption(id,value){
   const index=draft.blocks.findIndex(b=>b.id===id);
   if(index<0){pendingGeneralCaptions.delete(id);return true;}
   const text=value.trim(),next=draft.blocks[index+1],existing=isGeneralCaption(next),mode=captionPosition(id,next);
   const max=mode==='separate'?4000:1000;
   if(text.length>max){tell('A legenda geral deve ter até '+max.toLocaleString('pt-BR')+' caracteres.');return false;}
   if(existing&&editing===next.id){tell('Conclua o texto em edição no compositor.');return false;}
   if(text&&!existing&&draft.blocks.length>=32){tell('Limite de 32 blocos por rascunho.');return false;}
   const prefix=generalCaptionPrefixes[mode];
   if(existing&&text){next.text=text;next.id=prefix+next.id.slice(9);}
   else if(existing)draft.blocks.splice(index+1,1);
   else if(text)draft.blocks.splice(index+1,0,{id:prefix+uuid().slice(9),type:'text',text});
   pendingGeneralCaptions.delete(id);return true;
  }
  function commitPhotoCaption(){
   if(!productPhotoEditing)return true;
   const {block,photo}=productPhotoEditing,text=message.value.trim();
   if(text.length>1000||/(https?:\/\/|www\.|\/storage\/v1\/|[?&](token|signature|apikey)=)/i.test(text)){tell('Use até 1.000 caracteres e mantenha o link comercial gerado pelo NeoPep.');return false;}
   if(!draft.blocks.includes(block)||!block.product_media.includes(photo)){tell('A foto foi substituída. Selecione uma foto para editar a legenda.');return false;}
   if(text)photo.caption=text;else delete photo.caption;
   productPhotoEditing=null;message.value='';return true;
  }
  function queueCaptionRepaint(){
   captionDirty=true;clearTimeout(captionRepaint);
   captionRepaint=setTimeout(()=>{if(current()&&!captionPointerDown&&!isTyping(document.activeElement)&&!document.activeElement?.matches('select')&&captionDirty)render();},120);
  }
  function flushCaptions(){
   if(readOnly||!current())return true;
   if(composing)return false;
   let dirty=false,valid=true;
   if(channel==='whatsapp')for(let i=1;i<draft.blocks.length;i++){
    const marker=draft.blocks[i],prior=draft.blocks[i-1];
    if(generalCaptionMode(marker)==='last'&&(prior.type==='image'||prior.product_media?.length)){
     if(!pendingGeneralCaptions.has(prior.id))pendingGeneralCaptions.set(prior.id,marker.text||'');
    }
   }
   for(const [id,value] of [...pendingGeneralCaptions]){
    if(applyGeneralCaption(id,value))dirty=true;else valid=false;
   }
   if(productPhotoEditing){if(commitPhotoCaption())dirty=true;else valid=false;}
   else if(editing&&captionTypes.includes(draft.blocks.find(b=>b.id===editing)?.type)){
    if(commitEdit())dirty=true;else valid=false;
   }
   if(dirty){composeAction();changed();saveLocal();queueCaptionRepaint();}
   return valid;
  }
  function preparationView(label,advance=false){
   if(!preparation||!current())return;
   if(advance)preparation.done=Math.min(preparation.total,preparation.done+1);
   const box=$('[data-campaign-preparation]'),bar=$('[data-campaign-progress]');
   if(!box||!bar)return;
   box.hidden=false;$('[data-campaign-progress-label]').textContent=label;
   if(preparation.total){bar.max=preparation.total;bar.value=preparation.done;$('[data-campaign-progress-count]').textContent=preparation.done+' de '+preparation.total+' etapas';}
   else{bar.removeAttribute('value');$('[data-campaign-progress-count]').textContent='';}
  }
  function startPreparation(product,needsSave){
   const media=needsSave&&product?draft.blocks.filter(b=>['image','file'].includes(b.type)&&!b.media_path).length+
    draft.blocks.reduce((n,b)=>n+(b.product_media||[]).filter(p=>p.source==='custom'&&(!p.path||!p.wa_copy_ready)).length,0):0;
   preparation={done:0,total:product?media+(needsSave?2:1):0};
   preparationView('Preparando campanha…');
  }
  function generalCaptionControl(index){
   if(readOnly)return '';
   const next=draft.blocks[index+1],id=draft.blocks[index].id;
   const text=pendingGeneralCaptions.get(id)??(isGeneralCaption(next)?next.text:''),mode=captionPosition(id,next);
   const canAttach=channel==='whatsapp'&&(draft.blocks[index]?.type==='image'||draft.blocks[index]?.product_media?.length);

   return `<div class="structured-general-caption"><div class="structured-caption-header"><strong>Legenda geral</strong><small class="sub">Salvamento automático</small></div>
    <textarea rows="2" maxlength="${mode==='separate'?4000:1000}" aria-label="Legenda geral do conjunto" data-general-caption="${e(id)}" placeholder="Escreva uma legenda para o conjunto…">${e(text||'')}</textarea>
    <small class="sub">${canAttach&&mode!=='separate'?'Enviada na primeira foto do conjunto, junto da legenda individual.':channel==='whatsapp'?'Enviada como mensagem separada.':'Exibida uma vez após as fotos.'}</small>
    </div>`;
  }
  function productDraftCard(block,index,attachedCaptions=new Map()){
   const row=draftProducts.get(block.ref),offer=productOffer(row);
   const media=Array.isArray(block.product_media)?block.product_media:[];
   const controls=(action,label,slot,disabled=false)=>readOnly?'':`<button type="button" class="text-btn" data-editor="${action}" data-index="${index}" data-slot="${slot}" aria-label="${action==='product_photo_remove'?'Remover imagem '+(slot+1):label}" ${disabled?'disabled':''}>${label}</button>`;
   const pricing=row&&Number.isSafeInteger(row.price_cents)?(offer
     ?`<p class="sub">De: ${e(catalogPrice(row))} · Por: ${e(catalogPrice({price_cents:offer.sale}))} · ${e(offer.percentage)}% de desconto</p>`
     :`<p class="sub">${e(catalogPrice(row))}</p>`):'<p class="sub">Dados atuais indisponíveis.</p>';
   return `<section class="structured-product">
    <strong>${e(row?.label||'Produto em revisão')}</strong>${row?`<small>${e(productFlags(row))}</small>`:''}
    ${offer?.validUntil?`<small>Validade: ${e(new Date(offer.validUntil).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))}</small>`:''}
    <div class="structured-catalog-grid">${media.map((photo,slot)=>`<div class="structured-catalog-card structured-product-photo${productPhotoEditing?.photo===photo?' structured-caption-target':''}">
      ${controls('product_photo_remove','×',slot)}<button type="button" class="structured-catalog-thumb" data-editor="product_photo_view" data-index="${index}" data-slot="${slot}" aria-label="Ampliar imagem ${slot+1}"><img data-product-photo="${slot}" data-product-block="${e(block.id)}" hidden alt="" referrerpolicy="no-referrer"><small data-product-photo-error>Carregando…</small></button>
      ${photo.caption?`<p class="sub structured-individual-caption">${e(photo.caption)}</p>`:''}
      ${attachedCaptions.has(block.id+':'+slot)?`<div class="structured-attached-caption"><small>Legenda geral</small><div>${formatted(attachedCaptions.get(block.id+':'+slot).caption)}</div></div>`:''}
      <div class="inline-actions">${productPhotoCaptionsReady?controls('product_photo_caption',(photo.caption?'Editar':'Adicionar')+' legenda · foto '+(slot+1),slot):''}${readOnly?'':`<label class="secondary">Substituir<input hidden type="file" data-product-upload="${e(block.id)}" data-product-replace="${slot}" accept="image/*,.heic,.heif"></label>`}${controls('product_photo_up','↑',slot,slot===0)}${controls('product_photo_down','↓',slot,slot===media.length-1)}${photo.offer_snapshot?controls('product_photo_original','Usar foto principal sem selo',slot):offer?controls('product_photo_badge','Aplicar selo',slot):''}</div>
     </div>`).join('')}</div>
    ${pricing}
    ${channel==='whatsapp'&&media.length>1?`<div class="inline-actions"><small class="sub">${block.album_native===true?'Fotos agrupadas · álbum nativo':'Fotos em mensagens individuais'}</small>${controls('product_album_toggle',block.album_native===true?'Enviar separadamente':'Agrupar fotos em álbum',0)}</div>`:''}
    ${(media.length>0||isGeneralCaption(draft.blocks[index+1]))?generalCaptionControl(index):''}
    ${readOnly?'':`<div class="inline-actions"><label class="secondary">+ Imagem<input hidden type="file" data-product-upload="${e(block.id)}" multiple accept="image/*,.heic,.heif" ${media.length>=productMediaLimit?'disabled':''}></label>
    ${controls('product_restore','Restaurar fotos',0)}${controls('product_clear','Remover fotos',0,media.length===0)}${controls('product_refresh','Atualizar',0)}</div>`}
    <small class="sub">Prévia privada · aguardando autorização de divulgação e link.</small>
    ${channel==='whatsapp'&&media.length>1&&block.album_native===true?'<small class="sub">Galeria agrupada em álbuns de 2–4 fotos. Legendas individuais e geral preservadas.</small>':''}
   </section>`;
  }
  function refreshDraftProduct(block){
   if(draftProducts.has(block.ref)||typeof cloud.campaignProductDraft!=='function')return;
   draftProducts.set(block.ref,null);
   void cloud.campaignProductDraft('get',{id:block.ref}).then(row=>{
    if(current()&&row?.id===block.ref){draftProducts.set(block.ref,row);render();}
   }).catch(()=>{});
  }
  async function productDraftAsset(block,photo,thumbnail=false){
   if(photo?.source==='custom'){
    const local=await readDraftMedia(photo.id);
    return local|| (photo.path?.startsWith(account+'/')&&current()?cloud.campaignDraftArt(photo.path):null);
   }
   const row=draftProducts.get(block.ref);
   if(photo?.source!=='gallery'||!row?.gallery?.includes(photo.path))return null;
   let source=thumbnail&&typeof cloud.campaignThumbnailURL==='function'?await cloud.campaignThumbnailURL('shop',photo.path).catch(()=>null):null;
   const isThumb=Boolean(source);
   if(!source&&typeof cloud.shopPhotoURL==='function')source=await cloud.shopPhotoURL(photo.path);
   if(!source)return null;
   const url=new URL(source);
   if(url.protocol!=='https:'||url.origin!==new URL(window.NEO_CONFIG.supabaseUrl).origin||url.username||url.password||
      !url.pathname.startsWith('/storage/v1/object/sign/'+(isThumb?'neo-campaign-thumbnails':'neo-shop-products')+'/'))return null;
   return url.href;
  }
  function productCard(block){
   const product=products.get(block.ref);
   if(!product)return `<strong>${e(block.label)}</strong><p class="sub">Detalhes públicos indisponíveis na simulação.</p>`;
   const price=(product.price_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
   return `<section class="structured-product">
    ${product.image?`<img src="${e(product.image)}" alt="" referrerpolicy="no-referrer">`:''}
    <strong>${e(product.label)}</strong><span><strong>${e(price)}</strong> · Disponível</span>
    </section>`;
  }
  function productPreviewLink(block){
   if(block.type==='product')return products.get(block.ref)?.link||'';
   if(!productDraft(block)||channel!=='whatsapp')return '';
   const row=draftProducts.get(block.ref);
   return row?.visibility==='public'&&row.hidden===false&&row.active===true&&Number(row.stock)>0&&/^[a-f0-9-]{36}$/.test(block.ref)
    ?new URL('/?produto='+encodeURIComponent(block.ref)+'#loja',location.origin).href:'';
  }
  function loadProduct(block,verified=null){
   if(products.has(block.ref))return;
   products.set(block.ref,null);
   void (async()=>{
    const approved=verified||(await endpoint(cloud,'catalog',{kind:'product',search:block.label||''})).find(row=>row.id===block.ref);
    if(!approved||!Number.isFinite(approved.price_cents)||!current())return;
    const origin=location.origin;
    const link=origin===(window.NEO_CONFIG?.campaignPublicOrigin||'https://app.neopep.com.br')
     ?new URL('/?produto='+encodeURIComponent(block.ref)+'#loja',origin).href:'';
    let image='';
    if(typeof cloud.shop==='function'&&typeof cloud.shopPhotoURL==='function'){
     try{
      const data=await (shopCatalog??=cloud.shop('catalog'));
      const row=(data.products||[]).find(item=>item.id===block.ref&&item.active&&item.shop_store_hidden!==true);
      const path=row?.photo_path||row?.photo_paths?.[0];
      const imageUrl=path?new URL(await cloud.shopPhotoURL(path)):null;
      if(imageUrl?.protocol==='https:'&&imageUrl.hostname.endsWith('.supabase.co'))image=imageUrl.href;
     }catch{}
    }
    if(!current())return;
    products.set(block.ref,{...approved,link,image});render();
   })().catch(()=>{});
  }
  function communityRows(){
   if(typeof cloud.communityInboxV2!=='function')return Promise.resolve([]);
   return communityFeed??=cloud.communityInboxV2().then(async data=>{
    const posts=(data?.posts||[]).filter(row=>row.status==='published');
    if(posts.some(row=>row.own&&!row.photo_path&&row.body==='Foto compartilhada')&&typeof cloud.community==='function'){
     try{const own=await cloud.community('export',{});const byId=new Map((own?.posts||[]).filter(row=>row.photo_path).map(row=>[row.id,row]));
      return posts.map(row=>row.own&&!row.photo_path&&byId.has(row.id)?{...row,photo_path:byId.get(row.id).photo_path,snapshot:row.snapshot??byId.get(row.id).snapshot}:row);
     }catch{}
    }
    return posts;
   });
  }
  function referenceCard(block){
   const model=contentPreviews.get(block.ref);
   if(!model)return block.type==='community'?'<p class="sub">Carregando publicação ou conteúdo indisponível.</p>':'';
   if(block.type==='community')return `<section class="structured-reference structured-community-reference">
    <strong class="structured-community-author">${e(model.meta||'Comunidade')}</strong>
    ${model.snapshot?communitySummaryCard(model.snapshot):''}
    ${model.image?`<img src="${e(model.image)}" alt="Imagem original da publicação" referrerpolicy="no-referrer">`:model.hasPhoto?'<p class="sub">Imagem da publicação indisponível.</p>':''}
    ${model.communityFile?`<div class="chat-document">📄 ${e(model.communityFile)}</div>`:''}
    <p class="structured-community-body">${e(model.excerpt||'')}</p>
    <a href="/#comunidade" target="_blank" rel="noopener noreferrer">Abrir Comunidade</a>
   </section>`;
   return `<section class="structured-reference">
    ${model.image?`<img src="${e(model.image)}" alt="" referrerpolicy="no-referrer">`:''}
    <p class="sub">${e(model.meta==='Vídeo'?'Capa estática do vídeo · link para a Biblioteca':model.meta==='PDF'?'Capa do PDF · link para a Biblioteca':model.meta||'')}${model.excerpt?' · '+e(model.excerpt):''}</p>
    ${model.file?`<button type="button" class="text-btn" data-editor="open_reference" data-ref="${e(block.ref)}">Abrir na Biblioteca</button>`:''}
    ${!readOnly&&['PDF','Vídeo'].includes(model.meta)&&!model.image?
      `<label class="sub">Capa automática indisponível: escolher imagem alternativa<input type="file" name="reference_cover" data-ref="${e(block.ref)}" accept="image/jpeg,image/png,image/webp"></label>`:''}
    ${block.type==='community'?'<a href="/#comunidade" target="_blank" rel="noopener noreferrer">Abrir Comunidade</a>':''}
   </section>`;
  }
  async function videoCover(src,signal=previewAbort.signal){
   // Evitar a capa preta do quadro inicial: capturar um frame após os primeiros segundos.
   // O material permanece na Biblioteca; só a capa JPEG e o link seguem ao WhatsApp.
   const video=document.createElement('video');
   video.crossOrigin='anonymous';video.muted=true;video.playsInline=true;video.preload='auto';
   const until=(eventName,timeout,action)=>new Promise((resolve,reject)=>{
    const clean=()=>{clearTimeout(timer);video.removeEventListener(eventName,done);video.removeEventListener('error',failed);signal.removeEventListener('abort',abort);};
    const done=()=>{clean();resolve();};
    const failed=()=>{clean();reject(Error('Vídeo indisponível para gerar a capa.'));};
    const abort=()=>{clean();reject(signal.reason);};
    const timer=setTimeout(()=>{clean();reject(Error('Não foi possível ler um quadro do vídeo.'));},timeout);
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    video.addEventListener(eventName,done,{once:true});
    video.addEventListener('error',failed,{once:true});
    try{action?.();}catch(error){clean();reject(error);}
   });
   try{
    await until('loadedmetadata',12000,()=>{video.src=src;video.load();});
    if(!Number.isFinite(video.videoWidth)||video.videoWidth<1||video.videoHeight<1)throw Error('Vídeo sem dimensões válidas.');
    if(video.readyState<2)await until('loadeddata',8000);
    const duration=video.duration;
    const offsets=Number.isFinite(duration)&&duration>.35?[.15,.38,.63].map(fraction=>
     Math.min(duration-.06,Math.max(.15,duration*fraction))):[0];
    const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
    const canvas=document.createElement('canvas'),sample=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
    canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
    sample.width=sample.height=16;
    const context=canvas.getContext('2d'),probe=sample.getContext('2d');
    for(const offset of offsets){
     if(Math.abs(video.currentTime-offset)>.01)
      await until('seeked',8000,()=>{video.currentTime=offset;});
     if(video.readyState<2)continue;
     probe.drawImage(video,0,0,16,16);
     const pixels=probe.getImageData(0,0,16,16).data;
     let lit=0;
     for(let i=0;i<pixels.length;i+=4)if(Math.max(pixels[i],pixels[i+1],pixels[i+2])>24)lit++;
     if(lit<13)continue;
     context.drawImage(video,0,0,canvas.width,canvas.height);
     return canvas.toDataURL('image/jpeg',.82);
    }
    throw Error('Nenhum quadro visível foi encontrado neste vídeo.');
   }finally{video.pause();video.removeAttribute('src');video.load();}
  }
  function loadReference(block){
   if(contentPreviews.has(block.ref)){
    const existing=contentPreviews.get(block.ref);
    if(block.type!=='community'||!existing?.imageExpires||Date.now()<existing.imageExpires)return;
   }
   contentPreviews.set(block.ref,null);
   void (async()=>{
    let model;
    if(block.type==='community'){
     const row=(await communityRows()).find(item=>item.id===block.ref);
     if(!current()||!row)return;
     model={meta:[row.alias,row.created_at&&new Date(row.created_at).toLocaleString('pt-BR')].filter(Boolean).join(' · '),excerpt:row.body||'',snapshot:row.snapshot,hasPhoto:Boolean(row.photo_path||row.body==='Foto compartilhada'),communityFile:row.file?.name};
     if(row.photo_path&&typeof cloud.communityPhotoURL==='function')try{model.image=await cloud.communityPhotoURL(row.photo_path);model.imageExpires=Date.now()+40000;}catch{}
    }else{
     if(typeof cloud.library!=='function')return;
     const row=(await cloud.library('get',{id:block.ref}))?.material;
     if(!current()||!row)return;
     const file=row.attachments?.find(item=>item.mime==='application/pdf'||item.mime?.startsWith('video/'))||row.attachments?.[0],mime=file?.mime||'';
     model={meta:mime==='application/pdf'?'PDF':mime==='text/plain'?'Documento':mime.startsWith('image/')?'Imagem':mime.startsWith('video/')?'Vídeo':row.url?'Link':'Material',excerpt:(row.body||row.description||'').slice(0,220)};
     if(file)model.file={...file};
     if(file&&typeof cloud.libraryMediaURL==='function')try{
      const src=await cloud.libraryMediaURL(file,false);
      model.file={...file,view_url:src};
      if(mime.startsWith('image/'))model.image=src;
      else if(mime.startsWith('video/')){
       if(block.media_path&&cloud.campaignImageURL)try{model.image=await cloud.campaignImageURL(block.media_path);}catch{}
       if(!model.image)model.image=await videoCover(src);
      }
      else if(mime==='application/pdf'&&window.NeoLibraryFiles?.pdfCover)model.image=await window.NeoLibraryFiles.pdfCover(src,previewAbort.signal);
      else if(mime==='text/plain'&&!model.excerpt&&Number(file.size)>0&&file.size<=262144){
       const response=await fetch(src,{cache:'no-store',signal:previewAbort.signal});
       if(response.ok)model.excerpt=(await response.text()).slice(0,220);
      }
     }catch{}
    }
    if(!current())return;
    contentPreviews.set(block.ref,model);render();
   })().catch(()=>{});
  }
  function render(){
   captionDirty=false;renderedBlockIds=draft.blocks.map(b=>b.id);
   const version=++revision,log=$('.neo-structured-scroll'),scroll=log.scrollTop;
   const captionPlan=channel==='whatsapp'?generalCaptionPlan(draft.blocks):{attachments:new Map(),attached:new Set()};
   for(const url of objectUrls)URL.revokeObjectURL(url);
   objectUrls.clear();
   preview.innerHTML=draft.blocks.map((block,index)=>{
    if(captionPlan.attached.has(block.id))return '';
    const link=productPreviewLink(block)||linkFor(block),album=block.album_id;
    const sameSet=other=>block.type==='image'&&other?.type==='image'&&(other.album_id||null)===(album||null);
    const joinsPrevious=sameSet(draft.blocks[index-1]),joinsNext=sameSet(draft.blocks[index+1]);
    const grouped=album||joinsPrevious||joinsNext||block.type==='image'&&isGeneralCaption(draft.blocks[index+1]);
    const groupStart=grouped&&!joinsPrevious,groupEnd=grouped&&!joinsNext;
    return `${groupStart?'<section class="structured-photo-set" aria-label="Conjunto de fotos"><p class="sub">'+(album?'Álbum nativo · fotos agrupadas no WhatsApp':channel==='whatsapp'?'Fotos em sequência · uma mensagem por imagem':'Fotos da publicação')+'</p>':''}<article class="neo-structured-bubble" data-block-id="${e(block.id)}">
     ${grouped&&!readOnly?`<button type="button" class="structured-icon structured-photo-remove" aria-label="Remover foto" data-editor="delete" data-index="${index}">×</button>`:''}
     ${block.type==='image'?'<img data-editor-image="'+e(block.id)+'" alt="Imagem da campanha" role="button" tabindex="0" aria-label="Ampliar imagem da campanha" hidden>':''}
     ${block.type==='image'?'<p class="sub" data-editor-media-status="'+e(block.id)+'" hidden></p>':''}
     ${!['product','product_draft'].includes(block.type)&&(block.label||block.type==='file'&&block.name)?`<strong>${e(block.label||'Documento')}</strong>`:''}
     ${block.type==='product'?productCard(block):productDraft(block)?productDraftCard(block,index,captionPlan.attachments):''}
     ${block.type==='file'?'<div class="structured-file-preview" data-local-file="'+e(block.id)+'"><p class="sub">Carregando prévia do arquivo…</p></div>':''}
     ${['document','community'].includes(block.type)?referenceCard(block):''}
     ${['product','product_draft','document','community','file','link'].includes(block.type)&&block.text?
       '<p class="sub">Legenda adicional:</p>':''}
     ${['image','file'].includes(block.type)?`<p class="sub">${String(block.text||'').trim()?'Com legenda':'Sem legenda'}</p>`:''}
     <div class="neo-structured-text" data-block-text>${formatted(block.text)}</div>
     ${block.type==='text'&&!isGeneralCaption(block)?generalCaptionTransferControl(block,index):''}
     ${captionPlan.attachments.has(block.id)?`<div class="structured-attached-caption"><small>Legenda geral</small><div>${formatted(captionPlan.attachments.get(block.id).caption)}</div></div>`:''}
     ${!readOnly&&block.type==='image'?`<button type="button" class="text-btn structured-photo-caption-button" data-editor="edit" data-index="${index}" aria-label="Editar legenda individual da foto">${String(block.text||'').trim()?'Editar legenda':'Adicionar legenda'}</button>`:''}
     ${link?`<span class="neo-wa-link">${e(link)}</span>`:''}
     ${readOnly?'':`<details class="structured-bubble-actions"><summary aria-label="Opções da mensagem">⋯</summary><div class="inline-actions">
      ${block.type==='image'?`<button type="button" class="text-btn" data-editor="replace_image" data-index="${index}">Substituir foto</button>`:''}
      ${block.album_id?`<button type="button" class="text-btn" data-editor="disband_album" data-index="${index}">Converter em fotos individuais</button>`:''}
      ${(['text','image','product','document','community','file','link'].includes(block.type)||productDraft(block))?`<button type="button" class="text-btn" data-editor="edit" data-index="${index}">${block.type==='text'?'Editar texto':'Editar legenda'}</button>`:''}
      ${['image','file'].includes(block.type)?`<button type="button" class="text-btn" data-editor="caption_split" data-index="${index}">${block.text?'Separar legenda em outra mensagem':'Manter sem legenda'}</button>${draft.blocks[index+1]?.type==='text'&&!isGeneralCaption(draft.blocks[index+1])?'<button type="button" class="text-btn" data-editor="caption_join" data-index="'+index+'">Usar texto seguinte como legenda</button>':''}`:''}
      ${['duplicate','up','down','delete'].map((a,i)=>`<button type="button" class="text-btn" data-editor="${a}" data-index="${index}" ${a==='up'&&!index||a==='down'&&index===draft.blocks.length-1?'disabled':''}>${['Duplicar','Subir','Descer','Excluir'][i]}</button>`).join('')}
     </div></details>`}</article>${groupEnd?generalCaptionControl(index)+'</section>':''}`;
   }).join('')||'<p class="sub">Adicione um bloco para revisar a mensagem.</p>';
   if(channel==='app'){
    const title=document.createElement('h2');title.className='structured-app-popup-title';title.textContent=draft.title||'Título da notificação';preview.prepend(title);
    const end=document.createElement('div');end.className='structured-app-popup-footer';end.innerHTML='<button type="button" class="secondary" disabled>Fechar</button>';preview.append(end);
   }
   for(const image of preview.querySelectorAll('[data-product-photo]')){
    const block=draft.blocks.find(item=>item.id===image.dataset.productBlock);
    if(!productDraft(block))continue;
    const marker=image.parentElement.querySelector('[data-product-photo-error]');
    const fail=()=>{if(current()&&version===revision){image.hidden=true;marker.hidden=false;marker.textContent='Miniatura indisponível.';}};
    image.onerror=fail;
    void productDraftAsset(block,block.product_media[Number(image.dataset.productPhoto)],true).then(asset=>{
     if(!current()||version!==revision)return;
     if(!asset){fail();return;}
     const url=typeof asset==='string'?asset:URL.createObjectURL(asset);
     if(typeof asset!=='string')objectUrls.add(url);
     image.src=url;image.hidden=false;marker.hidden=true;
    }).catch(fail);
   }
   for(const indicator of preview.querySelectorAll('[data-editor-media-status]')){
    const id=indicator.dataset.editorMediaStatus;
    const block=draft.blocks.find(item=>item.id===id);
    const stored=()=>block?.media_path&&cloud.campaignImageURL?cloud.campaignImageURL(block.media_path):null;
    const asset=previewImages.has(id)?Promise.resolve(previewImages.get(id)):readOnly?Promise.resolve().then(stored):
     readDraftMedia(id).catch(()=>null).then(blob=>blob||stored());
    void asset.then(blob=>{
     if(!current()||version!==revision)return;
     indicator.hidden=Boolean(blob);indicator.textContent=blob?'':'Imagem indisponível neste dispositivo.';
     const image=indicator.parentElement.querySelector('[data-editor-image]');
     if(blob&&image){const url=typeof blob==='string'?blob:URL.createObjectURL(blob);if(typeof blob!=='string')objectUrls.add(url);image.src=url;image.hidden=false;}
    }).catch(()=>{if(current()&&version===revision){indicator.hidden=false;indicator.textContent='Imagem indisponível neste dispositivo.';}});
   }
   for(const holder of preview.querySelectorAll('[data-local-file]')){
    const id=holder.dataset.localFile,block=draft.blocks.find(item=>item.id===id);
    void (async()=>{
     const file=await readDraftMedia(id).catch(()=>null)||(block?.media_path&&cloud.campaignOriginalDownload?await cloud.campaignOriginalDownload(block.media_path):null);
     if(!current()||version!==revision)return;
     if(!file){holder.textContent='Arquivo original indisponível neste dispositivo.';return;}
     const url=URL.createObjectURL(file);objectUrls.add(url);
     const label=document.createElement('p');label.className='sub';label.textContent=(file.type==='application/pdf'?'PDF':file.type==='video/mp4'?'MP4':file.type==='video/quicktime'?'MOV':'TXT')+' · '+Math.ceil(file.size/1024)+' KB · '+(block.name||'Documento');
     holder.replaceChildren(label);
     if(file.type==='application/pdf'&&window.NeoLibraryFiles?.pdfCover){
      try{const cover=await window.NeoLibraryFiles.pdfCover(file,previewAbort.signal);if(current()&&version===revision&&cover){const img=document.createElement('img');img.className='structured-document-cover';img.src=cover;img.alt='Primeira página do PDF';holder.append(img);}else if(current()&&version===revision){const note=document.createElement('p');note.className='sub';note.textContent='Não foi possível gerar a capa deste PDF. O arquivo continua disponível.';holder.append(note);}}catch{if(current()&&version===revision){const note=document.createElement('p');note.className='sub';note.textContent='Prévia do PDF indisponível. O arquivo foi preservado.';holder.append(note);}}
     }else if(videoOriginal(file.type)){
      const video=document.createElement('video');video.controls=true;video.preload='metadata';video.playsInline=true;video.setAttribute('playsinline','');video.style.width='100%';video.style.maxWidth='100%';video.style.minHeight='120px';
      const note=document.createElement('p');note.className='sub';note.setAttribute('role','status');note.textContent='Carregando vídeo…';
      video.addEventListener('loadedmetadata',()=>{if(current()&&version===revision)note.textContent='Vídeo anexado · toque para reproduzir.';},{once:true});
      video.addEventListener('error',()=>{if(current()&&version===revision)note.textContent='O navegador não conseguiu reproduzir este vídeo. O arquivo original continua anexado.';},{once:true});
      if(block.name?.startsWith('previa-neopep-')){video.muted=true;video.loop=true;video.autoplay=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;label.textContent='Prévia curta · '+Math.ceil(file.size/1024)+' KB';}
      holder.append(video,note);video.src=url;
     }else if(file.type==='text/plain'){
      const excerpt=await file.slice(0,4096).text();if(current()&&version===revision){const pre=document.createElement('p');pre.className='sub';pre.textContent=excerpt.slice(0,400);holder.append(pre);}
     }
     if(!current()||version!==revision)return;
     const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Abrir arquivo original';holder.append(link);
    })().catch(()=>{if(current()&&version===revision)holder.textContent='Prévia indisponível.';});
   }
   const revert=$('[data-editor=revert]');if(revert)revert.hidden=!removed;
   paintLive();
   composeAction();log.scrollTop=scroll;window.NeoLibraryFiles?.scan(preview);
   for(const block of draft.blocks){if(block.type==='product')loadProduct(block);else if(productDraft(block))refreshDraftProduct(block);if(['document','community'].includes(block.type))loadReference(block);}
  }
  function add(block){
   if(draft.blocks.length>=32){tell('Limite de 32 blocos por rascunho.');return false;}
   const next=draft.blocks.slice();next.splice(block.type==='text'?(provisional??next.length):next.length,0,{id:uuid(),...block});if(albumDraftIssue(next)){tell('Não insira texto entre fotos de um álbum.');return false;}draft.blocks=next;if(block.type==='text')provisional=null;render();changed();return true;
  }
  function renderGroups(){
   const root=$('[data-editor-groups]');
   if(!root)return;
   const query=field('group_search').value.trim().toLocaleLowerCase('pt-BR');
   const entries=new Map(draft.groups.map(id=>[id,{id,name:'Grupo anteriormente selecionado',state:'unavailable'}]));
   const allowed=officialWA?null:authorizedDestination();
   for(const row of groups)if(!testWA||!allowed||row.id===allowed)entries.set(row.id,row);
   root.innerHTML=[...entries.values()].filter(row=>`${row.name} ${row.connection||''}`.toLocaleLowerCase('pt-BR').includes(query)).map(row=>{
    const chosen=draft.groups.includes(row.id);
    return `<label class="check"><input type="checkbox" data-editor-group="${e(row.id)}" ${chosen?'checked':''} ${!chosen&&(row.state!=='eligible'||!groupSelectable(row.id))?'disabled':''}>
    <span><strong>${e(row.name)}</strong><small class="sub" style="display:block;font-size:11px;opacity:.82">${e(row.connection||'Conexão sem evidência')}</small>
    <small class="sub" style="display:block;font-size:11px">${e(states[row.state]||'Estado desconhecido')}
    ${row.participant_count==null?'':' · '+e(row.participant_count)+' participantes'}
    ${row.last_synced_at?' · '+e(new Date(row.last_synced_at).toLocaleString('pt-BR')):''}</small></span></label>`;
   }).join('')||'<p class="sub">Nenhum grupo sincronizado no recorte.</p>';
   const selected=$('[data-selected-groups]');
   if(selected){
    const first=entries.get(draft.groups[0]);
    $('#neo-campaign-structured-title').textContent=first?.name||'Grupo de exemplo';
    selected.textContent=draft.groups.length>1?'+'+(draft.groups.length-1)+' grupos ▾':draft.groups.length===1?'Gerenciar grupo ▾':'Selecionar grupos ▾';
   }
   $('[data-editor-group-count]').textContent=draft.groups.length+' de até 30 selecionados.';
  }
  async function refreshGroups(){
   if(channel!=='whatsapp')return;
   const token=++loadToken;
   connection.textContent='Consultando grupos sincronizados…';
   try{
    const list=await cloud.campaignWhatsAppSync('catalog');
    if(!current()||token!==loadToken)return;
    groups=list;renderGroups();
    connection.textContent=groups.some(row=>row.state==='eligible')?'Grupos sincronizados disponíveis. Escolha os destinos, salve a versão e confira a autorização de envio.':
     'Sem grupo elegível na consulta atual. Atualize o NeoPep Connect.';
   }catch{if(current()&&token===loadToken){groups=[];renderGroups();connection.textContent='Diagnóstico indisponível. Despacho bloqueado.';}}
  }
  const richMode=()=>testWA&&(Boolean(publication)||draft.blocks.length!==1||draft.blocks.some(block=>block.type!=='text'||/(https?:\/\/|www\.)/i.test(block.text||''))||
   draft.blocks.map(block=>block.text||'').join('\n\n').trim().length>160);
  let checkDispatch=false,checkScheduled=false,productAppConfirmation=null,productWAConfirmation=null;
  const albumAllowed=()=>channel==='whatsapp'&&gates.whatsapp_rich?.album_ready===true&&!albumDraftIssue(draft.blocks);
  const productWAContext=()=>channel==='whatsapp'&&Boolean(publication)&&(officialWA||staging)&&(state.productRemote||hasProductDraft(draft.blocks));
  const officialProductContext=()=>channel==='app'&&!testApp&&Boolean(publication)&&!state.productRemote;
  const officialProductGallery=()=>officialProductContext()&&gates.app_product_gallery===true&&
   draft.blocks.filter(productDraft).every(b=>Array.isArray(b.product_media)&&b.product_media.length<=12&&
    b.product_media.every(p=>p?.source==='gallery'&&typeof p.path==='string'&&p.path.length>0));
  const officialProductReady=()=>officialProductGallery()&&(gates.app_official_push===true || (draft.app_settings?.popup_enabled!==false&&
   draft.app_settings?.push_requested!==true&&field('push')?.checked!==true));
  function dispatchIssues(scheduled){
   const issues=[],add=(key,label,pane,severity='warning')=>issues.push({key,label,pane,severity});
   if(publication?.paused)add('paused','Campanha desligada: reative na Central','settings','blocked');
   if(!draft.title.trim())add('title','Nome da publicação','settings');
   if(channel==='whatsapp'&&(!draft.groups.length||!draft.groups.every(id=>groups.some(g=>g.id===id&&g.state==='eligible'))))add('groups','Selecione grupos autorizados','groups');
   if(scheduled&&!draft.planned_local)add('time','Defina data e horário','schedule');
   if(editing||message.value.trim())add('text','Confirme o texto ou legenda','compose');
   if(!draft.blocks.length)add('content','Adicione conteúdo','menu');
   if(channel==='whatsapp'&&generalCaptionPlan(draft.blocks).error)add('general_caption','Confira a legenda geral e o limite de caracteres','compose','blocked');
   if((state.productRemote||hasProductDraft(draft.blocks))&&!testApp&&!officialProductReady()&&!productWAContext())add('product_draft',officialProductGallery()?'Para este formato, ative o pop-up e desative o push.':productHold,'menu','blocked');
   if(testApp&&(state.productRemote||hasProductDraft(draft.blocks))&&(!state.productRemote||!sameDraft(state.productSavedDraft,draft)))add('product_save','Salve a revisão privada antes de publicar','menu');
   if(usesNativeAlbum(draft.blocks)&&!albumAllowed())add('album','Álbum: confira a conexão e a compatibilidade do Connect com álbuns.','photo','blocked');
   if(channel==='whatsapp'&&!productWAContext()&&draft.blocks.length>6)add('limit','Limite de 6 blocos por grupo','menu');
   if(productWAContext()&&draft.blocks.some(b=>!['text','link','image','file','product_draft'].includes(b.type)))add('gallery_media','Confira os tipos de bloco aceitos pela galeria neste ambiente.','menu','blocked');
   if(draft.blocks.some(b=>b.type==='file')&&!libraryOriginalReady())add('file','Envio de arquivos bloqueado neste canal','file_help','blocked');
   if(channel==='whatsapp'&&(!gates.whatsapp_rich?.ready&&richMode()))add('connect',whatsappReadiness(gates,groups),'groups','blocked');
   if(testApp&&draft.app_settings?.popup_enabled===false)add('popup','Ative a exibição no App','audience');
   if(channel==='app'){
    if(!testApp&&gates.app_official_push!==true&&(draft.app_settings?.push_requested===true||field('push')?.checked===true||draft.app_settings?.popup_enabled===false))add('app_popup_only','Neste canal oficial, ative o pop-up e desative o push da publicação. Os avisos operacionais do Connect são independentes.','audience','blocked');
    if(testApp?!(testGate.enabled&&testGate.destinations>0&&testGate.destinations<=30&&testGate.audience_key):gates.app_enabled!==true)add('app_gate',testApp?'Homologação App não liberada ou sem contas autorizadas':'Publicação App desativada no servidor','schedule','blocked');
    const richApp=testApp?testGate.rich_popup===true:gates.app_rich_popup===true;
    if(!richApp&&draft.blocks.some(b=>b.type!=='text'))add('app_media','O canal ainda não aceita este conteúdo','menu','blocked');
   }
   if(scheduled&&draft.planned_local){const time=Date.parse(draft.planned_local+'-03:00');if(!Number.isFinite(time)||time<=Date.now())add('past','Escolha uma data e horário futuros','schedule');}
   return issues;
  }
  function paintIssues(){
   const items=dispatchIssues(checkScheduled);
   const render=rows=>rows.map(i=>`<button type="button" class="structured-issue ${i.severity}" data-pane-open="${i.pane}" aria-label="Corrigir: ${e(i.label)}"><span aria-hidden="true">${i.severity==='blocked'?'⊘':'!'}</span><span>${e(i.label)}</span><span aria-hidden="true">›</span></button>`).join('');
   const panel=$('[data-editor-issues]'),compact=$('[data-editor-issues-compact]');if(panel)panel.innerHTML=render(items);if(compact)compact.innerHTML=checkDispatch?render(items):'';
  }
  function showGate(){
   if(readOnly)return;
   paintIssues();
   const clean=state.remoteId&&sameDraft(state.savedDraft,draft)&&!message.value.trim()&&!editing;
   const rich=richMode();
   const enabled=publication&&channel==='whatsapp'?gates.whatsapp_rich?.ready===true:testApp?testGate.enabled&&testGate.destinations>0&&testGate.destinations<=30&&Boolean(testGate.audience_key):
    testWA?(rich?gates.whatsapp_rich?.ready===true:gates.whatsapp_test?.ready===true):channel==='app'?gates.app_enabled:gates.whatsapp_enabled;
   const textOnly=draft.blocks.length>0&&draft.blocks.every(block=>block.type==='text'&&!/(https?:\/\/|www\.)/i.test(block.text||''));
   const richBlocks=draft.blocks.length>0&&draft.blocks.length<=6&&draft.blocks.every(block=>
    ['text','image','link','product','document','community','file'].includes(block.type)&&
     (block.type!=='file'||(gates.whatsapp_rich?.originals_enabled===true&&Boolean(block.media_path)&&/\.(pdf|mp4|mov)$/.test(block.media_path)))&&
     (block.type!=='image'||Boolean(block.media_path))&&
     (block.type!=='link'||Boolean(validLink(block.url)))&&
     (!['product','document','community'].includes(block.type)||Boolean(block.ref))&&
     (block.type==='link'?(block.text||'').length<=160:
      ['image','product','document','community','file'].includes(block.type)?(block.text||'').length<=1000:
      (block.text||'').length<=2000));
   const eligible=channel==='app'||draft.groups.length>0&&draft.groups.every(id=>groups.some(row=>row.id===id&&row.state==='eligible'));
   const pinned=!testWA||(officialWA?draft.groups.length<=30&&draft.groups.every(id=>officialDestinations().includes(id)):
     draft.groups.length===1&&draft.groups[0]===authorizedDestination());
   const short=!testWA||draft.blocks.map(block=>block.text||'').join('\n\n').trim().length<=160;
   const appRich=channel==='app'&&(testApp?testGate.rich_popup===true:gates.app_rich_popup===true);
   const appBlocks=draft.blocks.length>0&&draft.blocks.length<=12&&draft.blocks.every(b=>['text','image','file','link','product','document','community',...((testApp||officialProductReady())?['product_draft']:[])].includes(b.type)
    &&(b.text||'').length<=2000&&!/(https?:\/\/|www\.)/i.test(b.text||'')
    &&(!['image','file'].includes(b.type)||Boolean(b.media_path))
    &&(b.type!=='file'||/\.(pdf|mp4|mov)$/.test(b.media_path||''))
    &&(b.type!=='link'||Boolean(validLink(b.url)))
    &&(!['product','document','community'].includes(b.type)||Boolean(b.ref)));
   const allow=Boolean((!hasNativeAlbum(draft.blocks)||albumAllowed())&&!state.productRemote&&(!hasProductDraft(draft.blocks)||officialProductReady())&&!(publication&&state.dispatchConfirmed)&&!publication?.paused&&(!publication||channel==='app'||rich)&&enabled&&clean&&eligible&&pinned&&(appRich?appBlocks:rich?richBlocks:textOnly&&short));
   dispatchReady.publish=Boolean(allow&&!(channel==='whatsapp'&&!testWA&&!gates.devices?.some(d=>d.ready)));
   dispatchReady.schedule=Boolean(allow&&draft.planned_local&&Date.parse(draft.planned_local+'-03:00')>Date.now()&&!(testWA&&!(rich?gates.whatsapp_rich?.ready:gates.whatsapp_test?.schedule_ready)));
   $('[data-editor=publish]').disabled=dispatching||saving||preparingDispatch;
   $('[data-editor=schedule]').disabled=dispatching||saving||preparingDispatch;
   for(const button of dialog.querySelectorAll('[data-editor=publish_now_panel],[data-editor=simulate],[data-editor=review_schedule],[data-editor=review_publish]'))button.disabled=dispatching||saving||preparingDispatch;
   $('[data-editor-summary]').textContent=dispatchSummary(Boolean(draft.planned_local));
   $('[data-dispatch-gate]').textContent=productWAContext()?'Galeria WhatsApp: confira a prévia, as permissões e o horário no servidor antes de confirmar.':testApp?
    (enabled?'Homologação App · '+testGate.destinations+' conta(s) autorizada(s) · somente no aplicativo, sem push.':'Homologação App indisponível. Use a simulação enquanto a lista e a ativação aguardam aprovação.'):
    testWA?(enabled?(rich?(officialWA?'Produção · até 6 blocos por grupo. Somente os destinos selecionados e sincronizados serão considerados. ':'Homologação rica · até 6 blocos: texto, imagem JPEG, produto, Biblioteca, Comunidade e link HTTPS, com legendas editáveis, somente no grupo autorizado. '):
     'Homologação WhatsApp · somente o grupo autorizado e texto sem links de até 160 caracteres. ')+
     ((rich?gates.whatsapp_rich?.ready:gates.whatsapp_test.schedule_ready)?'Agendamento disponível.':'Agendamento indisponível.'):
     (officialWA?'Produção aguardando confirmação do Connect e autorização do servidor.':'WhatsApp em simulação. Confira o Connect e o grupo autorizado.')):enabled?
    (appRich?'Notificações App com múltiplos conteúdos. Confira público, canais, frequência e horário.':'O despacho exige uma versão registrada, somente texto e destinos autorizados. Aceitação pelo cliente não confirma entrega.'):
    (channel==='app'?'Publicação e agendamento App desativados no servidor. Salvar e visualizar rascunhos continuam disponíveis.':'Despacho automático desativado no servidor.');
  }
  async function refreshGate(){
   if(testApp){
    try{
     const selected=draft.app_settings?.audience==='users'?draft.app_settings.targets:null;
     const key=selected?.join(',')||'';
     const result=await cloud.campaignTest?.('diagnostics',selected?{users:selected}:{});
     const nowSelected=draft.app_settings?.audience==='users'?draft.app_settings.targets:null;
     if(!current()||key!==(nowSelected?.join(',')||''))return;
     testGate=selected&&result?.destinations!==selected.length?{}:result||{};
    }
    catch{if(current())testGate={};}
    if(current())showGate();
    return;
   }
   if(typeof cloud.campaignDispatch!=='function')return;
   try{
    const result=await cloud.campaignDispatch('diagnostics',{});
    if(!current())return;
    gates=result||{};
    if(channel==='whatsapp'&&typeof cloud.campaignRich==='function'){
     try{gates.whatsapp_rich=await cloud.campaignRich('diagnostics');}
     catch(error){if(!current())return;gates.whatsapp_rich={ready:false,diagnosticError:whatsappDiagnosticError(error)};}
     if(!current())return;
    }
    if(channel==='whatsapp'&&gates.devices?.length){
     connection.textContent=gates.devices.map(d=>`${d.label} · ${d.ready?'Sessão recente':'Offline ou não verificada'}
      ${d.bridge_version?' · '+d.bridge_version:''}`).join(' / ');
    }
   }catch(error){if(current())gates=channel==='whatsapp'?{whatsapp_rich:{diagnosticError:whatsappDiagnosticError(error)}}:{};}
   if(current()){if(testWA)renderGroups();showGate();}
  }
  const outcomes={video_conversion_failed:'Vídeo não enviado: falha na conversão',paused_previous_421:'Envio pausado por rejeição anterior',rejected:'Rejeitado pelo WhatsApp',delivered:'Entrega confirmada',server_ack:'Recebido pelo WhatsApp',awaiting_confirmation:'Aguardando confirmação',refused:'Envio recusado',waiting:'Aguardando',leased:'Em preparação',started:'Em processamento',accepted:'Solicitação aceita · sem confirmação de entrega',
   uncertain:'Resultado incerto · revisar',failed:'Falhou',cancelled:'Cancelado'};
  async function showDispatch(){
   const root=$('[data-dispatch-results]');
   root.textContent='Consultando destinos…';
   try{
    const rows=testApp?await cloud.campaignTest('status',{editor_id:state.editorId}):await cloud.campaignDispatch(channel==='app'?'app_status':'status',{editor_id:state.editorId});
    let richRows=[];
    if(testWA&&typeof cloud.campaignRich==='function'){
     try{richRows=await cloud.campaignRich('status',{editor_id:state.editorId});}catch{}
    }
    if(!current())return;
    if(testApp){
     const labels={available:'Disponível no aplicativo',scheduled:'Programada',offered:'Oferecida ao aplicativo',displayed:'Exibição confirmada',cancelled:'Cancelada',revoked:'Conta removida',paused:'Pausada',expired:'Expirada'};
     root.innerHTML=rows.map(row=>`<article class="monitor-block"><strong>${e(row.title)}</strong>
      <p class="sub">${e(new Date(row.starts_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))} · somente homologação</p>
      <ul>${row.recipients.map(recipient=>`<li>${e(recipient.account_id)} · ${e(labels[recipient.status]||recipient.status)}</li>`).join('')}</ul>
      ${row.private_format===true&&!row.cancelled_at&&new Date(row.starts_at)>new Date()? `<button type="button" class="secondary" data-editor="replace_private_schedule" data-batch="${e(row.id)}" data-revision="${Number(row.revision)}">Atualizar agendamento com revisão salva</button>`:''}
      ${row.cancelled_at?'':`<button type="button" class="secondary" data-editor="cancel_batch" data-batch="${e(row.id)}">Cancelar campanha de Teste</button>`}</article>`).join('')||'Nenhuma campanha de homologação registrada.';
     return;
    }
    if(channel==='app'){
     root.innerHTML=rows.map(row=>`<article class="monitor-block">
      <strong>${e(row.title)} · ${row.cancelled_at?'Cancelada':row.status==='active'&&new Date(row.starts_at)>new Date()?'Programada':e(row.status)}</strong>
      <p class="sub">${e(new Date(row.starts_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))} · Push ${row.push_requested?'solicitado':'desligado'}</p>
      ${row.status==='active'&&new Date(row.starts_at)>new Date()?'<button type="button" class="secondary" data-editor="reschedule" data-batch="'+e(row.id)+'">Mover horário App</button> <button type="button" class="secondary" data-editor="cancel_batch" data-batch="'+e(row.id)+'">Cancelar App</button>':''}</article>`).join('')||'Nenhuma publicação App registrada.';
     return;
    }
    const richHtml=richHistoryGroups(richRows).map(group=>`<article class="monitor-block">
     <strong>${e(group.label)}</strong><p class="sub">${group.rows.length} bloco(s) neste lote</p>
     ${group.rows.map(row=>`<div class="monitor-block">
      <strong>Bloco ${e(row.sequence)} · ${e(labels[row.kind]||row.kind)} · ${e(row.blocked_by_previous?'Aguardando revisão de falha anterior neste grupo':outcomes[row.delivery_state||row.dispatch_state]||row.delivery_state||row.dispatch_state)}</strong>
      <p class="sub">Programado: ${e(new Date(row.scheduled_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))} · ${e(row.dispatch_attempts)} tentativa(s) · ${row.has_local_receipt||row.has_receipt?'Identificador local registrado':'Sem identificador local'}${row.blocked_reason==='previous_421'?' · Não transmitido':row.blocked_reason==='video_conversion'?' · Verifique o conversor':row.send_error_code?' · Código '+e(row.send_error_code):''}</p></div>`).join('')}
     ${group.rows.some(row=>row.dispatch_state==='waiting')?'<button type="button" class="secondary" data-editor="rich_cancel_batch" data-batch="'+e(group.rows[0].batch_id)+'">Cancelar pendentes de todo o lote</button>':''}</article>`).join('');
    root.innerHTML=richHtml+rows.map(row=>`<article class="monitor-block">
     <strong>${e(row.dispatch_jid)} · ${e(outcomes[row.dispatch_state]||row.dispatch_state)}</strong>
     <p class="sub">Operação ${e(row.id)} · ${e(new Date(row.dispatch_due).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))} · ${e(row.dispatch_attempts)} tentativa(s)${row.dispatch_cancel_requested?' · Cancelamento solicitado':''}</p>
     <ul>${row.attempts.map(a=>`<li>${e(a.event)} · ${e(new Date(a.recorded_at).toLocaleString('pt-BR'))}${a.receipt_id?' · Recibo '+e(a.receipt_id):''}</li>`).join('')}</ul>
     ${row.dispatch_state==='waiting'&&!testWA?'<button type="button" class="secondary" data-editor="reschedule" data-batch="'+e(row.dispatch_batch)+'" data-publication="'+e(row.id)+'">Mover para o horário planejado</button>':''}
     ${['waiting','leased','started'].includes(row.dispatch_state)?'<button type="button" class="secondary" data-editor="cancel_batch" data-batch="'+e(row.dispatch_batch)+'">Cancelar lote</button>':''}</article>`).join('')||'Nenhum destino agendado neste rascunho.';
   }catch{if(current())root.textContent='Histórico de despacho indisponível.';}
  }
  function dispatchSummary(scheduled){
   const names=draft.groups.map(id=>groups.find(group=>group.id===id)?.name||'Grupo indisponível');
   const destinations=testApp?'Somente '+(testGate.destinations||0)+' conta(s) de homologação · sem push':channel==='app'?('Público: '+(draft.app_settings?(draft.app_settings.audience==='all'?'Todos':(draft.app_settings.audience==='users'?draft.app_settings.targets.length+' usuário(s) selecionado(s)':draft.app_settings.targets.join(', ')))+' · '+(draft.app_settings.popup_enabled?'Pop-up':'Sem pop-up')+(draft.app_settings.push_requested?' · Push':''):({all:'Todos',free:'Free',premium:'Premium'}[draft.audience]||'Todos'))):`${names.length} grupo(s)${names.length?' · '+names.join(', '):''}`;
   const when=scheduled&&draft.planned_local?draft.planned_local.replace('T',' ')+' (São Paulo)':'Agora';
   const output=channel==='whatsapp'?generalCaptionPlan(draft.blocks).blocks:draft.blocks;
   const description=output.map(block=>labels[block.type]||block.type).join(', ')||'Sem conteúdo';
   const photos=draft.blocks.filter(block=>block.type==='image').length;
   const sequential=usesNativeAlbum(draft.blocks)?'Álbum nativo de fotos':channel==='whatsapp'&&photos>1?`${photos} fotos em mensagens separadas, na ordem da conversa`:'';
   const settings=draft.app_settings;
   let rules='';
   if(channel==='app'&&settings){
    const popup=settings.popup_enabled?`Até ${settings.max_views} exibição(ões) por conta${settings.max_views>1?', com intervalo mínimo de '+settings.frequency_hours+' h':''}.`:'Sem pop-up.';
    const expiry=settings.ends_local?' Disponível até '+settings.ends_local.replace('T',' ')+' (São Paulo).':'';
    const push=settings.push_requested?(testApp?' Push em revisão, sem envio em Teste.':' Push solicitado para dispositivos autorizados, sujeito à capacidade do ambiente.'):'';
    rules=popup+expiry+push;
   }
   return [destinations,when,`${output.length} bloco(s): ${description}`,sequential,rules].filter(Boolean).join(' · ');
  }
  function productAppIntent(scheduled,replacesBatch=null){
   if(!testApp||!current()||publication?.paused||!state.productRemote||!sameDraft(state.productSavedDraft,draft)
    ||editing||message.value.trim()||!draft.blocks.length||hasNativeAlbum(draft.blocks)
    ||draft.app_settings?.popup_enabled===false||testGate.enabled!==true
    ||!Number.isInteger(testGate.destinations)||testGate.destinations<1||testGate.destinations>30||!testGate.audience_key
    ||(scheduled&&(!draft.planned_local||!(Date.parse(draft.planned_local+'-03:00')>Date.now()))))return null;
   return {editor_id:state.editorId,revision:state.revision,local_time:scheduled?draft.planned_local:null,
    confirmed:true,destination_count:testGate.destinations,audience_key:testGate.audience_key,...(replacesBatch?{replaces_batch:replacesBatch}:{})};
  }
  const replacesOfficialApp=()=>channel==='app'&&Boolean(publication?.replaceBatch)&&!state.productRemote;
  async function requestDispatch(scheduled,trigger,replacesBatch=null){
   if(saving||dispatching||preparingDispatch||mediaSelectionBusy||!current())return;
   if(!flushCaptions())return;
   if(publication&&state.dispatchConfirmed){tell('Esta publicação já foi registrada. Volte à Central para editar e republicar.');return;}
   productAppConfirmation=null;productWAConfirmation=null;checkDispatch=true;checkScheduled=scheduled;paintIssues();
   openPane('schedule',trigger);
   const explain=text=>{$('[data-editor-simulation]').textContent=text;tell(text);};
   if(publication?.paused){explain('Campanha desligada. Volte à Central e reative antes de publicar.');return;}
   if(!draft.title.trim()){explain('Informe o nome da publicação em Ajustes.');return;}
   if(scheduled&&(!draft.planned_local||!(Date.parse(draft.planned_local+'-03:00')>Date.now()))){explain('Selecione uma data e um horário futuros para agendar. Para enviar agora, use Publicar agora.');return;}
   if(channel==='whatsapp'&&!draft.groups.length){explain('Selecione pelo menos um grupo sincronizado.');return;}
   if(editing||message.value.trim()){explain('Confirme o texto ou a legenda com a seta antes de continuar.');return;}
   if(!draft.blocks.length){explain('Adicione conteúdo antes de continuar.');return;}
   if(channel==='whatsapp'){const captionIssue=generalCaptionPlan(draft.blocks).error;if(captionIssue){explain(captionIssue);return;}}
   preparingDispatch=true;showGate();
   try{
   if(replacesOfficialApp()){
    if(!scheduled||!draft.planned_local){explain('Escolha um horário futuro para substituir o agendamento.');return;}
    if(testApp&&(!testGate.enabled||!testGate.audience_key||!testGate.destinations)){explain('Confirme os destinatários autorizados de Teste.');return;}
    pendingDispatch=true;
    $('[data-confirm-question]').textContent='Substituir o agendamento anterior?';
    $('[data-confirm-summary]').textContent=dispatchSummary(true);
    $('[data-confirm-content]').textContent=draft.blocks.map(block=>block.text||block.label||block.name||'').filter(Boolean).join('\n\n');
    openPane('confirmation',trigger);return;
   }
   if(productWAContext()){
    if(publication.replaceBatch&&!scheduled){explain('Este agendamento será substituído somente por outro horário futuro.');return;}
    const needsSave=!state.productRemote||!sameDraft(state.productSavedDraft,draft)||draft.blocks.some(b=>b.product_media?.some(p=>p.source==='custom'&&!p.wa_copy_ready));
    startPreparation(true,needsSave);explain('');
    if(needsSave)await saveRemote();
    if(!current())return;
    if(lastSaveError&&needsSave||!state.productRemote||!sameDraft(state.productSavedDraft,draft)||draft.blocks.some(b=>b.product_media?.some(p=>p.source==='custom'&&!p.wa_copy_ready))){explain(lastSaveError||'Não foi possível preparar a campanha. Tente novamente.');return;}
    if(scheduled&&Date.parse(draft.planned_local+'-03:00')<=Date.now()){explain('O horário escolhido passou durante a preparação. Escolha um novo horário. As imagens já preparadas serão aproveitadas.');return;}
    preparationView('Conferindo conteúdo e grupos…');
    const revision=state.revision,localFingerprint=stableDraft(draft);
    try{
     const args={campaign_id:publication.campaignId,publication_id:publication.id,revision,scheduled};
     const preview=await cloud.campaignCentral('product_preview',args);
     if(preview?.preview_valid===true)preparationView('Campanha conferida.',true);
     if(!current()||state.revision!==revision||stableDraft(draft)!==localFingerprint)return;
     if(preview?.preview_valid!==true){explain(({product_unavailable:'Produto indisponível.',offer_revalidation_required:'Oferta inválida ou vencida para o horário.',destination_not_authorized:'Um destino perdeu a autorização.',media_revalidation_required:'Imagem não autorizada ou indisponível.',media_version_missing:'Imagem sem versão verificável.',transport_limit:staging?'Limite de seis mensagens no grupo autorizado de Teste.':'Limite de 12 mensagens por grupo e 180 por lote.',mixed_blocks_not_supported_yet:'Este tipo de bloco ainda não foi autorizado junto à galeria.',custom_art_copy_required:'A cópia privada da arte não coincide com a original. Reabra e salve novamente.',offer_art_changed:'A oferta da arte mudou. Gere o selo novamente.',original_unavailable:'Arquivo original ou capacidade do Connect indisponível.',native_album_unavailable:'Confira o Connect 0.2.33, o grupo autorizado e a composição do álbum.',caption_too_long:'A legenda completa ultrapassa o limite.',invalid_schedule:'Confira a data e horário.'})[preview?.reason]||'O servidor não autorizou a composição.');return;}
     if(preview.publish_enabled!==true){
      const details=(preview.preview?.messages||[]).map((m,i)=>String(i+1)+'. '+(m.kind==='album'?'Álbum · '+(m.album_items?.length||0)+' fotos':m.kind==='image'?'Imagem':m.kind==='file'?'Arquivo · '+(m.original_name||''):m.kind==='link'?'Link':'Texto')+(m.kind==='album'?(m.album_items||[]).map((p,i)=>p.text?'\nFoto '+(i+1)+' · '+p.text:'').join(''):(m.body?' · '+m.body:''))).join('\n\n');
      explain('Prévia conferida: '+preview.message_count_per_group+' mensagem(ns) por grupo. Envio do novo formato ainda desativado no servidor.\n\n'+details);return;
     }
     const fp=preview.confirmation_fingerprint;
     if(typeof fp!=='string'||!/^[0-9a-f]{64}$/.test(fp))throw Error('invalid confirmation');
     const intent={...args,fingerprint:fp,confirmed:true,...(publication.replaceBatch?{batch_id:publication.replaceBatch}:{})};
     productWAConfirmation={localFingerprint,intent};
     pendingDispatch=scheduled;
     $('[data-confirm-question]').textContent=publication.replaceBatch?'Substituir o agendamento anterior?':scheduled?'Confirmar o agendamento da galeria?':'Autorizar o envio externo da galeria agora?';
     $('[data-confirm-summary]').textContent=draft.title+' · '+dispatchSummary(scheduled)+' · '+preview.message_count_per_group+' mensagem(ns) por grupo. Confirme que estes conteúdos podem ser divulgados aos destinos.';
     $('[data-confirm-content]').textContent=(preview.preview?.messages||[]).map((m,i)=>String(i+1)+'. '+(m.kind==='album'?'Álbum · '+(m.album_items?.length||0)+' fotos':m.kind==='image'?'Imagem':m.kind==='file'?'Arquivo · '+(m.original_name||''):m.kind==='link'?'Link':'Texto')+(m.kind==='album'?(m.album_items||[]).map((p,i)=>p.text?'\nFoto '+(i+1)+' · '+p.text:'').join(''):(m.body?' · '+m.body:''))).join('\n\n');
     openPane('confirmation',trigger);return;
    }catch{if(current())explain('Não foi possível conferir a galeria no servidor. Nenhum envio foi iniciado.');}
    return;
   }
   if(hasProductDraft(draft.blocks)&&officialProductContext()&&!officialProductReady()){
    explain('Publicação oficial deste bloco exige galeria autorizada, pop-up ativo, push desativado e servidor compatível.');return;
   }
   if(state.productRemote||(hasProductDraft(draft.blocks)&&!officialProductContext())){
    if(!state.productRemote||!sameDraft(state.productSavedDraft,draft)){
     explain('Salve a revisão atual antes de verificar a publicação.');return;
    }
    if(typeof cloud.campaignProductPublicationCheck!=='function'){explain(productHold);return;}
    const revision=state.revision,fingerprint=stableDraft(draft);
    startPreparation(false,false);explain('');preparationView('Conferindo campanha…');
    try{
     await refreshGate();
     if(!current()||state.revision!==revision||stableDraft(draft)!==fingerprint)return;
     const result=await cloud.campaignProductPublicationCheck(state.editorId,revision);
     if(!current()||state.revision!==revision||stableDraft(draft)!==fingerprint)return;
     const intent=productAppIntent(scheduled,replacesBatch);
     if(result?.ready===true&&result.scope==='test_app_only'&&intent){
      productAppConfirmation={fingerprint,intent};
      pendingDispatch=scheduled;
      $('[data-confirm-question]').textContent=replacesBatch?'Substituir o agendamento anterior pela revisão salva?':scheduled?'Confirmar agendamento de homologação?':'Publicar campanha de homologação agora?';
      $('[data-confirm-summary]').textContent=draft.title+' · '+dispatchSummary(scheduled);
      $('[data-confirm-content]').textContent=draft.blocks.map(block=>block.text||block.label||block.name||'').filter(Boolean).join('\n\n');
      openPane('confirmation',trigger);return;
     }
     explain(({product_unavailable:'Produto indisponível ou sem acesso para divulgação.',
      offer_expired:'Oferta vencida. Atualize o produto antes de continuar.',
      media_revalidation_required:'Uma mídia precisa de autorização para entrega.'})[result?.reason]||
      'Publicação deste formato indisponível: confira a autorização e as contas de homologação.');
    }catch{if(current()&&state.revision===revision&&stableDraft(draft)===fingerprint)explain('Não foi possível verificar a revisão. Reabra o rascunho e tente novamente.');}
    return;
   }
   if(testApp&&draft.app_settings?.popup_enabled===false){explain('Em Teste, somente o pop-up está disponível. Marque a exibição interna para homologar.');return;}
   if(draft.blocks.some(b=>b.type==='file')&&!libraryOriginalReady()){explain('Envio de arquivo original desativado no servidor. O rascunho foi preservado; use Capa + link quando disponível.');return;}
   startPreparation(false,false);explain('');
   if(!state.remoteId||!sameDraft(state.savedDraft,draft)){
    preparationView('Salvando campanha…');await saveRemote();
   }
   if(!current())return;
   preparationView('Conferindo conteúdo e grupos…');await refreshGate();if(!current())return;
   showGate();
   if(!dispatchReady[scheduled?'schedule':'publish']){
    explain(!sameDraft(state.savedDraft,draft)?lastSaveError||'Não foi possível confirmar a versão salva. Confira a conexão e tente novamente.':(dispatchIssues(scheduled).map(i=>i.label).join(' · ')||'Publicação indisponível: confira conteúdo e autorização do canal.'));
    return;
   }
   pendingDispatch=scheduled;
   $('[data-confirm-question]').textContent=scheduled?'Confirmar o agendamento desta campanha?':'Tem certeza de que deseja publicar esta campanha agora?';
   $('[data-confirm-summary]').textContent=draft.title+' · '+(channel==='app'?'App':'WhatsApp')+' · '+dispatchSummary(scheduled);
   $('[data-confirm-content]').textContent=draft.blocks.map(block=>block.text||block.label||block.name||'').filter(Boolean).join('\n\n');
   openPane('confirmation',trigger);
   }finally{preparingDispatch=false;preparation=null;const box=$('[data-campaign-preparation]');if(box)box.hidden=true;if(current())showGate();}
  }
  function dispatchCentral(action,intent,scheduled){
   const value=scheduled?field('wait_minutes')?.value:null;
   if(channel!=='whatsapp'||!value)return cloud.campaignCentral(action,intent);
   return cloud.campaignScheduleWithDeadline(action,intent,Number(value));
  }
  async function dispatch(scheduled){
   if(dispatching||saving||!current()||state.dispatchConfirmed&&publication)return;
   if(replacesOfficialApp()){if(scheduled)await saveRemote(true);return;}
   if(productWAContext()){
    const confirmation=productWAConfirmation;productWAConfirmation=null;
    const intent=confirmation?.intent;
    if(!intent||confirmation.localFingerprint!==stableDraft(draft)||intent.revision!==state.revision||intent.scheduled!==scheduled||!sameDraft(state.productSavedDraft,draft)||editing||message.value.trim()){
     tell('A revisão mudou. Confira novamente antes de confirmar.');return;
    }
    const key=JSON.stringify([intent,scheduled?field('wait_minutes')?.value:null]),request=state.dispatchAttempt?.fingerprint===key?state.dispatchAttempt:{fingerprint:key,id:uuid()};
    state.dispatchAttempt=request;saveLocal();dispatching=true;
    try{
     const result=await dispatchCentral(intent.batch_id?'product_replace':'product_publish',{...intent,request_id:request.id},scheduled);
     if(!current())return;
     if(!result?.batch_id)throw Error('publication unconfirmed');
     state.dispatchConfirmed=true;state.dispatchAttempt=null;const persisted=saveLocal();
     tell('Publicação registrada. Confira o histórico por grupo.');onSaved?.();
     if(persisted&&draftIsClean())dialog.close();
    }catch(error){if(current())tell(error?.code==='40001'?'Conteúdo ou preço mudou. Confira a prévia novamente.':'Operação não confirmada. Confira o histórico e repita com a mesma revisão.');}
    finally{dispatching=false;}
    return;
   }
   if(hasProductDraft(draft.blocks)&&officialProductContext()&&!officialProductReady()){
    tell('Autorização do bloco de produto não confirmada.');return;
   }
   if(state.productRemote||(hasProductDraft(draft.blocks)&&!officialProductContext())){
    const confirmation=productAppConfirmation;productAppConfirmation=null;
    const intent=productAppIntent(scheduled,confirmation?.intent?.replaces_batch||null);
    if(!confirmation||!intent||confirmation.fingerprint!==stableDraft(draft)||JSON.stringify(confirmation.intent)!==JSON.stringify(intent)){
     tell('A revisão ou os destinos mudaram. Confirme novamente.');return;
    }
    const fingerprint=JSON.stringify([intent,scheduled?field('wait_minutes')?.value:null]);
    const request=state.dispatchAttempt?.fingerprint===fingerprint?state.dispatchAttempt:{fingerprint,id:uuid()};
    state.dispatchAttempt=request;saveLocal();dispatching=true;
    try{
     const result=await cloud.campaignTest('publish',{...intent,request_id:request.id});
     if(!current())return;
     if(!result?.batch_id)throw Error('Publicação não confirmada');
     saveLocal();tell('Campanha de homologação registrada. Confira em Acompanhar destinos.');onSaved?.();
    }catch(error){if(current())tell(error?.code==='55000'?'Já existe um agendamento pendente. Use Acompanhar destinos para substituir o agendamento ou cancelá-lo.':'Não foi possível confirmar. Confira Acompanhar destinos e repita os mesmos dados para reconciliar.');}
    finally{dispatching=false;}
    return;
   }
   if(hasNativeAlbum(draft.blocks)&&!albumAllowed()){tell('Envio nativo de álbum exige Connect 0.2.33 conectado e grupo autorizado.');return;}
   showGate();if(!dispatchReady[scheduled?'schedule':'publish']){tell('A versão ou a autorização mudou. Confira antes de confirmar.');return;}
   const rich=testWA&&richMode();
   if(publication&&channel==='whatsapp'&&!rich){tell('O envio exige Connect compatível e destinos sincronizados autorizados.');return;}
    const action=rich?'publish':channel==='app'?'publish_app':'schedule_whatsapp';
   const base={editor_id:state.editorId,revision:state.revision,local_time:scheduled?draft.planned_local:null};
   const intent=testApp?{...base,confirmed:true,destination_count:testGate.destinations,audience_key:testGate.audience_key}:{...base,
    weekly_count:channel==='app'||testWA||!scheduled?1:Number(field('weekly_count').value),push:field('push')?.checked===true,
    ...(testWA?{confirmed:true,...(officialWA?{}:{homologation:true})}:channel==='app'?{confirmed:true}:{})};
   const fingerprint=JSON.stringify(intent);
   const request=state.dispatchAttempt?.fingerprint===fingerprint?state.dispatchAttempt:{fingerprint,id:uuid()};
   state.dispatchAttempt=request;saveLocal();dispatching=true;
   try{
    const result=publication?await dispatchCentral(scheduled?'schedule':'publish',{...intent,request_id:request.id,campaign_id:publication.campaignId,publication_id:publication.id},scheduled):testApp?await cloud.campaignTest('publish',{...intent,request_id:request.id}):
     rich?await cloud.campaignRich('publish',{...intent,request_id:request.id}):
     await cloud.campaignDispatch(action,{...intent,request_id:request.id});
    if(!current())return;
    if(publication){state.dispatchConfirmed=true;state.dispatchAttempt=null;}
    const persisted=saveLocal();tell(testApp?'Campanha App de homologação registrada. Confirme a exibição em Acompanhar destinos.':channel==='app'?'Campanha App registrada.':'Ocorrência registrada'+(result?.batch_id?' · '+result.batch_id:'')+'. Confira os resultados por destino.');
    onSaved?.();
    if(publication&&persisted&&draftIsClean()){dialog.close();}
   }catch{tell('Não foi possível confirmar a operação. Repita os mesmos dados para reconciliar.');}
   finally{dispatching=false;}
  }
  async function jpegForDispatch(blob){
   const url=URL.createObjectURL(blob),img=new Image();
   try{
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Imagem ilegível. Selecione um JPEG.'));img.src=url;});
    for(const edge of [1280,960,720,480]){
     const scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));
     const canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
     const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
     for(const quality of [.82,.68,.52]){
      const file=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Erro convertendo JPEG.')),'image/jpeg',quality));
      if(file.size>=4&&file.size<=1048576)return file;
     }
    }
    throw Error('Imagem acima do limite de 1 MB após otimização.');
   }finally{URL.revokeObjectURL(url);}
  }
  async function uploadRichImages(types=['image','document']){
   for(const block of draft.blocks){
    if(!types.includes(block.type)||block.media_path)continue;
    preparationView('Preparando imagem…');
    const reference=block.type==='document'?contentPreviews.get(block.ref):null;
    let localImage;
    if(block.type==='document'){
     if(!reference)throw Error('Aguarde a prévia autorizada da Biblioteca antes de salvar.');
     const mime=reference.file?.mime||'';
     if(mime!=='application/pdf'&&!mime.startsWith('video/'))continue;
     if(!reference.image&&!reference.coverBlob)throw Error('A capa não pôde ser gerada. Selecione a capa deste material antes de salvar.');
     localImage=await referenceCoverBlob(reference,previewAbort.signal,window.NEO_CONFIG?.supabaseUrl);
    }else localImage=await readDraftMedia(block.id);
    if(!localImage)throw Error('Imagem não encontrada neste dispositivo. Anexe novamente.');
    const jpeg=await jpegForDispatch(localImage);
    const path=account+'/'+block.id+'.jpg';
    // O SDK oficial e regenerado a partir de src/cloud.js. Aceitar tambem o
    // uploader legado enquanto abas PWA com um bundle antigo estiverem abertas.
    let stored;
    if(block.album_id&&typeof cloud.campaignMediaUpload!=='function')throw Error('Atualize o aplicativo para guardar álbum privado.');
    if(typeof cloud.campaignMediaUpload==='function'){
     stored=await cloud.campaignMediaUpload(path,jpeg);
    }else if(typeof cloud.uploadCampaignImage==='function'){
     stored=await cloud.uploadCampaignImage(jpeg);
    }else{
     throw Error('Versão antiga do aplicativo carregada. Reabra o NeoPep e tente salvar novamente.');
    }
    if(!current())throw Error('Sua conta mudou durante o upload.');
    if(typeof stored!=='string'||!new RegExp('^[a-f0-9-]{36}/[a-f0-9-]{36}\\.jpg$').test(stored)
      ||stored.split('/')[0]!==account)throw Error('O upload não retornou um caminho privado válido.');
    if(block.album_id&&stored!==path)throw Error('O caminho do álbum não foi confirmado.');
    block.media_path=stored;saveLocal();preparationView('Imagem preparada',true);
   }
  }
  async function uploadOriginalFiles(){
   for(const block of draft.blocks){
    if(block.type!=='file'||block.media_path)continue;
    preparationView('Preparando arquivo…');
    const file=await readDraftMedia(block.id);
    if(!file)throw Error('Anexe novamente o arquivo original antes de salvar.');
    if(file.type==='text/plain')continue; // TXT remains local, never dispatched as an original.
    if(!['application/pdf','video/mp4','video/quicktime'].includes(file.type)||typeof cloud.campaignOriginalUpload!=='function')throw Error('Atualize o aplicativo para guardar o arquivo original.');
    const path=account+'/'+uuid()+originalExt(file.type);
    const stored=await cloud.campaignOriginalUpload(path,file);
    if(!current()||stored!==path)throw Error('Não foi possível confirmar o armazenamento privado.');
    block.media_path=stored;saveLocal();preparationView('Arquivo preparado',true);
   }
  }
  async function readGalleryJPEG(url,bucket,path){
   const parsed=new URL(url);
   if(parsed.protocol!=='https:'||parsed.origin!==new URL(window.NEO_CONFIG.supabaseUrl).origin||parsed.username||parsed.password||
     parsed.pathname!=='/storage/v1/object/sign/'+bucket+'/'+path)throw Error('Origem da arte não autorizada.');
   const response=await fetch(parsed.href,{signal:previewAbort.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
   if(!response.ok||Number(response.headers.get('content-length'))>1048576)throw Error('Arte privada indisponível.');
   const blob=await response.blob();
   if(blob.type!=='image/jpeg'||blob.size<4||blob.size>1048576)throw Error('Arte JPEG inválida.');
   return blob;
  }
  async function prepareGalleryArtCopy(photo){
   const path=account+'/'+photo.id+'.jpg';
   if(photo.path!==path||typeof cloud.campaignMediaUpload!=='function'||typeof cloud.campaignImageURL!=='function')throw Error('Cópia privada da arte indisponível.');
   const source=await readGalleryJPEG(await cloud.campaignDraftArt(path),'neo-campaign-draft-art',path);
   if(!current())throw Error('Editor fechado.');
   try{const stored=await cloud.campaignMediaUpload(path,source);if(stored!==path)throw Error('Caminho divergente.');}
   catch{/* An interrupted or repeated upload may already have stored the same bytes. Verify below, never overwrite. */}
   const copy=await readGalleryJPEG(await cloud.campaignImageURL(path),'neo-campaign-images',path);
   const expected=new Uint8Array(await source.arrayBuffer()),actual=new Uint8Array(await copy.arrayBuffer());
   if(!current()||actual.length!==expected.length||!expected.every((byte,i)=>byte===actual[i]))throw Error('A cópia privada da arte não coincide com a original.');
   photo.wa_copy_ready=true;saveLocal();
  }
  let lastSaveError='';
  async function saveRemote(replaceSchedule=false){
   if(saving||dispatching||mediaSelectionBusy||!current())return;
   if(!flushCaptions())return;
   if(publication&&state.dispatchConfirmed){tell('Esta publicação já foi registrada. Volte à Central para editar e republicar.');return;}
   lastSaveError='';
   if(replacesOfficialApp()&&!replaceSchedule){if(saveLocal())tell('Alterações neste dispositivo. Use Programar para substituir o agendamento.');return;}
   if(replaceSchedule&&(!replacesOfficialApp()||publication.paused||!draft.planned_local||Date.parse(draft.planned_local+'-03:00')<=Date.now()||
      !draft.blocks.length||hasNativeAlbum(draft.blocks)||state.productRemote||(hasProductDraft(draft.blocks)&&!officialProductReady()))){
    tell('Confira o horário, o conteúdo e a autorização do agendamento.');return;
   }
   const editingBlock=editing&&draft.blocks.find(block=>block.id===editing);
   if(editingBlock&&['image','product','product_draft','document','community','link','file'].includes(editingBlock.type)){
    const caption=message.value.trim();
    const max=editingBlock.type==='link'?160:1000;
    if(caption.length>max){tell('A legenda deste item deve ter no máximo '+max+' caracteres.');return;}
    editingBlock.text=caption;if(['image','file'].includes(editingBlock.type))editingBlock.layout=caption?'caption':'separate';editing=null;message.value='';
    composeAction();render();changed();
   }
   if(editing||message.value.trim()){tell('Conclua o bloco de texto em edição antes de registrar a versão.');return;}
   if(!draft.title.trim()){tell('Informe o título do rascunho.');return;}
   if(state.productRemote||(hasProductDraft(draft.blocks)&&!officialProductGallery())){
    if(typeof cloud.campaignProductRevision!=='function'){if(saveLocal())tell(productHold);return;}
    if(!productWAContext()&&draft.blocks.some(block=>['image','file'].includes(block.type)&&!block.media_path)){
     if(saveLocal())tell('Este rascunho inclui anexos locais. Conserve a cópia neste dispositivo até registrar os anexos no servidor.');
     return;
    }
    saving=true;saveLocal();tell('Salvando campanha…');showGate();
    try{
     if(productWAContext()){
      if(draft.blocks.some(b=>b.type==='image'&&!b.media_path))await uploadRichImages(['image']);
      if(draft.blocks.some(b=>b.type==='file'&&!b.media_path))await uploadOriginalFiles();
      if(draft.blocks.some(b=>['image','file'].includes(b.type)&&!b.media_path))throw Error('Anexo sem formato autorizado para envio.');
     }
     for(const block of draft.blocks.filter(productDraft)){
      for(const photo of block.product_media){
       if(photo.source!=='custom')continue;
       const pendingPhoto=productWAContext()&&(!photo.path||!photo.wa_copy_ready);
       if(pendingPhoto)preparationView('Preparando foto do produto…');
       if(!photo.path){
        const blob=await readDraftMedia(photo.id);
        if(!blob||!current())throw Error('Arte local indisponível.');
        const path=account+'/'+photo.id+'.jpg';
        const stored=await cloud.campaignDraftArt(path,blob);
        if(!current()||stored!==path)throw Error('Caminho privado não confirmado.');
        photo.path=stored;saveLocal();
       }
       if(productWAContext()&&!photo.wa_copy_ready)await prepareGalleryArtCopy(photo);
       if(pendingPhoto)preparationView('Foto do produto preparada',true);
      }
     }
     if(!current())return;
     const snapshot=JSON.parse(JSON.stringify(draft)),fingerprint=JSON.stringify(snapshot);
     const attempt=state.productAttempt?.fingerprint===fingerprint?state.productAttempt:{fingerprint,id:uuid()};
     state.productAttempt=attempt;saveLocal();
     const payload={editor_id:state.editorId,request_id:attempt.id,revision:state.productRemote?state.revision:0,channel,draft:snapshot};
     preparationView('Salvando campanha…');
     const result=productWAContext()?await cloud.campaignCentral('product_save',{...payload,campaign_id:publication.campaignId,publication_id:publication.id}):await cloud.campaignProductRevision('save',payload);
     if(!current())return;
     state.productRemote=true;state.revision=result.revision;state.productAttempt=null;state.productSavedDraft=fingerprint;
     if(productWAContext()){state.remoteId=publication.id;state.savedDraft=fingerprint;}
     saveLocal();preparationView('Campanha salva',true);tell('Campanha salva.');onSaved?.(result);
    }catch(err){lastSaveError=err.code==='40001'?'A campanha mudou em outro dispositivo. Reabra o rascunho.':'Não foi possível salvar a campanha. Seu rascunho foi preservado. Tente novamente.';if(current())tell(lastSaveError);}
    finally{saving=false;if(current())showGate();}
    return;
   }
   if(hasNativeAlbum(draft.blocks)){
    if(channel!=='whatsapp'||albumDraftIssue(draft.blocks)){saveLocal();tell('Álbum inválido: mantenha de 2 a 4 fotos contíguas.');return;}
    saving=true;let capability;try{capability=await endpoint(cloud,'album_draft_capabilities');}catch{}finally{saving=false;}
    if(!current())return;
    if(capability?.album_drafts!==true){saveLocal();tell('Álbum salvo neste dispositivo. Registro remoto aguarda atualização do servidor.');return;}
   }
   if(advancedApp&&draft.app_settings){const a=draft.app_settings;if((!a.popup_enabled&&!a.push_requested)||(a.audience!=='all'&&!a.targets.length)||!a.weekdays.length||!a.opens_at||a.opens_at>=a.closes_at||!Number.isInteger(a.frequency_hours)||a.frequency_hours<1||a.frequency_hours>8760||!Number.isInteger(a.max_views)||a.max_views<1||a.max_views>100||!Number.isInteger(a.priority)||a.priority<0||a.priority>100){tell('Confira público, dias, horário, canais e limites de exibição.');return;}}
   if((hasNativeAlbum(draft.blocks)||testWA||testApp||channel==='app'&&gates.app_rich_popup===true)&&draft.blocks.some(b=>['image','document'].includes(b.type)&&!b.media_path)){
    saveLocal();saving=true;tell('Preparando mídia privada para homologação…');
    try{await uploadRichImages();}catch(error){if(current()){saveLocal();tell(/^(Load failed|Failed to fetch|NetworkError)$/i.test(error.message||'')?'Falha ao preparar ou enviar a capa. Seu rascunho foi mantido. Tente novamente.':error.message||'Não foi possível preparar a imagem. Seu rascunho foi mantido.');}saving=false;return;}
    saving=false;
   }
   if((channel==='app'&&(testApp?testGate.rich_popup===true:gates.app_rich_popup===true)||testWA&&Object.prototype.hasOwnProperty.call(gates.whatsapp_rich||{},'originals_enabled'))&&draft.blocks.some(b=>b.type==='file'&&!b.media_path)){
    saving=true;try{await uploadOriginalFiles();}catch(error){lastSaveError='Não foi possível enviar o documento ao armazenamento privado. '+(/no content provided/i.test(String(error?.message))?'O servidor recebeu o arquivo vazio. ': /Não foi possível ler o arquivo completo|Anexe novamente|Atualize o aplicativo/.test(String(error?.message))?error.message+' ':'')+'Seu rascunho foi preservado. Tente novamente.';if(current()){saveLocal();tell(lastSaveError);}return;}finally{saving=false;if(current())showGate();}
   }
   if(!current())return;
   const snapshot=JSON.parse(JSON.stringify(draft));
   const fingerprint=JSON.stringify(snapshot);
   const attempt=state.attempt?.fingerprint===fingerprint?state.attempt:{fingerprint,id:uuid()};
   state.attempt=attempt;
   saveLocal();saving=true;tell('Registrando versão de revisão…');
   try{
    const payload={editor_id:state.editorId,request_id:attempt.id,source_id:source,revision:state.revision,channel,draft:snapshot};
    const result=publication?await cloud.campaignCentral(replaceSchedule?'replace_schedule':'save',{...payload,
      campaign_id:publication.campaignId,publication_id:publication.id,...(replaceSchedule?{batch_id:publication.replaceBatch,confirmed:true,
       ...(testApp?{destination_count:testGate.destinations,audience_key:testGate.audience_key}:{})}:{})}):
     await endpoint(cloud,'save',payload);
    if(!current())return;
    if(replaceSchedule){
     if(result?.batch_id!==attempt.id||!Number.isInteger(result.revision))throw Error('Substituição sem confirmação');
     state.revision=result.revision;state.savedDraft=fingerprint;state.dispatchConfirmed=true;state.attempt=null;
     const persisted=saveLocal();
     tell('Agendamento substituído. A versão anterior foi preservada no histórico.');
     onSaved?.(result);
     if(persisted&&draftIsClean())dialog.close();
     return;
    }
    state.revision=result.revision;state.remoteId=result.campaign_id;state.attempt=null;
    state.savedDraft=fingerprint;showGate();
    saveLocal();tell('Versão '+state.revision+' registrada para revisão. Nenhum envio realizado.');
    onSaved?.(result);
   }catch(err){lastSaveError=err.code==='40001'?'A versão mudou. Reabra pela esteira para revisar.':'Não foi possível confirmar o registro. Repita sem alterar a versão para recuperar o resultado.';tell(lastSaveError);}
   finally{saving=false;if(current())showGate();}
  }
  const viewport=window.visualViewport;
  let viewportFrame=null,viewportSize='';
  const resize=()=>{
   if(viewportFrame!==null)return;
   viewportFrame=requestAnimationFrame(()=>{
    viewportFrame=null;
    if(!active||!dialog.open||Math.abs((viewport?.scale||1)-1)>.02)return;
    const height=Math.round(viewport?.height||window.innerHeight);
    const top=Math.max(0,Math.round(viewport?.offsetTop||0));
    const size=height+':'+top;
    if(size===viewportSize)return;
    viewportSize=size;
    dialog.style.setProperty('--structured-height',height+'px');
    dialog.style.setProperty('--structured-top',top+'px');
   });
  };
  viewport?.addEventListener('resize',resize);viewport?.addEventListener('scroll',resize);window.addEventListener('resize',resize);
  let campaignConnectMonitor=null;
  function finish(){
   if(!active)return;
   campaignConnectMonitor?.stop();
   if(stopOpen===stop)stopOpen=null;
   viewport?.removeEventListener('resize',resize);viewport?.removeEventListener('scroll',resize);window.removeEventListener('resize',resize);if(viewportFrame!==null)cancelAnimationFrame(viewportFrame);document.documentElement.classList.remove('neo-campaign-editor-open');
   active=false;cancelCatalog();previewAbort.abort();if(openedReference)window.NeoLibraryFiles?.close();clearTimeout(pending);clearTimeout(noticeTimer);clearTimeout(captionRepaint);window.removeEventListener('pagehide',saveLocal);
   for(const url of objectUrls)URL.revokeObjectURL(url);
   localMedia.clear();dialog.remove();onClosed?.();if(trigger?.isConnected&&!isTyping(trigger))trigger.focus({preventScroll:true});
  }
  function close(){
   dismissKeyboard();
   if(!flushCaptions())return false;
   if(saving||dispatching||preparingDispatch||mediaSelectionBusy){tell('Aguarde a preparação da campanha.');return false;}
   if(!saveLocal()&&!window.confirm('O rascunho não foi salvo. Sair mesmo assim?'))return false;
   dialog.close();return true;
  }
  const stop=()=>{if(dialog.open)dialog.close();finish();};
  stopOpen=stop;
  dialog.addEventListener('close',finish,{once:true});
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(dialog.classList.contains('structured-visual-review-mode'))visualReview(false);else if(sheet&&!sheet.hidden)closeSheet();else close();});
  window.addEventListener('pagehide',saveLocal);
  const appUsers=new Map((settingsApp().audience==='users'?settingsApp().targets:[]).map(id=>[id,null]));
  let appUsersOffset=0,appUsersQuery='',appUsersSequence=0,appUsersResults=[],appUsersReady=false;
  function renderAppUsers(){
   const label=row=>row?.name||'Conta selecionada';
   $('[data-app-user-count]').textContent=appUsers.size+' de 20 contas selecionadas';
   $('[data-app-user-selected]').innerHTML=[...appUsers].map(([id,row])=>`<span>${e(label(row))} <button type="button" class="text-btn" data-editor="app_user_remove" data-id="${e(id)}">Remover</button></span>`).join('');
   $('[data-app-user-results]').innerHTML=appUsersResults.slice(0,25).map(row=>`<button type="button" class="secondary" data-editor="app_user_add" data-id="${e(row.id)}" ${appUsers.has(row.id)||appUsers.size>=20?'disabled':''}>${e(label(row))}${row.email?' · '+e(row.email):''}</button>`).join('');
   $('[data-editor=app_user_more]').hidden=appUsersResults.length<26;
  }
  async function searchAppUsers(more=false,hydrate=false){
   if(!appUsersReady)return;
   const term=field('app_user_search').value.trim();
   if(!hydrate&&term.length<2){tell('Digite pelo menos dois caracteres.');return;}
   const offset=more&&term===appUsersQuery?appUsersOffset+25:0;
   const seq=++appUsersSequence;
   try{
    const rows=await cloud.campaignAppReport('users',hydrate?{selected:[...appUsers.keys()]}:{search:term,offset});
    if(!current()||seq!==appUsersSequence||!Array.isArray(rows))return;
    if(hydrate){for(const row of rows)if(appUsers.has(row.id))appUsers.set(row.id,row);}
    else{appUsersResults=rows;appUsersOffset=offset;appUsersQuery=term;if(!rows.length)tell('Nenhuma conta encontrada.');}
    renderAppUsers();
   }catch{if(current()&&seq===appUsersSequence)tell('Busca de usuários indisponível.');}
  }
  async function loadAppUserCapability(){
   if(!advancedApp||typeof cloud.campaignAppReport!=='function')return;
   try{const enabled=await cloud.campaignAppReport('selected_users_ready');if(!current()||enabled!==true||appUsersReady)return;
    appUsersReady=true;
    const option=document.createElement('option');option.value='users';option.textContent='Usuários selecionados';field('app_audience').append(option);
    if(settingsApp().audience==='users')field('app_audience').value='users';
    syncAppSettingsFields();renderAppUsers();
    if(appUsers.size)void searchAppUsers(false,true);
   }catch{}
  }
  function syncAppSettingsFields(){
   const audience=field('app_audience').value;
   $('[data-app-plans]').hidden=audience!=='plan';
   $('[data-app-segments]').hidden=audience!=='segment';
   $('[data-app-users]').hidden=audience!=='users';
   $('[data-app-popup-rules]').hidden=!field('app_popup').checked;
   $('[data-app-frequency]').hidden=Number(field('app_views').value)<=1;
   $('[data-app-frequency-custom]').hidden=field('app_frequency_choice').value!=='custom';
  }
  let appPlansLoading=false;
  async function loadAppPlans(){
   if(!advancedApp||appPlansLoading)return;
   appPlansLoading=true;
   const list=$('[data-app-plan-options]'),status=$('[data-app-plan-status]');
   let plans=[];
   try{plans=await cloud.campaignAppReport('plans');}
   catch{if(current())status.textContent='Não foi possível consultar os planos cadastrados.';appPlansLoading=false;}
   if(!current())return;
   if(!Array.isArray(plans))plans=[];
   const a=settingsApp(),selected=a.audience==='plan'?a.targets:[];
   const rows=[...new Set([...plans,...selected])].filter(code=>typeof code==='string'&&/^[a-z0-9_-]{1,40}$/.test(code));
   list.innerHTML=rows.map(code=>`<label class="check"><input type="checkbox" name="app_plan" value="${e(code)}" ${selected.includes(code)?'checked':''}> ${e(code)}</label>`).join('');
   if(!rows.length&&!status.textContent)status.textContent='Nenhum plano atribuído foi encontrado.';
  }
  if(advancedApp){syncAppSettingsFields();void loadAppUserCapability();}
  dialog.addEventListener('input',event=>{
   const name=event.target.name;
   if(name==='group_search'){renderGroups();return;}
   if(advancedApp&&name.startsWith('app_')&&name!=='app_user_search'){
    const audience=field('app_audience').value;
    const checked=key=>[...dialog.querySelectorAll('[name="'+key+'"]:checked')].map(x=>x.value);
    syncAppSettingsFields();
    draft.app_settings={audience,targets:audience==='plan'?($('[data-app-plan-options]').children.length?checked('app_plan'):(settingsApp().audience==='plan'?settingsApp().targets:[])):audience==='segment'?checked('app_segment'):audience==='users'?[...appUsers.keys()]:[],popup_enabled:field('app_popup').checked,push_requested:field('app_push').checked,frequency_hours:Number(field('app_frequency_choice').value==='custom'?field('app_frequency').value:field('app_frequency_choice').value),max_views:Number(field('app_views').value),priority:Number(field('app_priority').value),weekdays:checked('app_day').map(Number),opens_at:field('app_open').value,closes_at:field('app_close').value||'24:00',ends_local:field('app_end').value};
    changed();if(testApp&&name==='app_audience')void refreshGate();return;
   }
   if(['title','planned_local','audience'].includes(name)){draft[name]=event.target.value;if(name==='title')$('[data-campaign-name]').textContent=draft.title;changed();}
   if(name==='message')changed();
   if(['weekly_count','push','photo_quality'].includes(name))changed();
  });
  dialog.addEventListener('change',async event=>{
   const input=event.target;
   if(readOnly&&input.name==='preview_mode'&&previewModes){
    const model=previewModes(input.value);draft.blocks=model.blocks;previewImages=model.images;render();return;
   }
   if(input.dataset.generalCaptionPosition){
    const id=input.dataset.generalCaptionPosition,index=draft.blocks.findIndex(b=>b.id===id);
    if(index<0||!['first','last','separate'].includes(input.value)||saving||dispatching||preparingDispatch)return;
    generalCaptionPositions.set(id,input.value);
    const next=draft.blocks[index+1],text=pendingGeneralCaptions.get(id)??(isGeneralCaption(next)?next.text:'');
    pendingGeneralCaptions.set(id,text);if(!flushCaptions()){saveLocal();return;}render();saveLocal();return;
   }
   if(input.dataset.editorGroup){
    const id=input.dataset.editorGroup;
    if(!input.checked)draft.groups=draft.groups.filter(key=>key!==id);
    else if(groupSelectable(id)&&groups.some(row=>row.id===id&&row.state==='eligible')&&draft.groups.length<30&&!draft.groups.some(key=>groupIdentity(key)===groupIdentity(id)))draft.groups.push(id);
    else{input.checked=false;tell('Selecione até 30 grupos elegíveis, distintos e sincronizados no Connect.');return;}
    renderGroups();changed();
   }
   if(input.name==='reference_cover'){
    const model=contentPreviews.get(input.dataset.ref),file=input.files?.[0];
    if(!model||!file||!current())return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024){
     tell('Escolha uma imagem JPEG, PNG ou WebP de até 10 MB.');return;
    }
    try{
     const jpeg=await jpegForDispatch(file);
     const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(jpeg);
     });
     if(current()){model.coverBlob=jpeg;model.image=data;render();changed();}
    }catch{if(current())tell('Não foi possível preparar a capa selecionada.');}
    return;
   }
   if(input.dataset.productUpload!==undefined){
    const block=draft.blocks.find(item=>item.id===input.dataset.productUpload),files=Array.from(input.files||[]);
    const slot=input.hasAttribute('data-product-replace')?Number(input.dataset.productReplace):null;
    const original=slot===null?null:block?.product_media?.[slot];
    input.value='';
    if(!productDraft(block)||!files.length||mediaSelectionBusy||(slot!==null&&(!original||files.length!==1)))return;
    const added=slot===null?files.length:0;
    if(block.product_media.length+added>productMediaLimit){
     tell('A composição comporta até '+productMediaLimit+' imagens. Reduza a seleção ou remova imagens antes de continuar.');return;
    }
    const validFile=file=>file.size>0&&file.size<=50*1024*1024&&
     (/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(file.type)||/\.(heic|heif)$/i.test(file.name));
    if(!files.every(validFile)){tell('Selecione somente imagens válidas de até 50 MB cada.');return;}
    const valid=()=>current()&&draft.blocks.includes(block)&&block.product_media.length+added<=productMediaLimit&&(slot===null||block.product_media[slot]===original);
    mediaSelectionBusy=true;
    try{
     const prepared=[],quality=field('photo_quality').value;
     for(const file of files){
      const jpeg=await jpegForDispatch(await prepareImage(file,quality));
      if(!valid())return;
      prepared.push({id:uuid(),jpeg});
     }
     await storeMedia('readwrite',store=>{for(const image of prepared)store.put(image.jpeg,mediaKey(image.id));});
     if(!valid()){
      await storeMedia('readwrite',store=>{for(const image of prepared)store.delete(mediaKey(image.id));}).catch(()=>{});
      return;
     }
     const photos=prepared.map(({id})=>({source:'custom',id,...(original?.caption?{caption:original.caption}:{})}));
     if(slot===null)block.product_media.push(...photos);else block.product_media.splice(slot,1,...photos);
     render();changed();saveLocal();
    }catch{if(current())tell('Falha ao guardar as imagens. O bloco anterior foi preservado.');}
    finally{mediaSelectionBusy=false;}
    return;
   }
   if(input.name!=='media')return;
   let file=input.files?.[0];
   if(!file||mediaSelectionBusy)return;
   if(pickingAlbum){
    const files=Array.from(input.files||[]);input.value='';input.multiple=false;pickingAlbum=false;
    if(editing||message.value.trim()||files.length<2||files.length>4||draft.blocks.length+files.length>32||files.some(f=>!f.size||f.size>50*1024*1024||!(/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(f.type)||/\.(heic|heif)$/i.test(f.name)))){tell('Conclua a edição e escolha de 2 a 4 fotos válidas, dentro do limite de 32 blocos.');return;}
    mediaSelectionBusy=true;const prepared=[];
    try{
     for(const file of files){const image=await prepareImage(file,field('photo_quality').value);if(!current())return;const jpeg=await jpegForDispatch(image);if(!current())return;prepared.push({id:uuid(),jpeg,name:String(file.name||'Foto').slice(0,120)});}
     if(!current()||draft.blocks.length+prepared.length>32)return;
     await storeMedia('readwrite',store=>{for(const row of prepared)store.put(row.jpeg,mediaKey(row.id));});
     if(!current()||draft.blocks.length+prepared.length>32){await storeMedia('readwrite',store=>{for(const row of prepared)store.delete(mediaKey(row.id));}).catch(()=>{});return;}
     const albumId=channel==='whatsapp'?uuid():null;
     draft.blocks.push(...prepared.map(row=>({id:row.id,type:'image',name:row.name,layout:'caption',text:'',...(albumId?{album_id:albumId}:{})})));captionTarget=null;composeAction();closeSheet();render();changed();saveLocal();tell(albumId?'Álbum nativo preparado. Adicione legendas individuais e geral.':channel==='whatsapp'?'Fotos preparadas na ordem da conversa. Cada foto terá sua própria mensagem.':'Fotos adicionadas na ordem da publicação.');
    }catch{if(current())tell('Não foi possível preparar todas as fotos. O rascunho anterior foi mantido.');}
    finally{mediaSelectionBusy=false;}
    return;
   }
   const replacement=replacingImage;replacingImage=null;
   const videoPick=pickingVideo||file.type.startsWith('video/')||/\.(mp4|mov|m4v)$/i.test(file.name);
   if(videoPick){
    mediaSelectionBusy=true;const select=$('[data-editor=choose_video]');if(select)select.disabled=true;
    tell('Lendo vídeo da fototeca…');
    try{file=await selectedVideo(file);if(!current())return;}
    catch(error){if(current())tell(error.message||'Não foi possível ler o vídeo.');return;}
    finally{input.value='';mediaSelectionBusy=false;if(select)select.disabled=false;}
   }else input.value='';
   const image=/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(file.type)||/\.(heic|heif)$/i.test(file.name);
   if((!image&&!['application/pdf','video/mp4','video/quicktime','text/plain'].includes(file.type))||!file.size||file.size>(image?50*1024*1024:originalLimit(file.type))||(!replacement&&draft.blocks.length>=32)||(replacement&&!image)){
    tell('Selecione foto, PDF ou vídeo MP4/MOV de até 50 MB, ou TXT de até 5 MB, dentro do limite de blocos.');return;
   }
   const id=uuid(),layout=field(image?'layout':videoOriginal(file.type)&&sheet.dataset.activePane==='video'?'video_layout':'file_layout')?.value||'caption';
   try{
    if(file.type==='application/pdf'&&(await file.slice(0,5).text())!=='%PDF-'){tell('PDF inválido.');return;}
    const asset=image?await prepareImage(file,field('photo_quality').value):file;
    if(!current())return;
    if(videoPick)tell('Guardando vídeo no rascunho…');
    await storeMedia('readwrite',store=>store.put(asset,mediaKey(id)));
    if(!current())return;
    if(replacement){
     const slot=draft.blocks.indexOf(replacement);
     if(slot<0){void storeMedia('readwrite',store=>store.delete(mediaKey(id))).catch(()=>{});return;}
     const next={...replacement,id,name:String(file.name||'Foto').slice(0,120)};
     delete next.media_path;
     draft.blocks[slot]=next;
     if(pendingGeneralCaptions.has(replacement.id)){pendingGeneralCaptions.set(id,pendingGeneralCaptions.get(replacement.id));pendingGeneralCaptions.delete(replacement.id);}
     if(generalCaptionPositions.has(replacement.id)){generalCaptionPositions.set(id,generalCaptionPositions.get(replacement.id));generalCaptionPositions.delete(replacement.id);}
     if(captionTarget===replacement.id)captionTarget=id;
     if(editing===replacement.id)editing=id;
     closeSheet();render();composeAction();changed();return;
    }
    if(draft.blocks.length>=32){void storeMedia('readwrite',store=>store.delete(mediaKey(id))).catch(()=>{});return;}
    if(videoPick){localMedia.clear();localMedia.set(id,asset);}
    draft.blocks.push({id,type:image?'image':'file',name:(image?file.name:file.name.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_')).slice(0,120),layout,text:''});
    if(image||['application/pdf','video/mp4','video/quicktime'].includes(file.type)){captionTarget=id;if(layout==='caption'&&!message.value.trim()&&!editing)editing=id;composeAction();}
    closeSheet();render();changed();if(videoPick){tell('Vídeo anexado. Confira a prévia na conversa.');}
   }catch(error){if(current())tell('Não foi possível guardar o arquivo neste dispositivo: '+(error?.message||'tente novamente.'));}
  });
  function cancelCatalog(){catalogController?.abort();catalogController=null;catalogToken++;catalogGenerating=false;catalogReady=false;}
  function catalogCurrent(token,signal){return current()&&token===catalogToken&&!signal.aborted&&!sheet.hidden&&sheet.dataset.activePane==='catalog';}
  const catalogPrice=row=>Number.isSafeInteger(row.price_cents)&&row.price_cents>=0?(row.price_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Preço indisponível';
  async function catalogPool(rows,work,valid){let next=0;await Promise.all(Array.from({length:Math.min(3,rows.length)},async()=>{while(valid()&&next<rows.length){const i=next++;try{await work(rows[i],i);}catch{}}}));}
  function catalogStatus(){const button=$('[data-editor="prepare_thumbs"]'),status=$('[data-catalog-thumb-status]');if(!button||!status)return;
   if(catalogKind==='community'){button.hidden=true;status.textContent='';return;}
   const missing=catalogRows.filter(row=>row.thumbSource&&!row.thumb).length;
   button.hidden=!catalogReady||!missing;button.disabled=catalogGenerating;
   if(catalogKind==='product'&&!catalogReady){status.textContent='';return;}
   status.textContent=catalogGenerating?'Preparando miniaturas faltantes…':!catalogReady?'Miniaturas serão disponibilizadas após a atualização do armazenamento.':missing?missing+' miniatura(s) ainda não preparadas.':'';
  }
  function showCatalogThumb(box,row,i,token,signal){if(!catalogCurrent(token,signal)||!row.thumb)return;const holder=box.querySelector('[data-catalog-thumb="'+i+'"]');if(!holder)return;
   const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.width=160;img.height=160;
   img.onerror=()=>{if(catalogCurrent(token,signal)){row.thumb='';holder.innerHTML=icon(row.kind==='product'?'product':row.kind==='community'?'group':'file');if(row.kind!=='community')catalogStatus();}};
   img.src=row.thumb;holder.replaceChildren(img);
  }
  async function smallCatalogJpeg(src,signal){
   if(!src||signal.aborted)throw Error('Prévia indisponível.');
   const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';
   try{
    await new Promise((resolve,reject)=>{const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);img.onload=img.onerror=null;};const abort=()=>{cleanup();reject(Error('Cancelado'));};const timer=setTimeout(abort,12000);signal.addEventListener('abort',abort,{once:true});img.onload=()=>{cleanup();resolve();};img.onerror=abort;img.src=src;});
    if(signal.aborted||!img.naturalWidth||!img.naturalHeight)throw Error('Prévia indisponível.');
    const scale=Math.min(1,160/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.64));if(!blob||blob.size>65536)throw Error('Miniatura acima do limite.');return blob;
   }finally{img.removeAttribute('src');}
  }
  async function prepareCatalogThumbs(){
   const controller=catalogController,token=catalogToken,box=$('[data-editor-catalog]');if(!controller||!catalogReady||catalogGenerating)return;const {signal}=controller,valid=()=>catalogCurrent(token,signal);if(!valid())return;
   catalogGenerating=true;catalogStatus();
   // Explicit, one-time preparation. The normal catalog never downloads original files.
   const rows=catalogRows.map((row,i)=>({row,i})).filter(({row})=>row.thumbSource&&!row.thumb);
   let failures=0;
   // Single original at a time to avoid simultaneous large video/PDF requests.
   try{for(const {row,i} of rows){if(!valid())return;try{
    const {kind,path,file}=row.thumbSource;let src=kind==='shop'?await cloud.shopPhotoURL(path):await cloud.libraryMediaURL(file,false);if(!valid())return;
    if(file?.mime==='application/pdf')src=await window.NeoLibraryFiles?.pdfCover?.(src,signal);
    else if(file?.mime?.startsWith('video/'))src=await videoCover(src,signal);
    if(!valid())return;const blob=await smallCatalogJpeg(src,signal);if(!valid())return;
    row.thumb=await cloud.campaignThumbnailUpload(kind,path,blob);if(!valid())return;showCatalogThumb(box,row,i,token,signal);
   }catch{failures++;}}}finally{if(valid()){catalogGenerating=false;catalogStatus();if(failures)$('[data-catalog-thumb-status]').textContent=failures+' miniatura(s) indisponíveis. Tente novamente.';}}
  }
  function libraryFileDraftReady(){
   // Storage preparation is separate from the explicit dispatch gate. No dispatch is performed here.
   return libraryOriginalReady()||channel==='whatsapp'&&testWA&&Object.prototype.hasOwnProperty.call(gates.whatsapp_rich||{},'originals_enabled')&&typeof cloud.campaignOriginalUpload==='function';
  }
  function libraryOriginalReady(){
   return channel==='app'?(testApp?testGate.rich_popup===true:gates.app_rich_popup===true):testWA&&gates.whatsapp_rich?.originals_enabled===true;
  }
  function libraryShareActive(s){return current()&&libraryShare===s&&!sheet.hidden&&sheet.dataset.activePane==='library_share';}
  function addCatalogReference(row){
   const keepText=!editing&&Boolean(message.value.trim());
   if(editing&&!commitEdit())return;
   const id=uuid();
   if(draft.blocks.length>=32){tell('Limite de 32 blocos por rascunho.');return;}
   draft.blocks.push({id,type:row.kind,ref:row.id,label:row.kind==='community'?'Publicação da Comunidade':row.label,text:''});
   captionTarget=id;if(!keepText){editing=id;message.value='';}
   render();changed();composeAction();closeSheet();
   tell(keepText?'Item adicionado. Seu texto provisório continua em edição.':'Item adicionado. Escreva a legenda e confirme com a seta.');

  }
  async function chooseCommunityShare(row,trigger){
    openPane('community_share',trigger);
    const session=communityShare={row,busy:false,post:null};
    const status=$('[data-community-share-status]'),box=$('[data-community-share-preview]');
    const button=$('[data-editor="community_import"]');
    button.disabled=true;box.replaceChildren();status.textContent='Carregando publicação…';
    try{
     communityFeed=null;
     const post=(await communityRows()).find(p=>p.id===row.id);
     if(!communityShareActive(session))return;
     if(!post)throw Error('A publicação não está mais disponível.');
     session.post=post;
     const model={meta:[post.alias,post.created_at&&new Date(post.created_at).toLocaleString('pt-BR')].filter(Boolean).join(' · '),excerpt:post.body||'',snapshot:post.snapshot,hasPhoto:Boolean(post.photo_path||post.body==='Foto compartilhada'),communityFile:post.file?.name};
     if(post.photo_path&&typeof cloud.communityPhotoURL==='function')try{model.image=await cloud.communityPhotoURL(post.photo_path);model.imageExpires=Date.now()+40000;}catch{}
     if(!communityShareActive(session))return;
     contentPreviews.set(post.id,model);
     box.innerHTML=referenceCard({type:'community',ref:post.id});
     button.disabled=false;status.textContent=post.file?'O documento permanece na referência original; texto e foto são editáveis.':'';
    }catch(error){if(communityShareActive(session))status.textContent=error.message||'Não foi possível consultar a publicação.';}
   }
   function communityShareActive(session){return current()&&communityShare===session&&!sheet.hidden&&sheet.dataset.activePane==='community_share';}
   async function importCommunity(){
    const session=communityShare;if(!session?.post||session.busy||!communityShareActive(session))return;
    const status=$('[data-community-share-status]'),button=$('[data-editor="community_import"]');
    if(!window.confirm('Confirme que você tem autorização para reutilizar esta publicação com o público escolhido para a campanha. A foto já compartilhada será copiada para o rascunho, sem envio automático. Continuar?'))return;
    session.busy=true;button.disabled=true;status.textContent='Preparando conteúdo editável…';
    let storedId=null,committed=false;
    try{
     communityFeed=null;
     const post=(await communityRows()).find(p=>p.id===session.row.id);
     if(!communityShareActive(session))return;
     if(!post)throw Error('A publicação não está mais disponível.');
     const blocks=[];
     if(post.snapshot){
      const holder=document.createElement('div');holder.innerHTML=communitySummaryCard(post.snapshot);
      const lines=Array.from(holder.querySelectorAll('dl>div')).map(item=>[item.querySelector('dt')?.textContent,item.querySelector('dd')?.textContent].filter(Boolean).join(': '));
      if(lines.length)blocks.push(...communityTextBlocks(['Resumo de evolução compartilhado',...lines].join('\n')));
     }
     if(post.photo_path)blocks.push({type:'image',layout:'caption',text:'',name:'publicacao-comunidade.jpg'});
     else if(post.body==='Foto compartilhada')throw Error('A imagem original não está disponível. Use a referência ou tente novamente.');
     if(post.body&&!(post.photo_path&&post.body==='Foto compartilhada'))blocks.push(...communityTextBlocks(post.body));
     if(post.file)blocks.push({type:'link',url:linkFor({type:'community',ref:post.id}),text:'Documento da publicação original — acesse na Comunidade'});
     if(!blocks.length)throw Error('Não há conteúdo editável disponível.');
     if(draft.blocks.length+blocks.length>32)throw Error('Limite de 32 blocos por rascunho.');
     const prepared=blocks.map(block=>({id:uuid(),...block})),image=prepared.find(b=>b.type==='image');
     if(image){
      const blob=await communityPhotoBlob(cloud,post.photo_path,previewAbort.signal,window.NEO_CONFIG?.supabaseUrl);
      if(!communityShareActive(session))return;
      storedId=image.id;
      await storeMedia('readwrite',store=>store.put(blob,mediaKey(image.id)));
     }
     if(!communityShareActive(session))return;
     if(draft.blocks.length+prepared.length>32)throw Error('Limite de 32 blocos por rascunho.');
     if(editing&&!commitEdit())throw Error('Confirme a legenda em edição antes de importar.');
     draft.blocks.push(...prepared);committed=true;
     if(image)captionTarget=image.id;
     render();changed();closeSheet();
     if(saveLocal())tell('Publicação importada. Edite, mova ou exclua cada bloco; nenhum envio realizado.');
    }catch(error){if(communityShareActive(session))status.textContent=error.message||'Não foi possível importar a publicação.';}
    finally{
     if(storedId&&!committed)await storeMedia('readwrite',store=>store.delete(mediaKey(storedId))).catch(()=>{});
     session.busy=false;if(communityShareActive(session))button.disabled=false;
    }
   }
  async function applyProductBadge(block,slot,verified=null){
   if(readOnly||mediaSelectionBusy||!block.product_media[slot]||block.product_media[slot].offer_snapshot)return;
   const photo=block.product_media[slot],id=uuid();
    const valid=()=>current()&&draft.blocks.includes(block)&&block.product_media[slot]===photo;
    mediaSelectionBusy=true;
    try{
     const item=verified||await cloud.campaignProductDraft('get',{id:block.ref}),offer=productOffer(item);
     if(!valid())return;
     if(!offer)throw Error('Oferta atual indisponível.');
     draftProducts.set(block.ref,item);
     const asset=await productDraftAsset(block,photo);
     if(!asset)throw Error('Imagem indisponível.');
     let source=asset;
     if(typeof asset==='string'){
      const response=await fetch(asset,{signal:previewAbort.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
      if(!response.ok||Number(response.headers.get('content-length'))>10*1024*1024)throw Error('Imagem indisponível.');
      source=await response.blob();
     }
     if(!source.size||source.size>10*1024*1024||!/^image\/(jpeg|png|webp)$/.test(source.type))throw Error('Imagem inválida.');
     const jpeg=await jpegForDispatch(await renderOfferBadge(source,offer.percentage.toLocaleString('pt-BR',{maximumFractionDigits:2})));
     if(!valid()||!productOffer(item))return;
     await storeMedia('readwrite',store=>store.put(jpeg,mediaKey(id)));
     if(!valid()||!productOffer(item)){
      await storeMedia('readwrite',store=>store.delete(mediaKey(id))).catch(()=>{});return;
     }
     block.product_media[slot]={source:'custom',id,...(photo.caption?{caption:photo.caption}:{}),offer_snapshot:{price_cents:offer.sale,original_price_cents:Number(item.price_cents),valid_until:offer.validUntil}};render();changed();saveLocal();
    }catch(error){if(current())tell(error.message||'Não foi possível preparar o selo.');}
    finally{mediaSelectionBusy=false;}
  }
   async function chooseProductOffer(row,trigger){
   const token=catalogToken,signal=catalogController?.signal;
   const valid=()=>signal&&catalogCurrent(token,signal);
   if(!valid()||trigger.disabled)return;
   trigger.disabled=true;let mediaId=null,committed=false;
   try{
    if(row.adminDraft){
     const item=await cloud.campaignProductDraft('get',{id:row.id});
     if(!valid())return;
     if(item?.id!==row.id||!Array.isArray(item.gallery))throw Error('Produto indisponível.');
     if(editing&&!commitEdit())return;
     if(draft.blocks.length>=32)throw Error('Limite de 32 blocos por rascunho.');
     draftProducts.set(item.id,item);
     const id=uuid();
     const block={id,type:'product_draft',product_version:1,ref:item.id,text:'',
      product_media:item.gallery.map(path=>({source:'gallery',path})),...(channel==='whatsapp'?{album_native:true}:{})};
     draft.blocks.push(block);
     captionTarget=id;composeAction();closeSheet();render();changed();saveLocal();
     // App uses live catalog prices and original photos. WhatsApp validates the baked offer at dispatch.
     if(channel==='whatsapp'&&block.product_media.length&&productOffer(item))await applyProductBadge(block,0,item);
     return;
    }
    const item=await endpoint(cloud,'public_offer',{id:row.id});
    if(!valid())return;
    if(!item||item.id!==row.id){tell('Produto indisponível. Atualize as referências.');return;}
    const offer=item.offer,base=Number(item.price_cents),sale=Number(offer?.price_cents);
    const expiry=offer?.valid_until?Date.parse(offer.valid_until):null;
    if(!offer||!Number.isSafeInteger(base)||!Number.isSafeInteger(sale)||sale<1||sale>=base||Number(offer.original_price_cents)!==base||(expiry!==null&&(!Number.isFinite(expiry)||expiry<=Date.now()))||!item.photo_path){
     addCatalogReference(row);return;
    }
    const percent=Math.floor((base-sale)*10000/base)/100;
    if(percent<=0){addCatalogReference(row);return;}
    const pct=percent.toLocaleString('pt-BR',{maximumFractionDigits:2});
    if(!window.confirm('Incluir o selo da oferta pública atual na imagem da campanha? Será criada uma cópia estática; confira a validade antes de publicar ou agendar. Cancelar mantém apenas a referência normal ao produto.')){if(valid())addCatalogReference(row);return;}
    if(!valid())return;
    const planned=draft.planned_local?Date.parse(draft.planned_local+'-03:00'):null;
    if(expiry!==null&&planned!==null&&planned>=expiry)throw Error('A oferta termina antes do horário planejado. Altere a data ou adicione a referência normal.');
    if(draft.blocks.length+2>32)throw Error('São necessários dois blocos para a imagem e a referência.');
    const url=new URL(await cloud.shopPhotoURL(item.photo_path));
    if(!valid())return;
    if(url.protocol!=='https:'||url.origin!==new URL(window.NEO_CONFIG.supabaseUrl).origin||url.username||url.password||!url.pathname.startsWith('/storage/v1/object/sign/neo-shop-products/'))throw Error('Origem da imagem não autorizada.');
    const response=await fetch(url.href,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    if(!response.ok||Number(response.headers.get('content-length'))>10*1024*1024)throw Error('Imagem indisponível.');
    const source=await response.blob();
    if(!/^image\/(jpeg|png|webp)$/.test(source.type)||!source.size||source.size>10*1024*1024)throw Error('Imagem inválida.');
    const rendered=await renderOfferBadge(source,pct);
    if(!valid())return;
    const jpeg=await jpegForDispatch(rendered);if(!valid())return;
    if(expiry!==null&&expiry<=Date.now())throw Error('A oferta expirou durante a preparação.');
    if(editing&&!commitEdit())throw Error('Confirme o texto em edição.');
    if(draft.blocks.length+2>32)throw Error('Limite de 32 blocos por rascunho.');
    mediaId=uuid();await storeMedia('readwrite',store=>store.put(jpeg,mediaKey(mediaId)));
    if(!valid())return;
    const date=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
    const caption='Oferta consultada em '+date+'. '+(expiry!==null?'Validade informada: '+new Date(expiry).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+'. ':'')+'Confira as condições atuais no aplicativo.';
    const target=new URL('/?produto='+encodeURIComponent(row.id)+'#loja',window.NEO_CONFIG?.campaignPublicOrigin||location.origin).href;
    draft.blocks.push({id:mediaId,type:'image',layout:'caption',text:caption,name:'imagem-oferta.jpg'},{id:uuid(),type:'link',url:target,text:'Consultar produto e condições atuais'});
    committed=true;render();changed();closeSheet();saveLocal();tell('Imagem com selo e link adicionados ao rascunho. Confira a validade antes de publicar. Nenhum envio realizado.');
   }catch(error){if(valid())tell(error.message||'Não foi possível preparar o selo. Seu rascunho foi preservado.');}
   finally{if(mediaId&&!committed)await storeMedia('readwrite',store=>store.delete(mediaKey(mediaId))).catch(()=>{});if(valid())trigger.disabled=false;}
  }
  async function chooseLibraryShare(row,trigger){
    if(row.kind==='community'){await chooseCommunityShare(row,trigger);return;}
    if(row.kind==='product'){await chooseProductOffer(row,trigger);return;}
   if(row.kind!=='document'||typeof cloud.library!=='function'){addCatalogReference(row);return;}
   openPane('library_share',trigger);
   const s=libraryShare={row,file:null,preview:null,policy:null,busy:false};
   $('[data-library-share-name]').textContent=row.label;
   $('[data-library-share-video]').replaceChildren();
   $('[data-library-share-policy]').hidden=true;
   const status=$('[data-library-share-status]'),p=$('[data-editor="library_share_preview"]'),o=$('[data-editor="library_share_original"]');
   p.disabled=o.disabled=true;p.hidden=o.hidden=false;$('[data-editor="library_share_cover"]').disabled=false;status.textContent='Consultando material autorizado…';
   try{
    const material=(await cloud.library('get',{id:row.id}))?.material;
    if(!libraryShareActive(s))return;
    if(!material)throw Error('Material indisponível.');
    const file=material.attachments?.find(f=>f.mime==='application/pdf'||f.mime?.startsWith('video/'))||material.attachments?.[0];
    if(!file||(!file.mime?.startsWith('video/')&&file.mime!=='application/pdf')){addCatalogReference(row);return;}
    s.file=file;const video=file.mime.startsWith('video/');o.textContent=video&&channel==='whatsapp'?'Vídeo completo (nativo)':'Arquivo original';
    if(typeof cloud.libraryCampaignShare==='function')s.policy=await cloud.libraryCampaignShare('get',row.id,file.path);
    if(!libraryShareActive(s))return;
    if(s.policy?.can_manage===true){
     const panel=$('[data-library-share-policy]'),mode=$('[data-library-share-mode]');
     panel.hidden=false;mode.querySelector('[value="preview"]').disabled=!video;
     mode.querySelector('[value="original"]').disabled=!['video/mp4','video/quicktime','application/pdf'].includes(file.mime)||!(Number(file.size)>0&&Number(file.size)<=originalLimit(file.mime));
     mode.value=s.policy.mode==='inherit'?(s.policy.original?'original':s.policy.preview?'preview':'cover'):s.policy.mode;$('[data-library-member-download]').textContent='Download dos membros: '+(s.policy.member_download?'permitido':'desativado')+' (não será alterado).';
    }
    p.hidden=!video;
    const permitted=false;
    const originalAllowed=s.policy?s.policy.original===true&&libraryFileDraftReady():permitted;
    const previewAllowed=s.policy?s.policy.preview===true&&libraryFileDraftReady():permitted;
    o.disabled=!originalAllowed||!['video/mp4','video/quicktime','application/pdf'].includes(file.mime)||!Number.isFinite(Number(file.size))||Number(file.size)<=0||Number(file.size)>originalLimit(file.mime);
    if(video&&typeof cloud.libraryVideoPreview==='function'&&previewAllowed){
     try{s.preview=await cloud.libraryVideoPreview(row.id,file.path);}catch{}
    }
    if(!libraryShareActive(s))return;
    p.disabled=!previewAllowed||s.preview?.state!=='ready'||!s.preview.url;
    if(s.preview?.state==='ready'&&s.preview.url){
     const v=document.createElement('video');v.src=s.preview.url;v.muted=true;v.playsInline=true;v.loop=true;v.autoplay=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;v.controls=true;v.preload='metadata';v.style.maxWidth='100%';v.setAttribute('aria-label','Prévia curta sem áudio');$('[data-library-share-video]').append(v);
    }
    status.textContent=!originalAllowed&&!previewAllowed&&!s.policy?.original&&!s.policy?.preview?'Uso de arquivo em campanhas não autorizado. '+(s.policy?.can_manage?'Escolha acima uma autorização exclusiva para campanhas, se desejar.':'O responsável pelo arquivo pode autorizar o compartilhamento.'):!libraryFileDraftReady()?'Preparação de arquivos indisponível neste canal. Use capa + link.':video&&s.preview?.state!=='ready'?'Prévia curta ainda não disponível. Confira o processamento no NeoPep Connect e reabra este material.':o.disabled?'Original acima do limite (MP4/MOV/PDF 50 MB) ou formato não suportado.':!libraryOriginalReady()?'Você pode adicionar o arquivo ou prévia ao rascunho. O envio continua desativado no servidor.':'Selecione como compartilhar.';
   }catch{if(libraryShareActive(s))status.textContent='Não foi possível consultar o arquivo. Você pode tentar capa + link.';}
  }
  async function applyLibrarySharePermission(){
   const s=libraryShare;if(!s||!libraryShareActive(s)||s.busy||s.policy?.can_manage!==true)return;
   const mode=$('[data-library-share-mode]').value;
   if(mode===s.policy.mode)return;
   if(!confirm(mode==='original'?'Autorizar o envio do arquivo completo em campanhas? Os destinatários do WhatsApp poderão salvar e encaminhar o arquivo.':mode==='preview'?'Autorizar somente a prévia curta e o link em campanhas, sem liberar o original?':'Alterar a autorização de compartilhamento deste arquivo?'))return;
   s.busy=true;const button=$('[data-editor="library_permission_apply"]');button.disabled=true;
   try{
    await cloud.libraryCampaignShare('set',s.row.id,s.file.path,{mode,expected_mode:s.policy.mode,confirmed:true});
    if(libraryShareActive(s))await chooseLibraryShare(s.row,button);
   }catch(error){if(libraryShareActive(s))$('[data-library-share-status]').textContent=error.message||'Não foi possível alterar a autorização.';}
   finally{button.disabled=false;s.busy=false;}
  }
  async function addLibraryFile(mode){
   const s=libraryShare;if(!s||!libraryShareActive(s)||s.busy)return;
   if(mode==='cover'){addCatalogReference(s.row);return;}
   const file=s.file,short=mode==='preview';
   if(!file||(s.policy?(short?s.policy.preview!==true:s.policy.original!==true):true)||!libraryFileDraftReady()||short&&s.preview?.state!=='ready'||!short&&(!['video/mp4','video/quicktime','application/pdf'].includes(file.mime)||!(Number(file.size)>0&&Number(file.size)<=originalLimit(file.mime))))return;
   if(draft.blocks.length+(short?2:1)>32){tell('Limite de 32 blocos por rascunho.');return;}
   s.busy=true;const status=$('[data-library-share-status]');status.textContent='Preparando arquivo autorizado…';
   for(const b of sheet.querySelectorAll('[data-editor^="library_share_"]'))b.disabled=true;
   try{
    // Revalidate the attachment and renew the signed URL before each download.
    const latest=(await cloud.library('get',{id:s.row.id}))?.material?.attachments?.find(f=>f.path===file.path);
    if(!libraryShareActive(s))return;
    if(!latest||latest.mime!==file.mime||Number(latest.size)!==Number(file.size)||!libraryFileDraftReady())throw Error('O material mudou ou não permite mais este envio.');
    const policy=typeof cloud.libraryCampaignShare==='function'?await cloud.libraryCampaignShare('get',s.row.id,file.path):null;
    if(!policy||policy&&(short?policy.preview!==true:policy.original!==true))throw Error('O material não permite mais este envio.');
    if(policy)await cloud.libraryCampaignShare('authorize',s.row.id,file.path,{mode:short?'preview':'original'});
    if(!libraryShareActive(s))return;
    const refreshed=short?await cloud.libraryVideoPreview(s.row.id,file.path):null;
    if(short&&(refreshed?.state!=='ready'||!refreshed.url))throw Error('Prévia indisponível. Reabra o material para consultar novamente.');
    const url=short?refreshed.url:await cloud.libraryCampaignOriginalURL(s.row.id,latest);
    if(!libraryShareActive(s))return;
    const address=new URL(url),origin=window.NEO_CONFIG?.supabaseUrl;
    if(address.origin!==origin||address.protocol!=='https:'||!address.pathname.startsWith('/storage/v1/object/sign/'+(short?'neo-library-video-previews':'neo-library')+'/'))throw Error('Origem não autorizada.');
    const limit=short?512000:originalLimit(file.mime),mime=short?'video/mp4':file.mime;
    const response=await fetch(address.href,{signal:previewAbort.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
    if(!response.ok||Number(response.headers.get('content-length'))>limit||response.headers.get('content-type')?.split(';')[0]!==mime||!response.body?.getReader)throw Error('Arquivo indisponível.');
    const reader=response.body.getReader(),parts=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit||!libraryShareActive(s))throw Error('Arquivo acima do limite ou operação cancelada.');parts.push(value);}}finally{await reader.cancel().catch(()=>{});}
    if(!size||!libraryShareActive(s))return;
    const blob=new Blob(parts,{type:mime});
    const id=uuid(),name=(short?'previa-neopep-':'')+String(s.row.label||'Material').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').slice(0,88)+originalExt(mime);
    await storeMedia('readwrite',store=>store.put(blob,mediaKey(id)));
    if(!libraryShareActive(s))return;
    if(draft.blocks.length+(short?2:1)>32)throw Error('Limite de 32 blocos por rascunho.');
    if(editing&&!commitEdit())throw Error('Confirme a legenda antes de adicionar o arquivo.');
    draft.blocks.push({id,type:'file',name,text:''});
    if(short)draft.blocks.push({id:uuid(),type:'link',url:linkFor({type:'document',ref:s.row.id}),text:'Assista ao vídeo completo no NeoPep'});
    render();changed();closeSheet();tell(short?'Prévia curta e link adicionados. Nenhum envio realizado.':'Arquivo original adicionado. Nenhum envio realizado.');
   }catch(error){if(libraryShareActive(s)){status.textContent=error.message||'Não foi possível preparar o arquivo.';$('[data-editor="library_share_cover"]').disabled=false;}}
   finally{s.busy=false;}
  }
  async function searchCatalog(){
   const action=catalogKind;cancelCatalog();const controller=catalogController=new AbortController(),{signal}=controller;
   const token=catalogToken,box=$('[data-editor-catalog]'),valid=()=>catalogCurrent(token,signal);box.textContent='Buscando referências…';catalogRows=[];catalogStatus();
   try{
    const search=field('catalog_search').value.trim();
    const normalize=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
    const adminRows=action==='product'&&catalogGallery&&typeof cloud.campaignProductDraft==='function'
     ?await cloud.campaignProductDraft('list',{search}).catch(error=>{
       if(error?.code==='PGRST202'||error?.code==='42883')return null;
       throw error;
      }):null;
    const results=Array.isArray(adminRows)?adminRows.map(row=>({...row,adminDraft:true})):
     action==='community' &&typeof cloud.communityInboxV2==='function'?(await communityRows())
     .filter(row=>normalize([row.body,row.alias].join(' ')).includes(normalize(search)))
     .slice(0,30).map(row=>({id:row.id,label:[row.alias,row.created_at&&new Date(row.created_at).toLocaleDateString('pt-BR'),row.body?.slice(0,120)].filter(Boolean).join(' · ')||'Publicação',photoPath:row.photo_path})):
     await endpoint(cloud,'catalog',{kind:action,search});
    if(!valid())return;
    if(!Array.isArray(results))throw Object.assign(Error('Formato do catálogo'),{code:'CATALOG_SHAPE'});
    catalogRows=results.filter(row=>row&&typeof row.id==='string'&&typeof row.label==='string').map(row=>({...row,kind:action}));
    box.classList.add('structured-catalog-grid');
    box.innerHTML=catalogRows.map((row,i)=>{
     const offer=productOffer(row);
     const prices=offer?`<small>Oferta · ${e(offer.percentage)}% de desconto</small><del>${e(catalogPrice(row))}</del><strong class="structured-catalog-price">${e(catalogPrice({price_cents:offer.sale}))}</strong>`:`<strong class="structured-catalog-price">${e(catalogPrice(row))}</strong>`;
     const card=`<button type="button" class="structured-catalog-card" data-editor="reference" data-index="${i}"><span class="structured-catalog-thumb" data-catalog-thumb="${i}">${icon(action==='product'?'product':action==='community'?'group':'file')}</span><strong>${e(row.label)}</strong>${action==='product'?prices:''}<small data-catalog-kind="${i}">${action==='product'?(row.adminDraft?e(productFlags(row)):'Produto'):action==='community'?'Comunidade':'Material da Biblioteca'}</small></button>`;
     return row.adminDraft&&row.visibility==='public'&&!row.hidden&&row.active===true&&row.stock>0
      ?`<div class="structured-catalog-option">${card}<button type="button" class="text-btn" data-editor="product_reference_only" data-index="${i}">Usar só referência</button></div>`:card;
    }).join('')||'Nenhuma referência disponível.';
    if(action==='community'){
     if(typeof cloud.communityPhotoURL==='function')await catalogPool(catalogRows,async(row,i)=>{
      if(!row.photoPath)return;
      const thumb=await cloud.communityPhotoURL(row.photoPath);
      if(!valid())return;
      row.thumb=thumb;showCatalogThumb(box,row,i,token,signal);
     },valid);
     return;
    }
    if(!['product','document'].includes(action))return;
    catalogReady=typeof cloud.campaignThumbnailReady==='function'&&await cloud.campaignThumbnailReady().catch(()=>false);
    if(!valid())return;
    let shopRows=[];
    if(action==='product'&&!Array.isArray(adminRows)&&typeof cloud.shop==='function'){try{shopRows=(await cloud.shop('catalog')).products||[];}catch{}}
    if(!valid())return;
    await catalogPool(catalogRows,async(row,i)=>{
     if(action==='product'){
      const product=shopRows.find(item=>item.id===row.id&&item.active&&item.shop_store_hidden!==true);
      const path=row.adminDraft?row.thumbnail_path:product?.photo_paths?.[0]||product?.photo_path;
      if(path)row.thumbSource={kind:'shop',path};
      if(!Number.isSafeInteger(row.price_cents)&&Number.isSafeInteger(product?.price_cents)){
       row.price_cents=product.price_cents;const price=box.querySelector('[data-index="'+i+'"] .structured-catalog-price');if(valid()&&price)price.textContent=catalogPrice(row);
      }
     }else if(typeof cloud.library==='function'){
      const material=(await cloud.library('get',{id:row.id}))?.material;
      if(!valid())return;
      const file=material?.attachments?.find(item=>item.mime==='application/pdf'||item.mime?.startsWith('video/'))||material?.attachments?.[0],mime=file?.mime||'';
      const kind=mime==='application/pdf'?'PDF':mime.startsWith('video/')?'Vídeo':mime.startsWith('image/')?'Imagem':mime==='text/plain'?'Texto':material?.url?'Link':'Material';
      const label=box.querySelector('[data-catalog-kind="'+i+'"]');if(label)label.textContent=kind;
      if(file?.path&&(mime==='application/pdf'||mime.startsWith('video/')||mime.startsWith('image/')))row.thumbSource={kind:'library',path:file.path,file};
     }
     if(!valid()||!row.thumbSource)return;
     const {kind,path}=row.thumbSource;
     if(catalogReady)row.thumb=await cloud.campaignThumbnailURL(kind,path).catch(()=>null);
     if(!row.thumb&&valid()&&kind==='shop'&&typeof cloud.shopPhotoURL==='function')row.thumb=await cloud.shopPhotoURL(path);
     if(valid())showCatalogThumb(box,row,i,token,signal);
    },valid);
    if(valid())catalogStatus();
   }catch(error){
    if(!valid())return;
    const code=String(error?.code||'');
    const category=/^(PGRST[0-9]{3}|[0-9A-Z]{5}|CATALOG_SHAPE)$/.test(code)?code:'CATALOG_REQUEST';
    box.textContent='Catálogo indisponível. Código: '+category+'.';
   }
  }
  dialog.addEventListener('input',event=>{if(event.target.dataset.generalCaption){pendingGeneralCaptions.set(event.target.dataset.generalCaption,event.target.value);saveLocal();}});
  dialog.addEventListener('focusout',event=>{
   if(readOnly||saving||dispatching||preparingDispatch||!current())return;
   if(event.target.dataset.generalCaption||(event.target===message&&!event.relatedTarget?.closest?.('[data-format],.structured-draft-actions button,[data-editor=expand]')))flushCaptions();
  });
  dialog.addEventListener('pointerup',()=>{captionPointerDown=false;if(captionDirty)queueCaptionRepaint();});
  dialog.addEventListener('pointercancel',()=>{captionPointerDown=false;if(captionDirty)queueCaptionRepaint();});
  dialog.addEventListener('keydown',event=>{
   if(event.key==='Enter'&&event.target.name==='catalog_search'){event.preventDefault();void searchCatalog();return;}
   if(['Enter',' '].includes(event.key)&&event.target.matches('[data-editor-image]')){
    event.preventDefault();event.target.click();
   }
  });
  dialog.addEventListener('pointerdown',event=>{
   captionPointerDown=true;
   if(event.target.closest('[data-format],.structured-draft-actions button,[data-editor=caption]')&&document.activeElement===message){retainSelection();event.preventDefault();}
   if(sheet&&!sheet.hidden&&!sheet.contains(event.target)&&!event.target.closest('[data-pane-open],[data-editor=publish],[data-editor=save]'))closeSheet(false);
  });
  dialog.addEventListener('click',async event=>{
   if(!current())return;
   if(preparingDispatch||saving){if(event.target.closest('button'))tell('Preparando campanha…');return;}
   captionPointerDown=false;if(captionDirty)queueCaptionRepaint();
   const control=event.target.closest('button');
   if(!control){
    const image=event.target.closest('[data-editor-image]');
    if(image&&!image.hidden){
     dismissKeyboard();
     const zoom=document.createElement('dialog');zoom.className='structured-image-zoom';zoom.setAttribute('aria-label','Imagem da campanha');
     const photo=image.cloneNode();for(const attr of ['data-editor-image','role','tabindex','aria-label'])photo.removeAttribute(attr);
     const exit=document.createElement('button');exit.type='button';exit.textContent='Fechar imagem';exit.onclick=()=>zoom.close();
     if(!readOnly&&!dialog.classList.contains('structured-visual-review-mode')){
      const select=document.createElement('button');select.type='button';select.textContent='Editar legenda';
      select.onclick=()=>{

       const selected=draft.blocks.find(block=>block.id===image.dataset.editorImage);
       if(!selected)return;
       zoom.close();selectCaption(selected);
      };
      zoom.append(select);
     }
     zoom.append(exit,photo);dialog.append(zoom);zoom.addEventListener('close',()=>zoom.remove(),{once:true});zoom.showModal();return;
    }
    const bubble=event.target.closest('[data-block-id]');
    if(bubble&&!dialog.classList.contains('structured-visual-review-mode')&&!event.target.closest('details,a,video')){const item=draft.blocks.find(block=>block.id===bubble.dataset.blockId);if(!readOnly&&captionTypes.includes(item?.type)){captionTarget=item.id;composeAction();}const options=bubble.querySelector('details');if(options)options.open=!options.open;}
    return;
   }
   const target=control.dataset.paneOpen;
   if(target){
    if(target==='compose'){closeSheet(false);return;}
    if(['product','product_gallery','document','community'].includes(target)){
     catalogGallery=target==='product'||target==='product_gallery';catalogKind=catalogGallery?'product':target;field('catalog_search').value='';const catalogPane=$('[data-editor-pane=catalog]');const label=catalogGallery?'Produtos':'Referências';catalogPane.querySelector('h3').textContent=label;catalogPane.setAttribute('aria-label',label);openPane('catalog',control);void searchCatalog();return;
    }
    if(sheet&&!sheet.hidden&&target==='menu'&&control===sheetTrigger){closeSheet();return;}
    openPane(target,control);return;
   }
   const format=control.dataset.format;
   if(format){toggleFormat(format);return;}
   const action=control.dataset.editor,controlIndex=Number(control.dataset.index),blockId=renderedBlockIds[controlIndex];
   if(action)dismissKeyboard();
   if(!['text','caption','expand'].includes(action)&&!flushCaptions())return;
   const index=draft.blocks.findIndex(b=>b.id===blockId),block=draft.blocks[index];
   if(action==='transfer_general_live'){transferGeneralCaption(control,null);return;}
   if(action==='transfer_general_saved'){if(block?.type==='text')transferGeneralCaption(control,block);return;}
   if(action==='app_user_search'||action==='app_user_more'){void searchAppUsers(action==='app_user_more');return;}
   if(action==='app_user_add'||action==='app_user_remove'){
    if(!appUsersReady||field('app_audience')?.value!=='users')return;
    const id=control.dataset.id;
    if(action==='app_user_remove')appUsers.delete(id);
    else if(appUsers.size<20){
     const row=appUsersResults.find(item=>item.id===id);if(row)appUsers.set(id,row);
    }
    draft.app_settings={...settingsApp(),audience:'users',targets:[...appUsers.keys()]};renderAppUsers();changed();if(testApp)void refreshGate();
    return;
   }
   if(action==='close')close();
   if(action==='sheet_close')closeSheet();
   if(action==='open_reference'){
    const item=contentPreviews.get(control.dataset.ref)?.file;
    if(item&&window.NeoLibraryFiles){openedReference=true;void window.NeoLibraryFiles.open(item,control).catch(()=>tell('Não foi possível abrir o material.'));}
   }
   if(readOnly){if(action==='edit_preview'&&close())onEdit?.();return;}
   if(action==='choose_image'||action==='choose_album'||action==='choose_document'||action==='choose_video'){
    if(mediaSelectionBusy)return;
    replacingImage=null;pickingVideo=action==='choose_video';pickingAlbum=action==='choose_album';
    field('media').multiple=pickingAlbum;
    field('media').accept=(action==='choose_image'||pickingAlbum)?'image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif':pickingVideo?'video/mp4,video/quicktime,.mp4,.mov,.m4v':'application/pdf,text/plain';
    field('media').click();return;
   }
   if(action==='name_continue'){
    if(!draft.title.trim()){tell('Informe o nome da campanha.');return;}
    saveLocal();closeSheet(false);return;
   }
   if(action==='expand'){
    const expanded=control.getAttribute('aria-expanded')!=='true';
    control.setAttribute('aria-expanded',String(expanded));dialog.classList.toggle('structured-expanded',expanded);message.rows=expanded?10:2;return;
   }
   if(action==='hd'){
    const quality=field('photo_quality');
    const modes=['optimized','hd','original'];
    quality.value=modes[(modes.indexOf(quality.value)+1)%modes.length];changed();return;
   }
   if(action==='caption'){
    if(productPhotoEditing){tell('A legenda da foto selecionada já está no compositor.');return;}
    const selected=draft.blocks.find(row=>row.id===captionTarget);
    if(!selected)return;
    if(editing===selected.id){
     // Toggling out with an empty field preserves the stored caption. The arrow can explicitly clear it.
     if(message.value.trim()){if(!commitEdit())return;}
     else{editing=null;message.value='';}
     render();changed();return;
    }
    selectCaption(selected);return;
   }
   if(['draft_up','draft_down','draft_caption'].includes(action)){
    const index=provisional??draft.blocks.length;
    if(action==='draft_caption'){if(selectCaption(draft.blocks[index-1],true))provisional=null;}
    else{provisional=Math.max(0,Math.min(draft.blocks.length,index+(action==='draft_up'?-1:1)));changed();}
    message.setSelectionRange(...selection);return;
   }
   if(action==='connect'&&close())onConnect?.();
   if(action==='save'&&!dialog.classList.contains('structured-visual-review-mode')){if(flushCaptions())void saveRemote();}
   if(action==='fresh'){
    if(!state.remoteId&&!window.confirm('Iniciar outro rascunho e substituir a cópia local ao editar?'))return;
    if(close())open({cloud,channel,trigger,onSaved,onConnect,fresh:true});
   }
   if(action==='groups'){await refreshGroups();void refreshGate();}
   if(action==='simulate'){visualReview(true);return;}
   if(action==='end_visual_review'){visualReview(false);return;}
   if(action==='review_schedule'||action==='review_publish'){visualReview(false);void requestDispatch(action==='review_schedule',control);return;}
   if(action==='publish_now_panel'){void requestDispatch(false,control);return;}
   if(action==='publish'||action==='schedule')void requestDispatch(action==='schedule',control);
   if(action==='confirm_dispatch'&&pendingDispatch!==null){
    const scheduled=pendingDispatch;closeSheet();void dispatch(scheduled);
   }
   if(action==='dispatch_status')void showDispatch();
   if(action==='replace_private_schedule'){
    if(!testApp||!state.productRemote||!sameDraft(state.productSavedDraft,draft)||state.revision<=Number(control.dataset.revision)){
     tell('Edite o conteúdo ou horário e salve uma nova revisão antes de substituir o agendamento.');return;
    }
    void requestDispatch(true,control,control.dataset.batch);return;
   }
   if(action==='rich_cancel_batch'){
    if(!window.confirm('Cancelar as mensagens ricas ainda aguardando envio?'))return;
    try{
     if(publication)await cloud.campaignCentral(productWAContext()?'product_cancel':'cancel',{campaign_id:publication.campaignId,publication_id:publication.id,batch_id:control.dataset.batch,...(productWAContext()?{confirmed:true}:{})});
     else await cloud.campaignRich('cancel',{batch_id:control.dataset.batch});
     if(current()){void showDispatch();onSaved?.();}
    }
    catch{tell('Não foi possível cancelar. Atualize o diagnóstico.');}
    return;
   }
   if(action==='cancel_batch'||action==='reschedule'){
    if(action==='cancel_batch'&&!window.confirm('Cancelar os destinos ainda pendentes do lote?'))return;
    if(action==='reschedule'&&!draft.planned_local){tell('Informe o novo horário planejado.');return;}
    try{
     if(testApp)await cloud.campaignTest('cancel',{batch_id:control.dataset.batch});
     else await cloud.campaignDispatch((action==='cancel_batch'?'cancel':'reschedule')+(channel==='app'?'_app':''),{batch_id:control.dataset.batch,
      publication_id:control.dataset.publication,local_time:draft.planned_local});
     if(current())void showDispatch();
    }catch{tell('Não foi possível alterar o lote. Confira os estados e o horário.');}
   }
   if(action==='cross'){
    if(!state.remoteId){tell('Registre a versão WhatsApp antes de criar a versão App vinculada.');return;}
    if(!window.confirm('Esta função atual copia somente o texto desta publicação. A campanha completa, os anexos e a agenda ainda não são duplicados. Continuar?'))return;
    if(close())open({cloud,channel:'app',row:{id:state.remoteId,title:draft.title,body:draft.blocks.filter(b=>b.type==='text').map(b=>b.text).join('\n\n').slice(0,4000)},trigger,onSaved,onConnect});
   }
   if(action==='link'){
    const url=validLink(field('link').value);
    if(!url){tell('Informe um link HTTPS válido.');return;}
    if(add({type:'link',url})){field('link').value='';closeSheet();}
   }
   if(action==='product_photo_view'&&productDraft(block)){
    try{
     const asset=await productDraftAsset(block,block.product_media[Number(control.dataset.slot)]);
     if(!current()||!asset)throw Error('Imagem indisponível.');
     dismissKeyboard();
     const zoom=document.createElement('dialog'),photo=document.createElement('img'),exit=document.createElement('button');
     zoom.className='structured-image-zoom';zoom.setAttribute('aria-label','Imagem do produto');
     photo.alt='Imagem do produto';photo.referrerPolicy='no-referrer';
     const local=typeof asset==='string'?null:URL.createObjectURL(asset);
     photo.src=local||asset;photo.onerror=()=>{tell('Imagem indisponível.');zoom.close();};
     exit.type='button';exit.textContent='Fechar imagem';exit.onclick=()=>zoom.close();
     zoom.append(exit,photo);dialog.append(zoom);
     zoom.addEventListener('close',()=>{if(local)URL.revokeObjectURL(local);zoom.remove();},{once:true});
     zoom.showModal();
    }catch(error){if(current())tell(error.message||'Não foi possível abrir a imagem.');}
    return;
   }
   if(action==='product_photo_badge'&&productDraft(block)){if(productPhotoEditing){tell('Salve a legenda da foto primeiro.');return;}await applyProductBadge(block,Number(control.dataset.slot));return;}
   if(action==='product_photo_caption'&&productDraft(block)){
    if(!productPhotoCaptionsReady||editing||message.value.trim()&&!productPhotoEditing){tell('Conclua a edição atual.');return;}
    const photo=block.product_media[Number(control.dataset.slot)];
    if(!photo)return;
    if(productPhotoEditing&&message.value!==(productPhotoEditing.photo.caption||'')){tell('Salve a legenda da foto atual antes de trocar.');return;}
    productPhotoEditing={block,photo};captionTarget=block.id;message.value=photo.caption||'';render();message.focus({preventScroll:true});changed();return;
   }
   if(action?.startsWith('product_')&&productDraft(block)){
    if(readOnly||mediaSelectionBusy)return;
    if(productPhotoEditing){tell('Salve a legenda da foto antes de alterar a galeria.');return;}
    const slot=Number(control.dataset.slot),media=block.product_media;
    if(action==='product_album_toggle'&&channel==='whatsapp'&&media.length>1){if(block.album_native===true)delete block.album_native;else block.album_native=true;render();changed();saveLocal();return;}
    if(action==='product_photo_remove'&&media[slot])media.splice(slot,1);
    if(action==='product_clear')block.product_media=[];
    if(action==='product_photo_original'&&media[slot]?.offer_snapshot){
     const path=draftProducts.get(block.ref)?.gallery?.[0];
     if(!path){tell('A foto principal está indisponível. Atualize o produto ou substitua a imagem.');return;}
     media[slot]={source:'gallery',path,...(media[slot].caption?{caption:media[slot].caption}:{})};
    }
    if(action==='product_photo_up'||action==='product_photo_down'){
     const to=slot+(action==='product_photo_up'?-1:1);
     if(media[slot]&&media[to])[media[slot],media[to]]=[media[to],media[slot]];
    }
    if(action==='product_restore'||action==='product_refresh'){
     mediaSelectionBusy=true;
     try{
      const item=await cloud.campaignProductDraft('get',{id:block.ref});
      if(!current()||!draft.blocks.includes(block))return;
      if(!item||!Array.isArray(item.gallery)){draftProducts.delete(block.ref);render();throw Error('Produto indisponível.');}
      draftProducts.set(block.ref,item);
      if(action==='product_restore')block.product_media=item.gallery.map(path=>{const previous=media.find(photo=>photo.path===path);return {source:'gallery',path,...(previous?.caption?{caption:previous.caption}:{})};});
     }catch(error){if(current())tell(error.message||'Não foi possível atualizar o produto.');return;}
     finally{mediaSelectionBusy=false;}
    }
    if(!block.product_media.length&&['first','last'].includes(generalCaptionMode(draft.blocks[index+1]))){
     const marker=draft.blocks[index+1];marker.id=generalCaptionPrefix+marker.id.slice(9);generalCaptionPositions.set(block.id,'separate');tell('A legenda geral foi preservada como texto, pois o produto ficou sem fotos.');
    }
    render();changed();saveLocal();return;
   }
   if(action==='prepare_thumbs'){void prepareCatalogThumbs();return;}
   if(action==='catalog_search')void searchCatalog();
   if(action==='product_reference_only'&&catalogRows[controlIndex]){addCatalogReference(catalogRows[controlIndex]);return;}
   if(action==='reference'&&catalogRows[controlIndex]){await chooseLibraryShare(catalogRows[controlIndex],control);return;}
   if(action==='community_reference'&&communityShare?.post&&!communityShare.busy){addCatalogReference(communityShare.row);return;}
    if(action==='community_import'){await importCommunity();return;}
    if(action==='library_permission_apply'){await applyLibrarySharePermission();return;}
   if(action?.startsWith('library_share_')){await addLibraryFile(action.slice('library_share_'.length));return;}
   if(action==='text'){
    if(captionDirty&&!message.value.trim()&&!editing&&!productPhotoEditing)return;
    if(productPhotoEditing){
     const {block,photo}=productPhotoEditing,text=message.value.trim();
     if(text.length>1000||/(https?:\/\/|www\.|\/storage\/v1\/|[?&](token|signature|apikey)=)/i.test(text)){tell('Use até 1.000 caracteres e mantenha o link comercial gerado pelo NeoPep.');return;}
     if(!draft.blocks.includes(block)||!block.product_media.includes(photo)){tell('A foto foi substituída. Selecione uma foto para editar a legenda.');productPhotoEditing=null;message.value='';render();return;}
     if(text)photo.caption=text;else delete photo.caption;
     productPhotoEditing=null;message.value='';render();changed();saveLocal();return;
    }
    const text=message.value.trim();
    if(editing){
     const activeBlock=draft.blocks.find(row=>row.id===editing);
     if(activeBlock&&['image','product','document','community','file'].includes(activeBlock.type)&&text.length>1000){
      tell('A legenda deste bloco pode ter até 1.000 caracteres.');return;
     }
     if(activeBlock?.type==='link'&&text.length>160){tell('A legenda do link pode ter até 160 caracteres.');return;}
    }
    if(!text&&!editing){tell('Digite o texto do bloco.');return;}
    if(editing){
     const edited=draft.blocks.find(row=>row.id===editing);
     if(edited)edited.text=text;
     if(edited&&['image','file'].includes(edited.type))edited.layout=text?'caption':'separate';
     editing=null;message.value='';composeAction();render();changed();
    }else if(!add({type:'text',text}))return;
    message.value='';paintLive();
   }
   if(action==='save_general_caption'&&block){if(flushCaptions())render();return;}
   if(action==='replace_image'&&block?.type==='image'){
    if(mediaSelectionBusy)return;
    pickingVideo=false;pickingAlbum=false;replacingImage=block;
    const input=field('media');input.multiple=false;
    input.accept='image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif';
    input.click();return;
   }
   if(action==='disband_album'&&block?.album_id){if(!window.confirm('Converter este álbum em fotos individuais? O envio futuro será separado.'))return;const group=block.album_id;for(const b of draft.blocks)if(b.album_id===group)delete b.album_id;render();changed();return;}
   if(['caption_split','caption_join'].includes(action)&&block){
    if(isGeneralCaption(draft.blocks[index+1])){tell('Edite a legenda geral no campo abaixo das fotos.');return;}
    if(block.album_id){tell('Álbuns preservam legendas por foto. Adicione texto separado antes ou depois do álbum.');return;}
    if(editing||message.value.trim()){tell('Confirme o texto ou a legenda em edição antes de mudar o modo.');return;}
    const problem=mediaCaptionMode(draft.blocks,index,action==='caption_split'?'separate':'join',uuid);
    if(problem){tell(({BLOCK_LIMIT:'Limite de 32 blocos por rascunho.',CAPTION_LIMIT:'A legenda pode ter até 1.000 caracteres.',NO_TEXT:'Não há texto seguinte para usar como legenda.'})[problem]||'Modo indisponível.');return;}
    captionTarget=block.id;render();changed();return;
   }
   if(action==='edit'&&block){
    if(captionTypes.includes(block.type)){captionTarget=block.id;if(selectCaption(block))message.focus({preventScroll:true});return;}
    if(editing!==block.id&&message.value.trim()){tell('Conclua o texto em edição antes de trocar de bloco.');return;}
    editing=block.id;message.value=block.text||'';
    composeAction();changed();
   }
   if(action==='duplicate'&&block){
    if(block.album_id){tell('Para duplicar fotos do álbum, converta primeiro em fotos individuais.');return;}
    if(draft.blocks.length>=32){tell('Limite de 32 blocos por rascunho.');return;}
    const copy={...block,id:uuid()};
    if(productDraft(block))copy.product_media=block.product_media.map(photo=>({...photo}));
    if(['image','file'].includes(block.type)){
     try{
      const blob=await readDraftMedia(block.id);
      if(!blob){tell('Arquivo local indisponível para duplicar.');return;}
      await storeMedia('readwrite',store=>store.put(blob,mediaKey(copy.id)));
     }catch{tell('Falha ao duplicar o arquivo.');return;}
    }
    if(current()){const position=draft.blocks.findIndex(row=>row.id===block.id);if(position>=0&&draft.blocks.length<32){draft.blocks.splice(position+1+(productDraft(block)&&isGeneralCaption(draft.blocks[position+1])?1:0),0,copy);render();changed();}}
   }
   if(['up','down'].includes(action)&&block){
    const to=index+(action==='up'?-1:1);
    if(pendingGeneralCaptions.size){tell('Salve a legenda geral antes de reordenar.');return;}
    if(block.album_id&&draft.blocks[to]?.album_id!==block.album_id||draft.blocks[to]?.album_id&&block.album_id!==draft.blocks[to].album_id){
     const album=block.album_id||draft.blocks[to]?.album_id;const last=draft.blocks.findLastIndex(b=>b.album_id===album);
     if(isGeneralCaption(draft.blocks[last+1])){tell('Remova temporariamente a legenda geral para mover o álbum inteiro.');return;}
    }
    if(isGeneralCaption(block)||isGeneralCaption(draft.blocks[to])||productDraft(block)&&isGeneralCaption(draft.blocks[index+1])||productDraft(draft.blocks[to])&&isGeneralCaption(draft.blocks[to+1])){
     tell('A legenda geral acompanha as fotos. Reordene as imagens dentro do conjunto.');return;
    }
    if(to>=0&&to<draft.blocks.length){const next=moveAlbumBlock(draft.blocks,index,action==='up'?-1:1);if(next){draft.blocks=next;render();changed();}}
   }
   if(action==='delete'&&block){pendingGeneralCaptions.delete(block.id);generalCaptionPositions.delete(block.id);if(block.album_id&&draft.blocks.filter(b=>b.album_id===block.album_id).length<=2){tell('Álbum precisa de duas fotos. Converta em fotos individuais antes de remover.');return;}if(captionTarget===block.id){captionTarget=null;composeAction();}const following=draft.blocks[index+1],prior=draft.blocks[index-1];
    if(['first','last'].includes(generalCaptionMode(following))&&!(block.type==='image'&&prior?.type==='image'&&(prior.album_id||null)===(block.album_id||null))){following.id=generalCaptionPrefix+following.id.slice(9);}
    removed={block,index};draft.blocks.splice(index,1);if(editing===block.id){editing=null;message.value='';composeAction();}render();changed();}
   if(action==='revert'&&removed&&draft.blocks.length<32){const next=draft.blocks.slice();next.splice(removed.index,0,removed.block);if(albumDraftIssue(next)){tell('Não é possível restaurar nessa posição sem separar o álbum.');return;}draft.blocks=next;removed=null;render();changed();}
  });
  if(remote&&!state.savedDraft&&state.revision===remote.revision)state.savedDraft=JSON.stringify(remote.draft);
  if(!readOnly&&publication&&cloud.campaignOperationAvailable?.(channel)){
   const button=document.createElement('button');
   button.type='button';button.className='secondary';button.textContent='Revisar proposta do Connect AI';
   $('[data-editor-summary]').after(button);
   button.addEventListener('click',async()=>{
    if(button.disabled||!current()||saving||dispatching||!draftIsClean())return;
    button.disabled=true;
    const revision=state.revision;
    try{await reviewConnectOperation(cloud,{channel,campaignId:publication.campaignId,campaignTitle:publication.title,
     publicationId:publication.id,revision,onSaved,current:()=>current()&&draftIsClean()&&state.revision===revision},button);}
    catch(error){if(current())tell(error.message);}
    finally{button.disabled=false;}
   });
  }
  render();if(!readOnly)renderGroups();document.documentElement.classList.add('neo-campaign-editor-open');dialog.showModal();resize();
  if(!readOnly&&!draft.title.trim())openPane('settings',$('[data-pane-open=settings]'));
  if(!readOnly&&typeof cloud.campaignAppReport==='function')void cloud.campaignAppReport('product_photo_captions').then(ready=>{if(current()&&ready===true){productPhotoCaptionsReady=true;render();}}).catch(()=>{});
  if(!readOnly){if(channel==='whatsapp'){campaignConnectMonitor=mountCampaignConnectStatus({root:$('[data-editor-connect-status]'),cloud,active:current});void refreshGroups().then(refreshGate);}else void refreshGate();}
  return stop;
 }

 window.NeoCampaignEditor={open,reviewConnectOperation,mountConnectStatus:mountCampaignConnectStatus,preview:options=>open({...options,readOnly:true}),closeForSession:()=>stopOpen?.()};
})();
