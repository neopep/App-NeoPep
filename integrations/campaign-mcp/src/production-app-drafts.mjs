// App textual drafts + native cross-channel text copy. No delivery controls.
import {prepareDraftCreation,prepareDraftAddition,prepareDraftTextEdit} from './draft-plan.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const id={type:'string',format:'uuid'},guide={guideVersion:{type:'string'},guideReceipt:{type:'string'}};
const scopes=['campaigns:read','campaigns:drafts','campaigns:app-drafts'];
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const blocks={type:'array',minItems:1,maxItems:6,items:obj({id,text:{type:'string',minLength:1,maxLength:2000}})};
const base={campaignId:id,publicationId:id,requestId:id};
const mutation={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false};
export function productionAppTools(copyEnabled=false){
 return [
 {name:'create_app_campaign_draft',description:'Criar campanha App inativa, sem pop-up, push ou agendamento.',inputSchema:obj({title:{type:'string',minLength:1,maxLength:120},requestId:id,...guide}),annotations:mutation},
 {name:'add_app_text_publication',description:'Criar publicação textual App em rascunho, sem público ativo ou agenda.',inputSchema:obj({...base,title:{type:'string',minLength:1,maxLength:120},blocks,...guide}),annotations:mutation},
 {name:'edit_app_text_publication',description:'Editar somente textos de rascunho App neutro existente, mantendo IDs, ordem e demais campos. Rascunhos ricos ou configurados exigem editor nativo.',inputSchema:obj({...base,revision:{type:'integer',minimum:1},edits:blocks,...guide}),annotations:mutation},
 ...(copyEnabled?[{name:'copy_text_campaign_channel',description:'Duplicar campanha textual neutra App ↔ WhatsApp como rascunho. Não copia agenda, destinos, público ativo, recorrência ou mídia. Exige confirmação explícita do usuário.',inputSchema:obj({channel:{enum:['app','whatsapp']},campaignId:id,requestId:id,confirmed:{const:true},...guide}),annotations:mutation}]:[])
 ];
}
export function createProductionAppDrafts({enabled=false,copyEnabled=false,authorizeCurrent,sessionFor,publishableKey,request=fetch}={}){
 if(!enabled)return undefined;
 if(typeof authorizeCurrent!=='function'||typeof sessionFor!=='function'||!publishableKey)throw Error('INVALID_CONFIGURATION');
 const gate=async p=>{
  if(p?.environment!=='production'||p.campaignAdmin!==true||p.revoked||!uuid(p.id)||!uuid(p.ownerId)||!Number.isFinite(p.expiresAt)||p.expiresAt<=Date.now()||!scopes.every(s=>p.scopes?.includes(s))||await authorizeCurrent(p)!==true)throw Error('FORBIDDEN');
 };
 async function rpc(p,name,args){
  await gate(p);const token=await sessionFor(p.id,p.ownerId);if(!token)throw Error('AUTH_REQUIRED');
  const r=await request('https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok){const e=await r.json().catch(()=>null);throw Error({'42501':'FORBIDDEN','40001':'REVISION_CONFLICT','23505':'REQUEST_CONFLICT','55000':'DRAFT_LOCKED','22023':'INVALID_DRAFT'}[e?.code]||'UPSTREAM_UNAVAILABLE');}
  return r.json();
 }
 const write=(p,a,data)=>rpc(p,'neo_connect_ai_app_text_draft_v1',{p_connection_id:p.id,p_action:a,p_data:data});
 const read=(p,a,data)=>rpc(p,'neo_connect_ai_app_read_v1',{p_connection_id:p.id,p_action:a,p_data:data});
 return async(p,name,args,guideVersion,receipts)=>{
  await gate(p);
  const tool=productionAppTools(copyEnabled).find(t=>t.name===name);
  if(!tool||!args||typeof args!=='object'||Array.isArray(args)||tool.inputSchema.required.some(k=>!Object.hasOwn(args,k))||Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))throw Error('INVALID_DRAFT');
  if(args.guideVersion!==guideVersion||!await receipts?.verify(p,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
  const {guideVersion:ignored,guideReceipt:proof,...input}=args;
  if(name==='copy_text_campaign_channel'){
   if(input.confirmed!==true||!['app','whatsapp'].includes(input.channel)||![input.campaignId,input.requestId].every(uuid))throw Error('INVALID_DRAFT');
   const result=await rpc(p,'neo_connect_ai_copy_text_v1',{p_connection_id:p.id,p_data:{channel:input.channel,campaign_id:input.campaignId,request_id:input.requestId,confirmed:true}});
   const channel=input.channel==='app'?'whatsapp':'app';
   if(!uuid(result?.campaign_id)||result.channel!==channel)throw Error('DRAFT_NOT_CONFIRMED');
   return {campaignId:result.campaign_id,channel,status:'draft_created_or_reused'};
  }
  if(name==='create_app_campaign_draft'){
   const op=prepareDraftCreation({...input,channel:'app'});
   const created=await write(p,'create',op.p_data);
   if(!uuid(created?.campaign_id))throw Error('DRAFT_NOT_CONFIRMED');
   return {campaignId:created.campaign_id,channel:'app',status:'draft_created_or_reused'};
  }
  if(![input.campaignId,input.publicationId,input.requestId].every(uuid))throw Error('INVALID_DRAFT');
  let op;
  if(name==='add_app_text_publication'){
   op=prepareDraftAddition({...input,channel:'app'});
  }else{
   if(!Number.isSafeInteger(input.revision)||input.revision<1||!Array.isArray(input.edits)||input.edits.some(e=>!e||Object.keys(e).some(k=>!['id','text'].includes(k))))throw Error('INVALID_DRAFT');
   const locator={campaign_id:input.campaignId,publication_id:input.publicationId};
   const detail=await read(p,'get',{campaign_id:input.campaignId});
   const entry=detail?.publications?.find(x=>x.id===input.publicationId);
   if(detail?.campaign_id!==input.campaignId||detail.deleted_at||detail.archived_at||detail.paused_at||!entry||entry.deleted_at||!Array.isArray(entry.batches)||entry.batches.length)throw Error('DRAFT_LOCKED');
   if(entry.revision!==input.revision)throw Error('REVISION_CONFLICT');
   // Redacted reader establishes owner and target first; native snapshot stays internal.
   const safe=await read(p,'load',locator);
   const loaded=await rpc(p,'neo_campaign_central_v1',{p_action:'app_load',p_data:locator});
   if(safe?.revision!==input.revision||loaded?.revision!==input.revision||loaded.channel!=='app'||loaded.editor_id!==input.publicationId||loaded.productRemote)throw Error('REVISION_CONFLICT');
   const d=loaded.draft;
   if(!d||d.groups?.length!==0||d.planned_local!==''||d.timezone!=='America/Sao_Paulo'||d.audience!=='all'||Object.hasOwn(d,'app_settings')||!Array.isArray(d.blocks)||d.blocks.some(b=>b.type!=='text'))throw Error('DRAFT_LOCKED');
   op=prepareDraftTextEdit({...input,channel:'app',current:{channel:'app',campaignId:input.campaignId,publicationId:input.publicationId,revision:input.revision,status:'draft',draft:d}});
  }
  const saved=await write(p,'save',op.p_data);
  if(saved?.revision!==op.p_data.revision+1)throw Error('DRAFT_NOT_CONFIRMED');
  return {publicationId:input.publicationId,revision:saved.revision,channel:'app',status:'draft_saved_or_reused'};
 };
}
