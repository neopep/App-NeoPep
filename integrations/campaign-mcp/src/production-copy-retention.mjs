// Candidate coordinator. The native adapter must atomically reserve destination
// IDs and finalize only from its locked, owner-bound reservation.
import {reviewGeneralCaptions,validateComposition} from './draft-plan.mjs';

export function adaptRichCopyBlocks(blocks, {sequentialAlbum=false, foldCaptions=false}={}){
 validateComposition(blocks);
 const captions=reviewGeneralCaptions(blocks);
 const attached=captions.filter(caption=>caption.mode!=='separate');
 if(attached.length&&!foldCaptions)throw Error('COPY_CAPTION_APPROVAL_REQUIRED');
 if(blocks.some(block=>block.album_id)&&!sequentialAlbum)throw Error('COPY_ALBUM_APPROVAL_REQUIRED');
 if(blocks.some(block=>block.type==='product_draft'||block.type==='document'&&block.media_path))
  throw Error('COPY_NATIVE_REFERENCE_UNAVAILABLE');
 const remove=new Set(attached.map(caption=>caption.id));
 const updates=new Map(attached.map(caption=>[caption.targetId,caption]));
 return blocks.filter(block=>!remove.has(block.id)).map(block=>{
  const copy=structuredClone(block);
  if(sequentialAlbum)delete copy.album_id;
  const caption=updates.get(block.id);
  if(caption){
   if(block.type!=='image'||caption.photo!==null)throw Error('COPY_NATIVE_REFERENCE_UNAVAILABLE');
   copy.text=caption.text;
   copy.layout='caption';
  }
  return copy;
 });
}

export function createProductionRetainedCopy({enabled=false,authorizeCurrent,reserve,finalize,transfer}={}){
 if(enabled!==true)return undefined;
 if([authorizeCurrent,reserve,finalize,transfer?.copyBoundMedia].some(value=>typeof value!=='function'))
  throw Error('INVALID_CONFIGURATION');
 const required=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts'];
 return async (principal,request)=>{
  const allowed=async()=>principal?.environment==='production'&&principal.campaignAdmin===true&&!principal.revoked&&
   required.every(scope=>principal.scopes?.includes(scope))&&await authorizeCurrent(principal)===true;
  if(!await allowed())throw Error('FORBIDDEN');
  // Reserve must compare the approval fingerprint, revisions and requested
  // adaptations before returning an immutable, durable plan.
  const reservation=await reserve(principal,request);
  if(reservation?.ownerId!==principal.ownerId||reservation.connectionId!==principal.id||
   reservation.requestId!==request.requestId||reservation.fingerprint!==request.fingerprint)
   throw Error('COPY_RESERVATION_MISMATCH');
  if(reservation.result)return reservation.result;
  if(!Array.isArray(reservation.media)||reservation.media.length>1920)throw Error('COPY_RESERVATION_MISMATCH');
  const ids=new Set();
  const receipts=[];
  for(const {sourceTicketId,source,destination} of reservation.media){
   if(!destination?.requestId||ids.has(destination.requestId)||source?.channel===destination.channel)throw Error('COPY_RESERVATION_MISMATCH');
   ids.add(destination.requestId);
   if(!await allowed())throw Error('FORBIDDEN');
   const result=await transfer.copyBoundMedia(principal,sourceTicketId,source,destination);
   receipts.push({ticketId:destination.requestId,version:result.storageVersion,sha256:result.sha256});
  }
  if(!await allowed())throw Error('FORBIDDEN');
  // Finalize rechecks revisions and ticket bindings in one transaction and
  // saves inactive native drafts. Failed attempts intentionally keep tickets
  // for replay; orphan collection must consult the native reservation state.
  return finalize(principal,{requestId:request.requestId,fingerprint:request.fingerprint,receipts});
 };
}
