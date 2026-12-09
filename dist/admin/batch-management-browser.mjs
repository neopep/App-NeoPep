// Candidate browser module for the currently deployed App. No implicit confirmation.
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const HASH=/^[a-f0-9]{64}$/;
const actions=Object.freeze({
 app_archive:'Arquivar campanha App',app_delete:'Excluir campanha App',app_delete_publication:'Excluir publicação App',
 wa_archive:'Arquivar campanha WhatsApp',wa_delete:'Excluir campanha WhatsApp',wa_delete_publication:'Excluir publicação WhatsApp'
});
function invariant(value){if(!value)throw Error('batch_review_invalid');}
export function checkedBatchReview(r,summary,connectionId){
 invariant(UUID.test(connectionId)&&r?.id===summary.id&&r.fingerprint===summary.fingerprint&&HASH.test(r.fingerprint)
  &&r.state==='review_only'&&Array.isArray(r.items)&&r.items.length===summary.count&&r.items.length>=1&&r.items.length<=50);
 invariant(Number.isFinite(Date.parse(r.expires_at))&&Date.parse(r.expires_at)>Date.now());
 const seen=new Set();
 for(const row of r.items){
  invariant(UUID.test(row?.id)&&!seen.has(row.id)&&Object.hasOwn(actions,row.intent?.action)
   &&UUID.test(row.intent.campaign_id)&&['app','whatsapp'].includes(row.channel)
   &&(row.channel==='app')===row.intent.action.startsWith('app_')
   &&(!row.intent.action.endsWith('_publication')||UUID.test(row.intent.publication_id)));
  seen.add(row.id);
 }
 return r;
}
export function checkedBatchReceipt(r,review){
 invariant(r?.state==='recorded'&&r.id===review.id&&r.fingerprint===review.fingerprint&&r.count===review.items.length&&Array.isArray(r.items)&&r.items.length===r.count);
 const seen=new Set();
 for(const x of r.items){
  const item=review.items.find(y=>y.id===x.id);
  invariant(item&&!seen.has(x.id)&&x.channel===item.channel&&x.receipt?.action===item.intent.action
   &&x.receipt.campaign_id===item.intent.campaign_id
   &&(x.receipt.publication_id??null)===(item.intent.publication_id??null)
   &&x.receipt.state===(item.intent.action.endsWith('_archive')?'archived':'deleted'));
  seen.add(x.id);
 }
 return r;
}
export function createBatchReviewController({connectionId,call,biometric,current}){
 let epoch=0,review=null,busy=false,armed=false;
 const guard=t=>invariant(t===epoch&&current());
 const reset=()=>{epoch++;review=null;armed=false;biometric.cancel();};
 const invoke=async(t,name,phase,data)=>{guard(t);const r=await call(name,phase,data);guard(t);return r;};
 return {
  cancel:reset,
  async list(){
   const t=epoch,r=await invoke(t,'inbox',null,{connection:connectionId});
   invariant(['ok','disabled'].includes(r?.state)&&Array.isArray(r.items)&&r.items.length<=50
    &&r.items.every(x=>UUID.test(x.id)&&HASH.test(x.fingerprint)&&Number.isSafeInteger(x.count)&&x.count>=1&&x.count<=50));
   return r;
  },
  async review(summary){
   invariant(!busy);reset();const t=epoch;busy=true;
   try{
    const r=checkedBatchReview(await invoke(t,'review','review',{id:summary.id}),summary,connectionId);
    const details=[];
    for(const x of r.items){
     const item=await invoke(t,'individual','review',{id:x.id});
     invariant(item?.id===x.id&&item.action===x.intent.action&&item.fingerprint===x.native_fingerprint);
     details.push({id:x.id,action:actions[x.intent.action],title:item.campaign_title||item.title||x.intent.expected_title||x.intent.campaign_id,
      publication:item.publication_title||x.intent.publication_id||null,count:item.affected_publication_count??null,impact:item.expected_state||null});
    }
    review=r;
    // Prepare the challenge only after the exact review has been read.
    const a=await invoke(t,'confirm','arm',{id:r.id,fingerprint:r.fingerprint});
    invariant(a?.state==='armed_only'&&a.id===r.id&&a.fingerprint===r.fingerprint&&a.count===r.items.length);
    await biometric.prepare(r.id);guard(t);armed=true;
    return {review:r,details};
   }catch(e){reset();throw e;}finally{busy=false;}
  },
  async confirm(){
   invariant(!busy&&armed&&review);const t=epoch,r=review;guard(t);armed=false;busy=true;
   try{
    // No await before entering the native credential prompt.
    const proof=await biometric.complete();guard(t);invariant(UUID.test(proof));
    try{return checkedBatchReceipt(await invoke(t,'confirm','confirm',{id:r.id,fingerprint:r.fingerprint,proof_id:proof}),r);}
    catch{
     // Same original batch only. Never automatically send a second confirm.
     const status=await invoke(t,'confirm','status',{id:r.id});
     return checkedBatchReceipt(status,r);
    }
   }finally{busy=false;reset();}
  }
 };
}
export function mountBatchManagement(container,{connectionId,call,biometric,current=()=>container.isConnected,initialBatchId=null}){
 const root=document.createElement('section');root.className='monitor-block';
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);return n;};
 const title=el('h3','Aprovações coletivas'),notice=el('p'),list=el('div'),details=el('div'),refresh=el('button','Atualizar aprovações'),confirm=el('button','Confirmar tudo com Face ID');
 notice.setAttribute('role','status');list.className='neo-ux-records';confirm.className='primary full space';
 refresh.type=confirm.type='button';confirm.hidden=true;
 root.append(title,notice,refresh,list,details,confirm);container.append(root);
 let disposed=false,busy=false;const live=()=>!disposed&&root.isConnected&&current();
 const controller=createBatchReviewController({connectionId,call,biometric,current:live});
 const run=async fn=>{if(busy||!live())return;busy=true;refresh.disabled=confirm.disabled=true;
  try{await fn();}catch{if(live()){controller.cancel();confirm.hidden=true;notice.textContent='Não foi possível concluir. Consulte o recibo ou atualize a lista antes de uma nova solicitação.';}}
  finally{busy=false;refresh.disabled=confirm.disabled=false;}
 };
 async function load(){
  controller.cancel();confirm.hidden=true;details.replaceChildren();list.replaceChildren();
  const r=await controller.list();if(!live())return;
  notice.textContent=r.state==='disabled'?'Aprovações coletivas ainda não liberadas.':r.items.length?'Selecione uma aprovação para conferir os detalhes.':'Nenhuma aprovação coletiva pendente.';
  for(const summary of r.items){
   const button=el('button',summary.count+' operações para revisar');button.type='button';
   const open=async()=>{
    confirm.hidden=true;details.replaceChildren();const checked=await controller.review(summary);if(!live())return;
    for(const d of checked.details){const card=el('div');card.append(el('strong',d.action),el('p',d.title));
     if(d.publication)card.append(el('p','Publicação: '+d.publication));
     if(d.count!=null)card.append(el('p',d.count+' publicação(ões)'));
     if(d.impact)card.append(el('p',d.impact));details.append(card);}
    notice.textContent='Confira todas as operações. Um único Face ID confirma esta seleção.';confirm.hidden=false;
   };
   button.onclick=()=>void run(open);list.append(button);
   if(initialBatchId===summary.id){initialBatchId=null;await open();}
  }
 }
 refresh.onclick=()=>void run(load);
 confirm.onclick=()=>void run(async()=>{confirm.hidden=true;const r=await controller.confirm();if(!live())return;
  details.replaceChildren(el('p',r.count+' operações concluídas com recibos registrados.'));
  for(const x of r.items)details.append(el('p',actions[x.receipt.action]+' — '+(x.receipt.state==='archived'?'Arquivada':'Excluída')));
  list.replaceChildren();notice.textContent='Confirmação coletiva concluída.';});
 void run(load);
 return ()=>{disposed=true;controller.cancel();root.remove();};
}
