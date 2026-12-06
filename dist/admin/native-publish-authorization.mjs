// A saved publication may have a pending Connect AI proposal. This panel never
// creates a proposal, changes a draft, sends automatically, or retries a confirmation.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validId=x=>typeof x==='string'&&uuid.test(x);
const labels={disabled:'A liberação de biometria para publicação não está vigente.',unlinked:'Este aparelho não está vinculado a uma conexão elegível.',ambiguous:'Há mais de uma conexão elegível. Revise as conexões do NeoPep Connect AI.'};
const el=(root,tag,text)=>{const node=root.ownerDocument.createElement(tag);if(text)node.textContent=text;return node;};
const btn=(root,text,kind='secondary')=>{const node=el(root,'button',text);node.type='button';node.className=kind;return node;};
export function mountNativePublicationAuthorization(root,{load,context,active,onRegistered}){
 let epoch=0,prepared=null,blocked=false,busy=false,uncertain=null;
 const valid=()=>active()&&root.isConnected;
 const current=(token,key)=>valid()&&token===epoch&&context()?.key===key;
 const clear=()=>{prepared?.bio?.cancel();prepared=null;root.replaceChildren();root.hidden=true;};
 const stop=()=>{epoch++;busy=false;clear();};
 const notice=(text,refresh=true)=>{
  root.hidden=false;root.replaceChildren(el(root,'h3','Autorização da publicação IA'),el(root,'p',text));
  if(refresh){const b=btn(root,'Consultar proposta');b.onclick=()=>void reload();root.append(b);}
 };
 async function reconcile(selection){
  if(!valid())return;
  try{
   const result=await selection.browser.status();
   if(!valid())return;
   if(result?.state==='registered'&&validId(result.batch_id)){
    uncertain=null;blocked=true;notice('Operação registrada. A entrega deve ser conferida por destino.',false);onRegistered(result);return;
   }
   notice(result?.state==='expired'?'Proposta expirada. Confira a Central antes de solicitar outra.':'Ainda não há recibo de registro. Confira o histórico antes de repetir qualquer operação.',false);
  }catch{if(valid())notice('Não foi possível consultar o recibo. Não repita o envio.',false);}
  if(valid()&&uncertain){const b=btn(root,'Consultar recibo');b.onclick=()=>void reconcile(selection);root.append(b);}
 }
 async function reload(){
  if(uncertain){await reconcile(uncertain);return;}
  const token=++epoch;clear();blocked=false;
  const target=context();if(!valid()||!target)return;
  const key=target.key;busy=true;
  try{
   const browser=await load(target,()=>current(token,key));
   if(!current(token,key))return;
   const row=browser.pending;
   if(row?.state==='none'||row?.state==='unavailable')return;
   if(row?.state==='expired'){notice('A proposta IA expirou. Solicite uma nova proposta para a mesma publicação; não é preciso refazer o rascunho.');return;}
   if(row?.state==='ambiguous'){blocked=true;notice('Há mais de uma proposta pendente. Reconcilie no NeoPep Connect AI; nenhuma foi selecionada.');return;}
   if(row?.state!=='pending'||!validId(row.id)||!['publish','schedule'].includes(row.action)||!Number.isFinite(Date.parse(row.expires_at)))throw Error('invalid_preview');
   blocked=true;
   const review=await browser.review();
   if(!current(token,key))return;
   if(review?.id!==row.id||review.action!==row.action||review.campaign_id!==target.campaignId||review.publication_id!==target.publicationId||review.revision!==target.revision||
     typeof review.title!=='string'||!review.title||!Array.isArray(review.destinations)||!review.destinations.length||review.destinations.length>30||review.destinations.some(x=>typeof x!=='string'||!x)||
     !Array.isArray(review.messages)||!review.messages.length||review.messages.some(x=>typeof x!=='string')||
     (row.action==='schedule'&&(typeof review.planned_local!=='string'||review.planned_local!==target.plannedLocal))||
     (row.action==='publish'&&review.planned_local))throw Error('review_mismatch');
   root.hidden=false;root.replaceChildren(el(root,'h3','Autorizar publicação IA'),el(root,'strong',review.title),
     el(root,'p','Destino: '+review.destinations.join(', ')),el(root,'p',row.action==='publish'?'Publicar agora':'Agendar: '+review.planned_local.replace('T',' ')+' (São Paulo)'));
   const details=el(root,'details'),summary=el(root,'summary','Conteúdo e integridade revisados pelo servidor');
   details.append(summary);
   for(const line of review.messages)details.append(el(root,'p',line));
   details.open=true;root.append(details);
   const status=el(root,'p');status.setAttribute('role','status');root.append(status);
   const refresh=btn(root,'Atualizar revisão');refresh.onclick=()=>void reload();root.append(refresh);
   if(row.requires_media_integrity===true&&review.jpeg_execution_ready!==true){
    status.textContent='O servidor ainda não confirmou a prontidão da mídia. Atualize os grupos e confira a conexão antes de autorizar.';return;
   }
   if(row.biometric_state!=='eligible'||!validId(row.connection_id)){
    status.textContent=labels[row.biometric_state]||'Biometria não disponível para esta proposta.';return;
   }
   if(Date.parse(row.expires_at)<=Date.now()){status.textContent='A proposta expirou. Solicite uma nova.';return;}
   status.textContent='Preparando confirmação segura…';
   const armed=await browser.arm();if(!current(token,key))return;
   if(armed?.state!=='armed')throw Error('not_armed');
   const bio=browser.biometric();prepared={bio,browser,token,key};
   if(await bio.prepare()!=='armed'||!current(token,key)||prepared?.bio!==bio){bio.cancel();return;}
   const confirm=btn(root,'Autorizar com Face ID / biometria','primary');
   status.textContent='Confira o conteúdo e o destino antes de confirmar. Nenhum envio foi realizado.';
   root.append(confirm);
   confirm.onclick=async()=>{
    if(!current(token,key)||busy||prepared?.bio!==bio||Date.parse(row.expires_at)<=Date.now()){
     confirm.disabled=true;status.textContent='A revisão mudou ou expirou. Atualize a proposta.';return;
    }
    busy=true;confirm.disabled=refresh.disabled=true;
    try{
     const proof=await bio.complete();
     if(!current(token,key)||prepared?.bio!==bio)return;
     if(proof?.purpose!=='native_confirmation'||proof.target_id!==row.id||proof.connection_id!==row.connection_id||!validId(proof.proof_id))throw Error('proof_mismatch');
     prepared=null;
     uncertain={browser,id:row.id}; // Set before calling confirm; never retry on transport failure.
     status.textContent='Registrando a operação autorizada…';
     const result=await browser.confirm(proof);
     if(!current(token,key))return;
     if(result?.state==='registered'&&validId(result.batch_id)){
      uncertain=null;status.textContent='Operação registrada. Confira a entrega por destino.';onRegistered(result);return;
     }
     await reconcile(uncertain);
    }catch{
     if(!current(token,key))return;
     if(uncertain)await reconcile(uncertain);
     else{bio.cancel();prepared=null;status.textContent='Confirmação biométrica não concluída. Nenhum envio foi solicitado.';refresh.disabled=false;}
    }finally{if(token===epoch)busy=false;}
   };
  }catch{if(current(token,key)){prepared?.bio?.cancel();prepared=null;notice('Não foi possível revisar ou preparar a proposta. Confira a autorização e atualize a revisão.');}}
  finally{if(token===epoch)busy=false;}
 }
 return {refresh:reload,cancel:stop,blocksManual:()=>blocked||Boolean(uncertain),busy:()=>busy};
}
