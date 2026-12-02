// Production integration: no permission is inherited from an old textual connection.
import {createPrivateMediaTransfer} from './media-validator.mjs';
import {createProductionMediaHttp} from './production-media-http.mjs';
import {createProductionNativeRetainedCopy} from './production-copy-retention.mjs';
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&
 uuid.test(p.id||'')&&uuid.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
export function createProductionMediaRuntime({profile,env,enabled,call,verify,authorize,request=fetch,appRichEnabled=false}){
 if(profile?.name!=='production'||enabled!==true)return undefined;
 if([call,verify,authorize].some(fn=>typeof fn!=='function'))throw Error('INVALID_CONFIGURATION');
 // Deliberately do not reuse the per-request session cache for media mutations.
 const sessionFor=async(id,ownerId)=>{
  const c=await call('connection/read',{id});
  if(c?.id!==id||c.ownerId!==ownerId||c.environment!=='production'||c.resource!==profile.resource||
     c.revokedAt||!Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||!scopes.every(s=>c.scopes?.includes(s)))return null;
  const token=await call('session/read',{id,ownerId});if(!token)return null;
  const v=await verify(token,'inspect',{id});
  if(v?.ownerId!==ownerId||v.data?.id!==id||v.data.revoked_at||!scopes.every(s=>v.data.scopes?.includes(s)))return null;
  return token;
 };
 const authorizeCurrent=async p=>valid(p)&&await call('environment/media',{}).catch(()=>false)===true&&Boolean(await sessionFor(p.id,p.ownerId));
 const readCopySource=env.NEO_CONNECT_AI_RETAINED_COPY==='1'?async(p,ticket,source)=>{
  const token=await sessionFor(p.id,p.ownerId);
  if(!token)throw Error('FORBIDDEN');
  const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_connect_ai_copy_source_v1',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
   headers:{Authorization:'Bearer '+token,apikey:env.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({p_connection:p.id,p_campaign:source.campaignId,p_publication:source.publicationId,
    p_channel:source.channel,p_revision:source.revision,p_block:source.blockId,p_ticket:ticket})
  });
  if(!response.ok)throw Error('MEDIA_NOT_VERIFIED');
  return response.json();
 }:undefined;
 const transfer=createPrivateMediaTransfer({profile,env,enableDrafts:true,call,sessionFor,authorizeCurrent,request,
  productionApp:appRichEnabled===true,readCopySource});
 if(!transfer)return undefined;
 const retainedCopy=createProductionNativeRetainedCopy({enabled:env.NEO_CONNECT_AI_RETAINED_COPY==='1'&&appRichEnabled===true,
  authorizeCurrent,transfer,rpc:async(p,name,data)=>{
   const token=await sessionFor(p.id,p.ownerId);
   if(!token)throw Error('FORBIDDEN');
   const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/'+name,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15_000),
    headers:{Authorization:'Bearer '+token,apikey:env.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify(data)
   });
   if(!response.ok)throw Error('RETAINED_COPY_UNAVAILABLE');
   return response.json();
  }});
 return {transfer,authorizeCurrent,sessionFor,...(retainedCopy?{retainedCopy}:{}),handler:createProductionMediaHttp({enabled:true,productionOriginals:env.NEO_CONNECT_AI_PRODUCTION_ORIGINALS==='1',authorize,transfer})};
}
const id={type:'string',format:'uuid'};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const ticket=object({ticketId:id,state:{type:'string'},mime:{type:'string'},size:{type:'integer'},expiresAt:{type:'string'},sha256:{type:'string'}},['ticketId','state','mime','size','expiresAt']);
const guide={guideVersion:{type:'string'},guideReceipt:{type:'string'}};
export function productionMediaTicketTools(originals=false,appRich=false){
 return [
 {name:'create_upload_ticket',description:'Reserve um ticket para arquivo autorizado em rascunho do canal selecionado. Não transfere, anexa, agenda ou publica. Reutilize requestId em tentativas.',annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},inputSchema:object({channel:appRich?{enum:['whatsapp','app']}:{const:'whatsapp'},campaignId:id,publicationId:id,blockId:id,requestId:id,revision:{type:'integer',minimum:0},mime:{enum:originals?['image/jpeg','application/pdf','video/mp4']:['image/jpeg']},size:{type:'integer',minimum:1,maximum:originals?5242880:1048576},name:{type:'string',minLength:1,maxLength:160},...guide}),outputSchema:ticket},
 {name:'get_upload_ticket',description:'Consultar estado do próprio ticket de mídia. Stored significa arquivo validado e armazenado, não anexado ou publicado.',annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},inputSchema:object({ticketId:id}),outputSchema:ticket}
 ];
}
export async function dispatchProductionMediaTicket(runtime,principal,name,args,guideVersion,receipts,originals=false,appRich=false){
 if(!runtime||!valid(principal))throw Error('FORBIDDEN');
 const tool=productionMediaTicketTools(originals,appRich).find(t=>t.name===name);
 if(!tool||!args||typeof args!=='object'||Array.isArray(args)||tool.inputSchema.required.some(k=>!Object.hasOwn(args,k))||Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))throw Error('INVALID_MEDIA');
 if(name==='get_upload_ticket')return runtime.transfer.status(principal,args.ticketId);
 if(args.guideVersion!==guideVersion||!await receipts?.verify(principal,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
 if(args.channel==='app'&&(!appRich||!principal.scopes.includes('campaigns:app-drafts')))throw Error('FORBIDDEN');
 const {guideVersion:ignoredVersion,guideReceipt:ignoredReceipt,...payload}=args;
 return runtime.transfer.issue(principal,payload);
}
