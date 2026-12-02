// Integration seam for the independently reviewed Production Worker.
// The caller owns OAuth, guide receipts, binary routes and the existing tool catalog.
import {
 prepareProductionRichDraft,prepareProductionMediaEdit,productionLibrarySelector
} from './production-rich-draft.mjs';

export function createProductionMediaOperations({enabled=false,productionOriginals=false,authorizeCurrent,
 resolveMedia,loadDraft,rpcFor,writeMedia,writeCommercial}={}){
 if(!enabled)return undefined;
 if([authorizeCurrent,resolveMedia,loadDraft,rpcFor,writeMedia,writeCommercial].some(fn=>typeof fn!=='function'))
  throw Error('INVALID_CONFIGURATION');
 async function authorize(principal){
  if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
   !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope))||
   await authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
 }
 return {
  async create(principal,input){
   await authorize(principal);
   const rpc=await rpcFor(principal);
   const operation=await prepareProductionRichDraft(principal,input,{resolveMedia,rpc,productionOriginals});
   const tickets=new Map();
   for(const [index,block] of input.blocks.entries()){
    if(Object.hasOwn(block,'mediaTicketId'))tickets.set(block.id,block.mediaTicketId);
    if(block.reference){
     operation.p_data.draft.blocks[index]=productionLibrarySelector({
      ...block.reference,blockId:block.id,caption:block.text
     });
    }
   }
   await authorize(principal);
   return writeMedia(principal,operation,tickets);
  },
  async edit(principal,input){
   await authorize(principal);
   const current=await loadDraft(principal,{campaignId:input.campaignId,publicationId:input.publicationId});
   if(current?.ownerId!==principal.ownerId)throw Error('FORBIDDEN');
   const operation=prepareProductionMediaEdit({...input,current});
   await authorize(principal);
   return writeMedia(principal,operation,new Map());
  },
  async commercial(principal,input){
   await authorize(principal);
   return writeCommercial(principal,input);
  }
 };
}
