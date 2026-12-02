// Prepares the existing native draft format. The reviewed server writer must
// enforce the same revision, ownership and ticket bindings when saving.
import {prepareAlbumDraftEdit,prepareCompositionEdit,prepareMediaCaptionEdit,reviewGeneralCaptions} from './draft-plan.mjs';
import {bindReferenceAddition,splitReferenceAddition,validateReference} from './draft-reference-blocks.mjs';
import {prepareStagedDraftAddition} from './staged-draft-media.mjs';
import {productionProfile} from './environments.mjs';

export async function prepareProductionRichDraft(principal,input,{resolveMedia,rpc,productionOriginals=false}){
 if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
  !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope)))
  throw Error('FORBIDDEN');
 const {input:canonical,references}=splitReferenceAddition(input);
 const operation=await prepareStagedDraftAddition(principal,canonical,resolveMedia,'production',productionOriginals);
 const full=references.length?await bindReferenceAddition(operation,references,rpc):operation;
 reviewGeneralCaptions(full.p_data.draft.blocks);
 return full;
}

// current is the owner-checked native load, never a snapshot received from MCP.
export function prepareProductionMediaEdit({current,campaignId,publicationId,requestId,revision,...edit}){
 const keys=Object.keys(edit);
 if(keys.length!==1||!['mediaCaption','albumEdit','composition'].includes(keys[0])||
  current?.channel!=='whatsapp'||current.campaignId!==campaignId||current.publicationId!==publicationId||
  current.revision!==revision||current.status!=='draft')throw Error('INVALID_DRAFT');
 const context={channel:'whatsapp',current,campaignId,publicationId,requestId,revision};
 if(edit.mediaCaption)return prepareMediaCaptionEdit({...edit.mediaCaption,...context});
 if(edit.albumEdit)return prepareAlbumDraftEdit({...context,albumEdit:edit.albumEdit});
 if(!edit.composition||Object.keys(edit.composition).some(key=>!['orderedIds','textBlocks'].includes(key)))
  throw Error('INVALID_DRAFT');
 const {draft}=prepareCompositionEdit({...edit.composition,revision,current});
 return {p_action:'save',p_data:{campaign_id:campaignId,publication_id:publicationId,request_id:requestId,revision,draft}};
}

// Leave the catalog lookup to the authenticated SQL transaction and do
// not forward labels, file paths or download permissions from the client.
export function productionLibrarySelector(reference){
 const item=validateReference(reference);
 if(item.type!=='document')throw Error('INVALID_DRAFT');
 return {id:item.blockId,type:'document',ref:item.id,text:item.caption,reference_search:item.search};
}

// A fresh upload is serialized as a selector. Only the SQL writer may turn it
// into a private object path. Previously loaded blocks retain their native form.
export function productionJpegWriteArgs(principal,operation,ticketByBlock,productionOriginals=false){
 if(principal?.environment!=='production'||!(ticketByBlock instanceof Map)||
  operation?.p_action!=='save'||!Array.isArray(operation.p_data?.draft?.blocks))throw Error('INVALID_DRAFT');
 const blocks=operation.p_data.draft.blocks.map(block=>{
  if(!ticketByBlock.has(block.id))return block;
  if(block.type!=='image'&&!(productionOriginals&&block.type==='file'))throw Error('INVALID_DRAFT');
  const {id,type,text,album_id}=block;
  return {id,type,text,...(album_id?{album_id}:{}),ticket_id:ticketByBlock.get(id)};
 });
 return {p_connection_id:principal.id,p_data:{...operation.p_data,draft:{...operation.p_data.draft,blocks}}};
}

export function createProductionJpegWriter({enabled=false,publishableKey,sessionFor,request=fetch,productionOriginals=false}={}){
 if(!enabled)return undefined;
 if(typeof publishableKey!=='string'||!publishableKey||typeof sessionFor!=='function')throw Error('INVALID_CONFIGURATION');
 return async(principal,operation,ticketByBlock)=>{
  if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
   !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope)))
   throw Error('FORBIDDEN');
  const args=productionJpegWriteArgs(principal,operation,ticketByBlock,productionOriginals);
  const token=await sessionFor(principal.id,principal.ownerId);
  if(!token)throw Error('AUTH_REQUIRED');
  const headers={apikey:publishableKey,Authorization:'Bearer '+token};
  const identity=await request(productionProfile.supabaseOrigin+'/auth/v1/user',{
   headers,redirect:'manual',signal:AbortSignal.timeout(5000)
  });
  if(!identity.ok||(await identity.json()).id!==principal.ownerId)throw Error('FORBIDDEN');
  const response=await request(productionProfile.supabaseOrigin+'/rest/v1/rpc/neo_connect_ai_jpeg_draft_v1',{
   method:'POST',headers:{...headers,'Content-Type':'application/json'},
   body:JSON.stringify(args),redirect:'manual',signal:AbortSignal.timeout(5000)
  });
  if(!response.ok){
   const error=await response.json().catch(()=>null);
   if(error?.code==='40001')throw Error('REVISION_CONFLICT');
   if(error?.code==='42501')throw Error('FORBIDDEN');
   throw Error('DRAFT_NOT_CONFIRMED');
  }
  const receipt=await response.json();
  if(!Number.isSafeInteger(args.p_data.revision)||receipt?.revision!==args.p_data.revision+1)
   throw Error('DRAFT_NOT_CONFIRMED');
  return {revision:receipt.revision};
 };
}
