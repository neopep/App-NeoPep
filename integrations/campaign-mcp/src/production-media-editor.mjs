// Native Production draft writer integration. Never schedule or dispatch.
import {prepareProductionRichDraft,createProductionJpegWriter,prepareProductionMediaEdit} from './production-rich-draft.mjs';
import {reviewGeneralCaptions} from './draft-plan.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const shape=(v,keys,required=keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k))||required.some(k=>!Object.hasOwn(v,k)))throw Error('INVALID_DRAFT');};
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&uuid(p.id)&&uuid(p.ownerId)&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
export function createProductionMediaEditor({runtime,sessionFor,publishableKey,request=fetch,productionOriginals=false}={}){
 if(!runtime||typeof runtime.authorizeCurrent!=='function'||typeof runtime.transfer?.resolve!=='function')return undefined;
 const writer=createProductionJpegWriter({enabled:true,publishableKey,sessionFor,request,productionOriginals});
 const gate=async p=>{if(!valid(p)||await runtime.authorizeCurrent(p)!==true)throw Error('FORBIDDEN');};
 async function rpc(p,name,args){
  await gate(p);
  if(!['neo_campaign_central_v1','neo_campaign_editor_v1','neo_library'].includes(name)||
    name==='neo_campaign_central_v1'&&!['get','connect_ai_load'].includes(args.p_action)||
    name==='neo_campaign_editor_v1'&&args.p_action!=='catalog'||
    name==='neo_library'&&args.p_action!=='get')throw Error('FORBIDDEN');
  const token=await sessionFor(p.id,p.ownerId);if(!token)throw Error('AUTH_REQUIRED');
  const res=await request('https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!res.ok)throw Error('NOT_FOUND_OR_FORBIDDEN');
  return res.json();
 }
 async function load(p,input){
  const detail=await rpc(p,'neo_campaign_central_v1',{p_action:'get',p_data:{campaign_id:input.campaignId}});
  if(detail?.campaign_id!==input.campaignId||!Object.hasOwn(detail,'deleted_at')||detail.deleted_at||detail.archived_at||detail.paused_at||!Array.isArray(detail.publications))throw Error('DRAFT_LOCKED');
  const rows=detail.publications.filter(x=>x.id===input.publicationId);
  if(rows.length!==1)throw Error('DRAFT_LOCKED');
  const row=rows[0];
  if(row.deleted_at||row.legacy_dispatch||!Array.isArray(row.batches)||row.batches.length||row.revision!==input.revision)throw Error('REVISION_CONFLICT');
  const loaded=await rpc(p,'neo_campaign_central_v1',{p_action:'connect_ai_load',p_data:{campaign_id:input.campaignId,publication_id:input.publicationId}});
  if(loaded?.revision!==input.revision||loaded.channel!=='whatsapp'||loaded.productRemote||loaded.editor_id!==(row.editor_id??row.id)||!Array.isArray(loaded.draft?.blocks))throw Error('DRAFT_LOCKED');
  return {ownerId:p.ownerId,channel:'whatsapp',campaignId:input.campaignId,publicationId:input.publicationId,revision:input.revision,status:'draft',draft:loaded.draft};
 }
 function ids(input){if(![input.campaignId,input.publicationId,input.requestId].every(uuid))throw Error('INVALID_DRAFT');}
 async function save(p,op,tickets){
  reviewGeneralCaptions(op.p_data.draft.blocks);
  await gate(p);
  const result=await writer(p,op,tickets);
  return {publicationId:op.p_data.publication_id,revision:result.revision,status:'draft_saved_or_reused'};
 }
 return {
  async create(p,input){
   await gate(p);shape(input,['channel','campaignId','publicationId','requestId','title','blocks']);ids(input);
   if(input.channel!=='whatsapp'||!Array.isArray(input.blocks)||!input.blocks.some(b=>b&&('mediaTicketId' in b||'reference' in b)))throw Error('INVALID_DRAFT');
   for(const b of input.blocks)if(b?.reference&&b.reference.type!=='document')throw Error('INVALID_DRAFT');
   const op=await prepareProductionRichDraft(p,input,{resolveMedia:(...a)=>runtime.transfer.resolve(...a),rpc:(...a)=>rpc(p,...a),productionOriginals});
   const tickets=new Map();
   input.blocks.forEach((b,i)=>{
    if(Object.hasOwn(b,'mediaTicketId'))tickets.set(b.id,b.mediaTicketId);
    if(b.reference)op.p_data.draft.blocks[i]={id:b.id,type:'document',ref:b.reference.id,text:b.text.trim(),reference_search:b.reference.search.trim()};
   });
   return save(p,op,tickets);
  },
  async append(p,input){
   await gate(p);shape(input,['campaignId','publicationId','requestId','revision','blocks']);ids(input);
   if(!Number.isSafeInteger(input.revision)||input.revision<1||!Array.isArray(input.blocks)||input.blocks.length<1||input.blocks.length>6)throw Error('INVALID_DRAFT');
   const current=await load(p,input),draft=structuredClone(current.draft),tickets=new Map(),used=new Set(draft.blocks.map(b=>b.id));
   if(draft.blocks.length+input.blocks.length>32)throw Error('INVALID_DRAFT');
   for(const b of input.blocks){
    shape(b,['id','mediaTicketId','text','albumId'],['id','mediaTicketId','text']);
    if(!uuid(b.id)||!uuid(b.mediaTicketId)||used.has(b.id)||[...tickets.values()].includes(b.mediaTicketId)||typeof b.text!=='string'||b.text.length>1000||b.albumId!==undefined&&(!uuid(b.albumId)||b.id!==b.mediaTicketId||draft.blocks.some(x=>x.album_id===b.albumId&&!tickets.has(x.id))))throw Error('INVALID_DRAFT');
    const target={channel:'whatsapp',campaignId:input.campaignId,publicationId:input.publicationId,blockId:b.id,revision:input.revision};
    const receipt=await runtime.transfer.resolve(p,b.mediaTicketId,target);
    if(!receipt||receipt.state!=='stored_and_validated'||!['image','file'].includes(receipt.blockType)||receipt.blockType==='file'&&(!productionOriginals||b.albumId))throw Error('MEDIA_NOT_VERIFIED');
    const block={id:b.id,type:receipt.blockType,text:b.text,media_path:receipt.path,layout:b.text.trim()?'caption':'separate'};
    if(receipt.blockType==='file')block.name=receipt.name;
    if(b.albumId)block.album_id=b.albumId;
    draft.blocks.push(block);used.add(b.id);tickets.set(b.id,b.mediaTicketId);
   }
   const albums=new Map();
   draft.blocks.forEach((b,i)=>{if(!b.album_id)return;const a=albums.get(b.album_id)||[];if(b.type!=='image'||a.length&&a.at(-1)!==i-1)throw Error('INVALID_DRAFT');a.push(i);albums.set(b.album_id,a);});
   if([...albums.values()].some(a=>a.length<2||a.length>4))throw Error('INVALID_DRAFT');
   return save(p,{p_action:'save',p_data:{campaign_id:input.campaignId,publication_id:input.publicationId,request_id:input.requestId,revision:input.revision,draft}},tickets);
  },
  async edit(p,input){
   await gate(p);shape(input,['campaignId','publicationId','requestId','revision','mediaCaption','albumEdit','composition'],['campaignId','publicationId','requestId','revision']);ids(input);
   const current=await load(p,input);
   return save(p,prepareProductionMediaEdit({...input,current}),new Map());
  }
 };
}
