// App rich editorial boundary. No dispatch or raw Storage paths exposed.
import {createProductionAppRich} from './production-app-rich.mjs';
const scopes=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts'];
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id={type:'string',pattern:uuid.source},rev={type:'integer',minimum:0},str=(max,min=0)=>({type:'string',minLength:min,maxLength:max});
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const rec=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>rec(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const isId=x=>typeof x==='string'&&uuid.test(x);
const txt=(x,max,min=0)=>typeof x==='string'&&x.length<=max&&x.trim().length>=min;
const guide={guideVersion:str(100,1),guideReceipt:str(512,1)},base={campaignId:id,publicationId:id,requestId:id,revision:rev};
const blockSchema={oneOf:[
 obj({id,type:{const:'text'},text:str(2000,1)}),
 obj({id,type:{const:'link'},text:str(160),url:str(1800,1)}),
 obj({id,type:{enum:['image','file']},text:str(1000),ticketId:id}),
 obj({id,type:{enum:['document','product']},text:str(1000),ref:id,referenceSearch:str(100,1)}),
 obj({id,type:{const:'keep'}})
]};
const settingsSchema=obj({audience:{enum:['all','plan','segment']},targets:{type:'array',maxItems:20,uniqueItems:true,items:str(50,1)},
 popup_enabled:{type:'boolean'},push_requested:{type:'boolean'},frequency_hours:{type:'integer',minimum:1,maximum:8760},
 max_views:{type:'integer',minimum:1,maximum:100},priority:{type:'integer',minimum:0,maximum:100},
 weekdays:{type:'array',minItems:1,maxItems:7,uniqueItems:true,items:{type:'integer',minimum:0,maximum:6}},
 opens_at:{type:'string'},closes_at:{type:'string'},ends_local:{type:'string'}});
const securitySchemes=[{type:'oauth2',scopes}];
const descriptors=[
 {name:'save_app_rich_publication',description:'Salve uma publicação App inativa com até 12 blocos. Use ticket validado para nova mídia e keep com ID existente para preservar bloco salvo. Informe todos os blocos na ordem desejada; omitir bloco existente o retira do rascunho. Nunca inclui envio ou agenda.',inputSchema:obj({...base,title:str(120,1),blocks:{type:'array',minItems:1,maxItems:12,items:blockSchema},confirmed:{const:true},...guide})},
 {name:'configure_app_rich_publication',description:'Configure somente o rascunho App, incluindo público agregado, frequência, prioridade e intenção de push/pop-up. Não ativa público, push ou publicação. Revisão atual e confirmação explícita necessárias.',inputSchema:obj({...base,settings:settingsSchema,confirmed:{const:true},...guide})}
].map(t=>({...t,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},securitySchemes,_meta:{securitySchemes}}));
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&!p.revokedAt&&isId(p.id)&&isId(p.ownerId)&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
const integer=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
function settings(s){
 if(!exact(s,Object.keys(settingsSchema.properties))||!['all','plan','segment'].includes(s.audience)||!Array.isArray(s.targets)||s.targets.length>20||
 new Set(s.targets).size!==s.targets.length||(s.audience==='all'?s.targets.length!==0:!s.targets.length)||
 s.targets.some(t=>typeof t!=='string'||(s.audience==='plan'?!/^[A-Za-z0-9_.-]{1,50}$/.test(t):!['recent','established','community'].includes(t)))||
 typeof s.popup_enabled!=='boolean'||typeof s.push_requested!=='boolean'||!(s.popup_enabled||s.push_requested)||
 !integer(s.frequency_hours,1,8760)||!integer(s.max_views,1,100)||!integer(s.priority,0,100)||
 !Array.isArray(s.weekdays)||!s.weekdays.length||s.weekdays.length>7||new Set(s.weekdays).size!==s.weekdays.length||s.weekdays.some(d=>!integer(d,0,6))||
 !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s.opens_at)||!/^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/.test(s.closes_at)||s.opens_at>=s.closes_at||
 typeof s.ends_local!=='string'||s.ends_local!==''&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s.ends_local))throw Error('INVALID_DRAFT');
 return structuredClone(s);
}
function mapBlock(b,previous){
 if(!rec(b)||!isId(b.id)||/^(01432001|01432002)-/.test(b.id))throw Error('INVALID_DRAFT');
 if(b.type==='keep'){
  if(!exact(b,['id','type'])||!previous.has(b.id))throw Error('INVALID_DRAFT');
  return structuredClone(previous.get(b.id));
 }
 if(b.type==='text'&&exact(b,['id','type','text'])&&txt(b.text,2000,1)&&!/(https?:\/\/|www\.)/i.test(b.text))return {...b,layout:'separate'};
 if(b.type==='link'&&exact(b,['id','type','text','url'])&&txt(b.text,160)&&txt(b.url,1800,1)){
  let u;try{u=new URL(b.url)}catch{throw Error('INVALID_DRAFT')}
  if(u.protocol!=='https:'||u.username||u.password||/\/storage\/v1\/|[?&](token|signature|apikey|x-amz-[^=]*)=/i.test(b.url))throw Error('INVALID_DRAFT');
  return {...b,layout:'separate'};
 }
 if(['image','file'].includes(b.type)&&exact(b,['id','type','text','ticketId'])&&isId(b.ticketId)&&txt(b.text,1000))return {id:b.id,type:b.type,text:b.text,ticket_id:b.ticketId};
 if(['document','product'].includes(b.type)&&exact(b,['id','type','text','ref','referenceSearch'])&&isId(b.ref)&&txt(b.text,1000)&&txt(b.referenceSearch,100,1))return {id:b.id,type:b.type,text:b.text,ref:b.ref,reference_search:b.referenceSearch};
 throw Error('INVALID_DRAFT');
}
export function createProductionAppRichTools({enabled=false,authorizeCurrent,rpc,guideVersion,receipts}={}){
 if(!enabled||typeof receipts?.verify!=='function')return undefined;
 const allowed=async p=>{try{return valid(p)&&await authorizeCurrent(p)===true}catch{return false}};
 const native=createProductionAppRich({enabled:true,authorizeCurrent:allowed,rpc});
 async function load(p,x){
  const locator={campaign_id:x.campaignId,publication_id:x.publicationId};
  const read=(action,data)=>rpc(p,'neo_connect_ai_app_read_v1',{p_connection_id:p.id,p_action:action,p_data:data});
  const detail=await read('get',{campaign_id:x.campaignId});
  const entry=detail?.publications?.find(t=>t.id===x.publicationId);
  if(detail?.campaign_id!==x.campaignId||detail.deleted_at||detail.archived_at||detail.paused_at||!entry||entry.deleted_at||!Array.isArray(entry.batches)||entry.batches.length)throw Error('DRAFT_LOCKED');
  if(entry.revision!==x.revision)throw Error('REVISION_CONFLICT');
  const safe=await read('load',locator),raw=await rpc(p,'neo_campaign_central_v1',{p_action:'app_load',p_data:locator});
  if(safe?.revision!==x.revision||raw?.revision!==x.revision||raw.channel!=='app'||raw.editor_id!==x.publicationId||raw.productRemote||!Array.isArray(raw.draft?.blocks)||raw.draft.groups?.length!==0)throw Error('DRAFT_LOCKED');
  return structuredClone(raw.draft);
 }
 return {
  handles:name=>descriptors.some(t=>t.name===name),
  async listTools(p){return await allowed(p)?structuredClone(descriptors):[]},
  async callTool(p,name,input){
   if(!await allowed(p))throw Error('FORBIDDEN');
   const t=descriptors.find(t=>t.name===name);
   if(!t||!exact(input,t.inputSchema.required)||![input.campaignId,input.publicationId,input.requestId].every(isId)||!Number.isSafeInteger(input.revision)||input.revision<0||input.confirmed!==true)throw Error('INVALID_DRAFT');
   if(input.guideVersion!==guideVersion||!await receipts.verify(p,input.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
   const {campaignId,publicationId,requestId,revision}=input;
   let draft=revision===0?{title:'',blocks:[],groups:[],planned_local:'',timezone:'America/Sao_Paulo',audience:'all'}:await load(p,input);
   let action='save';
   if(name==='configure_app_rich_publication'){
    if(revision<1||draft.blocks.length>12)throw Error('INVALID_DRAFT');
    draft.app_settings=settings(input.settings);action='configure';
   }else{
    if(!txt(input.title,120,1)||!Array.isArray(input.blocks)||input.blocks.length<1||input.blocks.length>12||new Set(input.blocks.map(b=>b?.id)).size!==input.blocks.length)throw Error('INVALID_DRAFT');
    const previous=new Map(draft.blocks.map(b=>[b.id,b]));
    draft.title=input.title.trim();draft.blocks=input.blocks.map(b=>mapBlock(b,previous));
    const tickets=draft.blocks.filter(b=>Object.hasOwn(b,'ticket_id')).map(b=>b.ticket_id);
    if(new Set(tickets).size!==tickets.length)throw Error('INVALID_DRAFT');
   }
   if(!await allowed(p))throw Error('FORBIDDEN');
   const result=await native[action](p,{campaignId,publicationId,requestId,revision,draft});
   return {...result,status:'draft_saved_or_reused',published:false};
  }
 };
}
