// Candidate adapter. No browser confirmation, arm, review, transport or native mutation exposed.
import {createProductionOperationHandoff} from './production-operation-handoff.mjs';
const READ='campaigns:read', PUBLISH='campaigns:publish', MANAGE='campaigns:manage';
const UUID=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const id={type:'string',pattern:UUID.source};
const guide={guideVersion:{type:'string'},guideReceipt:{type:'string'}};
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const waActions={
 publish:{publication_id:id},schedule:{publication_id:id},
 schedule_batch:{publication_ids:{type:'array',items:id,minItems:2,maxItems:30,uniqueItems:true}},
 recurrence:{publication_id:id,weekly_rule:{type:'object'}},
 replace_schedule:{publication_id:id,batch_id:id,new_local:{type:'string',pattern:'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$'}},
 resume:{publication_id:id,expected_enabled:{const:false}},
 retry:{publication_id:id,batch_id:id,destination_selector:{type:'string',pattern:'^[a-f0-9]{64}$'}},
 cancel:{publication_id:id,batch_id:id},pause:{publication_id:id,expected_enabled:{const:true}}
};
const groups=[
 {key:'app_publish',channel:'app',scope:PUBLISH,actions:['publish','schedule','activate']},
 {key:'whatsapp_publish',channel:'whatsapp',scope:PUBLISH,actions:['publish','schedule','schedule_batch','recurrence','replace_schedule','resume','retry']},
 {key:'whatsapp_manage',channel:'whatsapp',scope:MANAGE,actions:['cancel','pause']}
];
const specs=groups.flatMap(g=>{
 const schema=g.channel==='app'?obj({action:{enum:g.actions},campaign_id:id,publication_id:id,request_id:id,...guide}):
 {oneOf:g.actions.map(action=>obj({action:{const:action},campaign_id:id,...waActions[action],...guide}))};
 return [{...g,name:'prepare_'+g.key+'_handoff',phase:'preview',schema},
 {...g,name:'get_'+g.key+'_result',phase:'status',schema:obj({preview_id:id})}];
});
const descriptors=specs.map(s=>{
 const securitySchemes=[{type:'oauth2',scopes:[READ,s.scope]}];
 return {...s,tool:{name:s.name,description:s.phase==='preview'?
 'Prepare uma proposta de operação '+s.channel+' para revisão e confirmação no editor NeoPep com TOTP. Não executa a operação.':
 'Consulte o recibo da proposta '+s.channel+'. Registro não significa entrega ao destinatário.',
 inputSchema:s.schema,annotations:{readOnlyHint:s.phase==='status',destructiveHint:false,idempotentHint:s.phase==='status',openWorldHint:false},
 securitySchemes,_meta:{securitySchemes}}};
});
const valid=(p,scope,now)=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&!p.revokedAt&&
 UUID.test(p.id||'')&&UUID.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>now&&[READ,scope].every(s=>p.scopes?.includes(s));
export function createProductionOperationRuntime({enabled=false,appEnabled=false,sessionFor,request=fetch,publishableKey,guideVersion,receipts,now=Date.now}={}){
 if(!enabled)return undefined;
 if(typeof sessionFor!=='function'||!publishableKey)throw Error('INVALID_CONFIGURATION');
 const rpc=async(p,s,phase,data)=>{
  if(!['capabilities','preview','status'].includes(phase)||!valid(p,s.scope,now())||(s.channel==='app'&&!appEnabled))throw Error('FORBIDDEN');
  const token=await sessionFor(p,[READ,s.scope]);
  if(!token)throw Error('FORBIDDEN');
  let response,body;
  try{
   response=await request('https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/neo_connect_ai_operation_handoff_v1',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({p_connection:p.id,p_channel:s.channel,p_phase:phase,p_data:data})
   });
   body=await response.json();
  }catch{throw Error('UPSTREAM_UNAVAILABLE')}
  if(!response.ok)throw Error(body?.code==='42501'?'FORBIDDEN':body?.code==='22023'?'INVALID_INPUT':body?.code==='40001'?'REVISION_CONFLICT':'UPSTREAM_UNAVAILABLE');
  return body;
 };
 const allowed=async(p,s)=>{
  if(!valid(p,s.scope,now())||(s.channel==='app'&&!appEnabled))return false;
  try{return (await rpc(p,s,'capabilities',{}))?.[s.scope===PUBLISH?'publish':'manage']===true}catch{return false}
 };
 return {
  handles:name=>descriptors.some(s=>s.name===name),
  async listTools(p){
   const checks=new Map();
   const candidates=descriptors.filter(s=>valid(p,s.scope,now())&&(s.channel!=='app'||appEnabled)&&(s.phase==='status'||receipts?.verify&&receipts?.issue));
   for(const s of candidates)if(!checks.has(s.key))checks.set(s.key,allowed(p,s));
   const flags=await Promise.all(candidates.map(s=>checks.get(s.key)));
   return candidates.filter((s,i)=>flags[i]).map(s=>structuredClone(s.tool));
  },
  async callTool(p,name,input){
   const s=descriptors.find(x=>x.name===name);
   if(!s||!await allowed(p,s))throw Error('FORBIDDEN');
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.hasOwn(input,'channel'))throw Error('INVALID_INPUT');
   if(s.phase==='preview'&&(!s.actions.includes(input.action)||input.guideVersion!==guideVersion||
      typeof receipts?.verify!=='function'||!await receipts.verify(p,input.guideReceipt).catch(()=>false)))throw Error('GUIDE_REFRESH_REQUIRED');
   const {guideVersion:gv,guideReceipt:gr,...data}=input;
   if(s.phase==='status'&&(gv!==undefined||gr!==undefined))throw Error('INVALID_INPUT');
   const callback=async(principal,phase,payload)=>{
    if(phase!==s.phase)throw Error('FORBIDDEN');
    return rpc(principal,s,phase,payload);
   };
   const handoff=createProductionOperationHandoff({enabled:true,
    authorizeCurrent:async(principal,alternatives)=>alternatives.includes(s.scope)&&await allowed(principal,s),
    rpc:callback,appRpc:callback});
   return handoff(p,s.phase==='preview'?'prepare_operation_handoff':'get_operation_result',{channel:s.channel,...data});
  }
 };
}
