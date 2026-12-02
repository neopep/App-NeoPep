// Candidate MCP boundary for the native retained-copy coordinator.
// Native RPC owns the reservation, revision lock, receipts and final save.
const scopes=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts'];
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id={type:'string',pattern:uuid.source};
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const choices=['sequentialAlbum','foldCaptions','referenceGallery','referenceLibraryCover'];
const common={campaignId:id,requestId:id,channel:{enum:['app','whatsapp']},
 revisions:{type:'object',minProperties:1,maxProperties:60,propertyNames:id,additionalProperties:{type:'integer',minimum:1}},
 ...Object.fromEntries(choices.map(k=>[k,{type:'boolean'}])),guideVersion:{type:'string'},guideReceipt:{type:'string'}};
const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const securitySchemes=[{type:'oauth2',scopes}];
const descriptors=[
 {name:'preview_retained_campaign_copy',description:'Revise a cópia entre App e WhatsApp. Informe todas as revisões e escolhas de adaptação. Mostra perdas de equivalência; não reserva ou transfere arquivos.',inputSchema:schema(common),annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}},
 {name:'copy_retained_campaign_draft',description:'Após aprovação explícita da prévia, reserve IDs e copie mídias independentes. O destino é rascunho inativo, sem público, agenda ou disparo. Galerias e capas podem ficar na origem se a adaptação por referência foi aprovada. Reutilize requestId e fingerprint na retomada.',inputSchema:schema({...common,fingerprint:{type:'string',pattern:'^[a-f0-9]{64}$'},confirmed:{const:true}}),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
].map(t=>({...t,securitySchemes,_meta:{securitySchemes}}));
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&!p.revokedAt&&uuid.test(p.id||'')&&uuid.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
export function createProductionRetainedCopyTools({runtime,authorizeCurrent,guideVersion,receipts}={}){
 if(!runtime||typeof runtime.preview!=='function'||typeof runtime.copy!=='function'||typeof authorizeCurrent!=='function'||typeof receipts?.verify!=='function')return undefined;
 const allowed=async p=>{try{return valid(p)&&await authorizeCurrent(p)===true}catch{return false}};
 return {
  handles:name=>descriptors.some(t=>t.name===name),
  async listTools(p){return await allowed(p)?structuredClone(descriptors):[]},
  async callTool(p,name,input){
   if(!await allowed(p))throw Error('FORBIDDEN');
   const t=descriptors.find(t=>t.name===name);
   if(!t||!record(input)||Object.keys(input).some(k=>!Object.hasOwn(t.inputSchema.properties,k))||t.inputSchema.required.some(k=>!Object.hasOwn(input,k)))throw Error('INVALID_COPY');
   const {campaignId,requestId,channel,revisions,guideVersion:gv,guideReceipt:gr,...rest}=input;
   if(!uuid.test(campaignId)||!uuid.test(requestId)||!['app','whatsapp'].includes(channel)||!record(revisions)||Object.keys(revisions).length<1||Object.keys(revisions).length>60||
    Object.entries(revisions).some(([id,n])=>!uuid.test(id)||!Number.isSafeInteger(n)||n<1)||choices.some(k=>typeof rest[k]!=='boolean'))throw Error('INVALID_COPY');
   if(gv!==guideVersion||typeof gr!=='string'||!await receipts.verify(p,gr).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
   const payload={campaignId,requestId,channel,revisions,...rest};
   if(!await allowed(p))throw Error('FORBIDDEN');
   if(name===descriptors[0].name){
    const v=await runtime.preview(p,payload);
    if(!/^[a-f0-9]{64}$/.test(v?.fingerprint||'')||!Number.isInteger(v.publications)||v.publications<1||v.publications>60||!Number.isInteger(v.media)||v.media<0||v.media>120||
      choices.some(k=>v[k]!==rest[k])||!Number.isInteger(v.adaptedGalleries)||v.adaptedGalleries<0||!Number.isInteger(v.adaptedLibraryCovers)||v.adaptedLibraryCovers<0)throw Error('COPY_PREVIEW_UNAVAILABLE');
    return {fingerprint:v.fingerprint,publications:v.publications,media:v.media,...Object.fromEntries(choices.map(k=>[k,v[k]])),
      adaptedGalleries:v.adaptedGalleries,adaptedLibraryCovers:v.adaptedLibraryCovers,
      galleryAdaptation:'Fotos, artes e legendas individuais de galerias adaptadas ficam na origem.',
      coverAdaptation:'Capas privadas adaptadas ficam na origem; a referência à Biblioteca permanece autorizada.',
      destinationState:'inactive_draft',scheduled:false,confirmationRequired:true};
   }
   if(rest.confirmed!==true||!(/^[a-f0-9]{64}$/).test(rest.fingerprint||''))throw Error('COPY_APPROVAL_REQUIRED');
   const v=await runtime.copy(p,payload);
   if(!uuid.test(v?.campaign_id||'')||v.channel!==(channel==='app'?'whatsapp':'app')||!Number.isInteger(v.publications)||v.publications<1||v.publications>60)throw Error('COPY_RESULT_UNCERTAIN');
   return {campaignId:v.campaign_id,channel:v.channel,publications:v.publications,state:'inactive_draft',scheduled:false,dispatched:false};
  }
 };
}
