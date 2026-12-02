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
 async function persist(principal,action,{campaignId,publicationId,requestId,revision,draft}){
  if(![campaignId,publicationId,requestId].every(uuid)||!Number.isSafeInteger(revision)||revision<0||
   !Array.isArray(draft?.blocks)||!draft.blocks.length||draft.blocks.length>32)throw Error('INVALID_DRAFT');
  const result=await call(principal,'neo_connect_ai_app_rich_draft_v1',{p_action:action,
   p_data:{campaign_id:campaignId,publication_id:publicationId,request_id:requestId,revision,draft}});
  if(result?.revision!==revision+1)throw Error('DRAFT_NOT_CONFIRMED');
  return {publicationId,revision:result.revision};
 }
 return {
  save:(principal,input)=>persist(principal,'save',input),
  configure:(principal,input)=>persist(principal,'configure',input),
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

// Intended for an owner-checked snapshot from the native reader.
export function reviewProductionRichCopy(channel,publications){
 if(!['app','whatsapp'].includes(channel)||!Array.isArray(publications)||publications.length<1||publications.length>60)
  throw Error('INVALID_DRAFT');
 const compatible=new Set(['text','link','image','file','document','product']);
 const markers=/^(01432001|01432002)-/;
 const seen=new Set();
 const results=publications.map(({publicationId,revision,draft}={})=>{
  if(!uuid(publicationId)||seen.has(publicationId)||!Number.isSafeInteger(revision)||revision<1||!Array.isArray(draft?.blocks))
   throw Error('INVALID_DRAFT');
  seen.add(publicationId);
  const issues=[];
  if(draft.groups?.length||draft.planned_local||draft.audience!=='all'||Object.hasOwn(draft,'app_settings'))
   issues.push({reason:'channel_configuration'});
  if(!draft.blocks.length||draft.blocks.length>32)issues.push({reason:'block_limit'});
  for(const [index,block] of draft.blocks.entries()){
   let reason;
   if(!block)reason='unsupported_block';
   else if(Object.hasOwn(block,'album_id'))reason='native_album_not_verified';
   else if(markers.test(block.id??''))reason='attached_caption_not_verified';
   else if(block.type==='product_draft')reason='commercial_gallery_not_verified';
   else if(block.type==='document'&&Object.hasOwn(block,'media_path'))reason='library_cover_retention_not_verified';
   else if(!compatible.has(block.type))reason='unsupported_block';
   if(reason)issues.push({position:index+1,reason});
  }
  return {publicationId,revision,issues};
 });
 return {channel:channel==='app'?'whatsapp':'app',
  state:results.every(item=>!item.issues.length)?'requires_native_asset_validation':'incompatible',publications:results};
}
