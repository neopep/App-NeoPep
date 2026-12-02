// Private adapter for the coordinated Worker integration. No tool registration.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const scopes=['campaigns:read','campaigns:drafts','campaigns:app-drafts','campaigns:media'];
export function createProductionAppRich({enabled=false,authorizeCurrent,rpc}={}){
 if(!enabled)return undefined;
 if(typeof authorizeCurrent!=='function'||typeof rpc!=='function')throw Error('INVALID_CONFIGURATION');
 async function call(principal,name,args){
  if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
   !uuid(principal.id)||!uuid(principal.ownerId)||!scopes.every(scope=>principal.scopes?.includes(scope))||
   await authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  return rpc(principal,name,{p_connection_id:principal.id,...args});
 }
 return {
  async save(principal,{campaignId,publicationId,requestId,revision,draft}){
   if(![campaignId,publicationId,requestId].every(uuid)||!Number.isSafeInteger(revision)||revision<0||
    !Array.isArray(draft?.blocks)||!draft.blocks.length||draft.blocks.length>32)throw Error('INVALID_DRAFT');
   const result=await call(principal,'neo_connect_ai_app_rich_draft_v1',{p_action:'save',
    p_data:{campaign_id:campaignId,publication_id:publicationId,request_id:requestId,revision,draft}});
   if(result?.revision!==revision+1)throw Error('DRAFT_NOT_CONFIRMED');
   return {publicationId,revision:result.revision};
  },
  async copy(principal,{campaignId,requestId,channel,confirmed,revisions}){
   if(![campaignId,requestId].every(uuid)||!['app','whatsapp'].includes(channel)||confirmed!==true||
    !revisions||typeof revisions!=='object'||Array.isArray(revisions))throw Error('INVALID_DRAFT');
   const entries=Object.entries(revisions);
   if(!entries.length||entries.length>60||entries.some(([id,revision])=>!uuid(id)||!Number.isSafeInteger(revision)||revision<1))
    throw Error('INVALID_DRAFT');
   const result=await call(principal,'neo_connect_ai_copy_rich_v1',{p_data:{
    campaign_id:campaignId,request_id:requestId,channel,confirmed,revisions
   }});
   const target=channel==='app'?'whatsapp':'app';
   if(!uuid(result?.campaign_id)||result.channel!==target)throw Error('DRAFT_NOT_CONFIRMED');
   return {campaignId:result.campaign_id,channel:target,reused:result.reused===true};
  }
 };
}
