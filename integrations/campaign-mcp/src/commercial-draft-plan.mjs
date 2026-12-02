import {reviewGeneralCaptions} from './draft-plan.mjs';

const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const shape=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('INVALID_DRAFT');};
// Native catalog data only. The caller must revalidate inside the authorized
// save/preview contract before any publication or scheduling.
export function prepareCommercialGallery({draft,ownerId,selection,product,now=Date.now(),catalogLimit=12}){
 const {blockId,productId,photos,generalCaption}=selection??{};
 if(!uuid(ownerId)||!uuid(blockId)||!uuid(productId)||!Array.isArray(photos)||photos.length<1||photos.length>12||
  !Array.isArray(draft?.blocks))throw Error('INVALID_DRAFT');
 if(product?.id!==productId||!Array.isArray(product.gallery))throw Error('REFERENCE_UNAVAILABLE');
 const found=draft.blocks.find(b=>b.id===blockId);
 if(found&&(found.type!=='product_draft'||found.ref!==productId||!Array.isArray(found.product_media)))
  throw Error('INVALID_DRAFT');
 const offer=product.offer;
 if(offer&&(!Number.isSafeInteger(offer.price_cents)||offer.price_cents<1||
  !Number.isSafeInteger(product.price_cents)||offer.original_price_cents!==product.price_cents||
  offer.price_cents>=product.price_cents||offer.valid_until!=null&&!(Date.parse(offer.valid_until)>now)))
  throw Error('REFERENCE_UNAVAILABLE');
 const used=new Set();
 const product_media=photos.map(photo=>{
  shape(photo,['index','existingIndex','caption']);
  const useArt=Object.hasOwn(photo,'existingIndex');
  const index=useArt?photo.existingIndex:photo.index;
  if(!Number.isInteger(index)||index<0||index>=(useArt?12:catalogLimit)||useArt&&Object.hasOwn(photo,'index'))
   throw Error('INVALID_DRAFT');
  const art=useArt?found?.product_media?.[index]:null;
  const path=useArt?art?.path:product.gallery[index];
  if(typeof path!=='string'||!path||used.has(path))throw Error('INVALID_DRAFT');
  if(useArt&&(art.source!=='custom'||!uuid(art.id)||path!==ownerId+'/'+art.id+'.jpg'||
   art.wa_copy_ready!==true))throw Error('MEDIA_NOT_VERIFIED');
  const snapshot=art?.offer_snapshot;
  if(snapshot&&(!offer||snapshot.price_cents!==offer.price_cents||
   snapshot.original_price_cents!==offer.original_price_cents||
   (snapshot.valid_until??null)!==(offer.valid_until??null)))throw Error('REFERENCE_UNAVAILABLE');
  const caption=Object.hasOwn(photo,'caption')?photo.caption:art?.caption??'';
  if(typeof caption!=='string'||caption.trim().length>1000||
   /(https?:\/\/|www\.|\/storage\/v1\/|[?&](token|signature|apikey)=)/i.test(caption))
   throw Error('INVALID_DRAFT');
  used.add(path);
  return {...(art||{source:'gallery',path}),caption:caption.trim()};
 });
 const block={...found,id:blockId,type:'product_draft',product_version:1,ref:productId,text:found?.text??'',product_media,album_native:true};
 const blocks=found?draft.blocks.map(b=>b.id===blockId?block:b):[...draft.blocks,block];
 if(generalCaption!==undefined){
  shape(generalCaption,['id','text']);
  const {id,text}=generalCaption;
  if(!uuid(id)||!/^(01432001|01432002|01421000)-/.test(id)||typeof text!=='string'||
   !text.trim()||text.trim().length>1000)throw Error('INVALID_CAPTION');
  const index=blocks.indexOf(block)+1;
  const next=blocks[index];
  const replace=next?.type==='text'&&/^(01432001|01432002|01421000)-/.test(next.id);
  if(blocks.some((b,i)=>b.id===id&&(!replace||i!==index)))throw Error('INVALID_CAPTION');
  blocks.splice(index,replace?1:0,{id,type:'text',text:text.trim()});
 }
 if(blocks.length>32||blocks.some(b=>!['text','link','image','file','product_draft'].includes(b.type)))
  throw Error('INVALID_DRAFT');
 reviewGeneralCaptions(blocks);
 return {...draft,blocks};
}

export async function prepareProductionCommercialDraft(principal,current,selection,rpc){
 if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
  !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope)))throw Error('FORBIDDEN');
 if(current?.channel!=='whatsapp'||current.ownerId!==principal.ownerId||current.status!=='draft'||
  !Number.isSafeInteger(current.revision)||current.revision<1||!uuid(selection?.productId)||typeof rpc!=='function')
  throw Error('INVALID_DRAFT');
 const product=await rpc('neo_campaign_product_draft_v1',{p_action:'get',p_data:{id:selection.productId}});
 return prepareCommercialGallery({draft:current.draft,ownerId:principal.ownerId,selection,product,catalogLimit:6});
}

// Internal Production adapter. It only invokes draft save and the native
// preview. The caller supplies a fresh authorization check for the connection.
export function createProductionCommercialWriter({enabled=false,rpcFor,authorizeCurrent}={}){
 if(!enabled)return undefined;
 if(typeof rpcFor!=='function'||typeof authorizeCurrent!=='function')throw Error('INVALID_CONFIGURATION');
 return async(principal,{campaignId,publicationId,requestId,revision,selection}={})=>{
  if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
   !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope))||
   await authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  if(![campaignId,publicationId,requestId].every(uuid)||!Number.isSafeInteger(revision)||revision<1)
   throw Error('INVALID_DRAFT');
  const rpc=await rpcFor(principal);
  const central=(p_action,p_data)=>rpc('neo_campaign_central_v1',{p_action,p_data});
  const locator={campaign_id:campaignId,publication_id:publicationId};
  const campaign=await central('get',{campaign_id:campaignId});
  if(campaign?.campaign_id!==campaignId||!Object.hasOwn(campaign,'deleted_at')||campaign.deleted_at||
   campaign.archived_at||campaign.paused_at||!Array.isArray(campaign.publications))throw Error('DRAFT_LOCKED');
  const entry=campaign.publications.find(row=>row.id===publicationId&&!row.deleted_at);
  if(!entry||!Array.isArray(entry.batches)||entry.batches.length||entry.legacy_dispatch)throw Error('DRAFT_LOCKED');
  const saved=await central('load',locator);
  if(entry.revision!==revision||saved?.revision!==revision||saved.channel!=='whatsapp'||
   saved.editor_id!==(entry.editor_id??entry.id))throw Error('REVISION_CONFLICT');
  const current={channel:'whatsapp',ownerId:principal.ownerId,revision,status:'draft',draft:saved.draft};
  const draft=await prepareProductionCommercialDraft(principal,current,selection,rpc);
  if(await authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  const receipt=await central('product_save',{...locator,channel:'whatsapp',editor_id:saved.editor_id,
   request_id:requestId,revision,draft});
  if(receipt?.revision!==revision+1)throw Error('DRAFT_NOT_CONFIRMED');
  // Preview is a distinct read after the native mutation. A preview outage
  // must not turn a confirmed write into an invitation to repeat the save.
  let preview='unavailable';
  try{
   if(await authorizeCurrent(principal)===true){
    const result=await central('product_preview',{...locator,revision:receipt.revision,scheduled:false});
    if(result?.preview_valid===true)preview='available';
   }
  }catch{}
  return {revision:receipt.revision,preview};
 };
}
