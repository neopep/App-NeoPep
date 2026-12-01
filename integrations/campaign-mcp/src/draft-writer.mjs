import {destinationSelector} from './destination-catalog.mjs';
import {reviewEditorialReferences} from './editorial-reference-plan.mjs';
import {reviewAppSettings} from './app-settings-plan.mjs';
import {prepareStagedDraftAddition} from './staged-draft-media.mjs';
import {testProfile} from './environments.mjs';
import {prepareDraftCreation,prepareDraftAddition,prepareDraftTextEdit,prepareMediaCaptionEdit,prepareAlbumDraftEdit,prepareCompositionEdit,reviewGeneralCaptions} from './draft-plan.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const actions=new Set(['create','app_create','get','app_get','load','app_load','save','app_save','product_save']);
const known=new Set(['INVALID_DRAFT','FORBIDDEN','AUTH_REQUIRED','NOT_FOUND_OR_FORBIDDEN','REVISION_CONFLICT','DRAFT_LOCKED','REQUEST_CONFLICT','UPSTREAM_UNAVAILABLE','MEDIA_NOT_VERIFIED','INVALID_CAPTION','INVALID_ALBUM','INVALID_APP_SETTINGS','REFERENCE_UNAVAILABLE','DESTINATION_UNAVAILABLE']);
const shape=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('INVALID_DRAFT');};
export function createDraftWriter({publishableKey,sessionFor,request=fetch,profile=testProfile,enabled=false,resolveMedia}){
 if(profile.name!=='test'||profile.project!==testProfile.project||profile.supabaseOrigin!==testProfile.supabaseOrigin)throw Error('TEST_ONLY');
 if(!publishableKey||typeof sessionFor!=='function')throw Error('INVALID_CONFIGURATION');
 return async(principal,operation,input={})=>{
  if(!enabled||principal?.environment!=='test'||principal.campaignAdmin!==true||!principal.scopes?.includes('campaigns:drafts')||!principal.scopes?.includes('campaigns:read')||!uuid(principal.ownerId))throw Error('FORBIDDEN');
  if(!['create_campaign_draft','add_publications','update_publications'].includes(operation)||!['app','whatsapp'].includes(input.channel))throw Error('INVALID_DRAFT');
  const {channel,campaignId}=input;
  shape(input,operation==='create_campaign_draft'?['channel','title','requestId']:['channel','campaignId','items']);
  if(operation!=='create_campaign_draft'&&(!uuid(campaignId)||!Array.isArray(input.items)||!input.items.length||input.items.length>6))throw Error('INVALID_DRAFT');
  const token=await sessionFor(principal.id,principal.ownerId);
  if(!token)throw Error('AUTH_REQUIRED');
  const headers={apikey:publishableKey,Authorization:'Bearer '+token};
  const identity=await request(profile.supabaseOrigin+'/auth/v1/user',{headers,redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!identity.ok||(await identity.json()).id!==principal.ownerId)throw Error('FORBIDDEN');
  const prefix=channel==='app'?'app_':'';
  const rpc=async(p_action,p_data)=>{
   if(!actions.has(p_action))throw Error('FORBIDDEN');
   const res=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_central_v1',{method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),body:JSON.stringify({p_action,p_data})});
   if(!res.ok){
    const code=(await res.json().catch(()=>({}))).code;
    if(res.status===403||res.status===404||code==='42501')throw Error('NOT_FOUND_OR_FORBIDDEN');
    if(code==='40001')throw Error('REVISION_CONFLICT');
    if(code==='23505')throw Error('REQUEST_CONFLICT');
    if(code==='55000')throw Error('DRAFT_LOCKED');
    if(code==='22023')throw Error('INVALID_DRAFT');
    throw Error('UPSTREAM_UNAVAILABLE');
   }
   return res.json();
  };
  if(operation==='create_campaign_draft'){
   const op=prepareDraftCreation(input),created=await rpc(op.p_action,op.p_data);
   if(!uuid(created?.campaign_id))throw Error('UPSTREAM_UNAVAILABLE');
   const detail=await rpc(prefix+'get',{campaign_id:created.campaign_id});
   if(detail?.campaign_id!==created.campaign_id||!Object.hasOwn(detail,'deleted_at')||detail.deleted_at||detail.title!==op.p_data.title)throw Error('REQUEST_CONFLICT');
   return {campaignId:created.campaign_id,channel,status:'draft_created_or_reused'};
  }
  const ids=new Set(),requests=new Set();
  const prepared=input.items.map(item=>{
   shape(item,operation==='add_publications'?['publicationId','requestId','title','blocks','plannedLocal']:['publicationId','requestId','revision','edits','mediaCaption','albumEdit','composition','appSettings','destinations','productGallery']);
   if(!uuid(item.publicationId)||!uuid(item.requestId)||ids.has(item.publicationId)||requests.has(item.requestId))throw Error('INVALID_DRAFT');
   ids.add(item.publicationId);requests.add(item.requestId);
   if(operation==='add_publications'){
    if(Array.isArray(item.blocks)&&item.blocks.some(b=>b&&Object.hasOwn(b,'mediaTicketId'))){
     if(typeof resolveMedia!=='function')throw Error('INVALID_DRAFT');
     return {item,staged:true};
    }
    return {item,op:prepareDraftAddition({channel,campaignId,...item,ownerId:principal.ownerId})};
   }
   if(!Number.isSafeInteger(item.revision)||item.revision<1)throw Error('INVALID_DRAFT');
   if(Object.hasOwn(item,'productGallery')){
    if(channel!=='whatsapp'||['edits','albumEdit','mediaCaption','composition','appSettings','destinations'].some(key=>Object.hasOwn(item,key)))throw Error('INVALID_DRAFT');
    shape(item.productGallery,['blockId','productId','photos','generalCaption']);
    const {blockId,productId,photos}=item.productGallery;
    if(!uuid(blockId)||!uuid(productId)||!Array.isArray(photos)||!photos.length||photos.length>12)
     throw Error('INVALID_DRAFT');
   }else if(Object.hasOwn(item,'destinations')){
    if(channel!=='whatsapp'||['edits','albumEdit','mediaCaption','composition','appSettings'].some(key=>Object.hasOwn(item,key))||
     !Array.isArray(item.destinations)||item.destinations.length>30||new Set(item.destinations).size!==item.destinations.length||
     item.destinations.some(value=>typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value)))throw Error('INVALID_DRAFT');
   }else if(Object.hasOwn(item,'appSettings')){
    if(channel!=='app'||['edits','albumEdit','mediaCaption','composition'].some(key=>Object.hasOwn(item,key)))throw Error('INVALID_DRAFT');
    shape(item.appSettings,['audience','targets','priority','frequency_hours','max_views','weekdays','opens_at','closes_at','ends_local']);
   }else if(Object.hasOwn(item,'composition')){
    shape(item.composition,['orderedIds','textBlocks','references']);
    if(['edits','albumEdit','mediaCaption'].some(key=>Object.hasOwn(item,key)))throw Error('INVALID_DRAFT');
   }else if(Object.hasOwn(item,'albumEdit')){
    if(channel!=='whatsapp'||Object.hasOwn(item,'edits')||Object.hasOwn(item,'mediaCaption'))throw Error('INVALID_DRAFT');
    shape(item.albumEdit,['albumId','items']);
   }else if(Object.hasOwn(item,'mediaCaption')){
    if(channel!=='whatsapp'||Object.hasOwn(item,'edits'))throw Error('INVALID_DRAFT');
    shape(item.mediaCaption,['blockId','mode','text','separateBlockId']);
   }else if(!Array.isArray(item.edits)||!item.edits.length||item.edits.length>6)throw Error('INVALID_DRAFT');
   return {item};
  });
  const detail=await rpc(prefix+'get',{campaign_id:campaignId});
  if(detail?.campaign_id!==campaignId||!Array.isArray(detail.publications)||detail.archived_at||!Object.hasOwn(detail,'deleted_at')||detail.deleted_at)throw Error('DRAFT_LOCKED');
  const results=[];
  for(const {item,op:preparedOp,staged} of prepared){
   try{
    let op=staged?await prepareStagedDraftAddition(principal,{channel,campaignId,...item},resolveMedia):preparedOp;
    if(operation==='update_publications'){
     const current=detail.publications.find(row=>row.id===item.publicationId&&!row.deleted_at);
     if(!current||current.legacy_dispatch||!Array.isArray(current.batches)||current.batches.length)throw Error('DRAFT_LOCKED');
     if(current.revision!==item.revision)throw Error('REVISION_CONFLICT');
     const loaded=await rpc(prefix+'load',{campaign_id:campaignId,publication_id:item.publicationId});
     if(loaded?.revision!==item.revision||loaded.channel!==channel||loaded.editor_id!==(current.editor_id??current.id))throw Error('REVISION_CONFLICT');
     const currentDraft={channel,campaignId,publicationId:item.publicationId,revision:loaded.revision,status:'draft',draft:loaded.draft};
     if(Object.hasOwn(item,'productGallery')){
      const {blockId,productId,photos,generalCaption}=item.productGallery;
      if(!Array.isArray(loaded.draft?.blocks))throw Error('INVALID_DRAFT');
      const found=loaded.draft.blocks.find(b=>b.id===blockId);
      if(found&&(found.type!=='product_draft'||found.ref!==productId||!Array.isArray(found.product_media)))
       throw Error('INVALID_DRAFT');
      const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_product_draft_v1',{
       method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),
       body:JSON.stringify({p_action:'get',p_data:{id:productId}})
      });
      if(!response.ok)throw Error('REFERENCE_UNAVAILABLE');
      const product=await response.json();
      if(product?.id!==productId||!Array.isArray(product.gallery))throw Error('REFERENCE_UNAVAILABLE');
      const offer=product.offer;
      if(offer&&(!Number.isSafeInteger(offer.price_cents)||offer.price_cents<1||
       !Number.isSafeInteger(product.price_cents)||offer.original_price_cents!==product.price_cents||
       offer.price_cents>=product.price_cents||offer.valid_until!=null&&!(Date.parse(offer.valid_until)>Date.now())))
       throw Error('REFERENCE_UNAVAILABLE');
      const used=new Set();
      const product_media=photos.map(photo=>{
       shape(photo,['index','existingIndex','caption']);
       const useArt=Object.hasOwn(photo,'existingIndex');
       const index=useArt?photo.existingIndex:photo.index;
       if(!Number.isInteger(index)||index<0||index>11||useArt&&Object.hasOwn(photo,'index'))
        throw Error('INVALID_DRAFT');
       const art=useArt?found?.product_media?.[index]:null;
       const path=useArt?art?.path:product.gallery[index];
       if(typeof path!=='string'||!path||used.has(path))throw Error('INVALID_DRAFT');
       if(useArt&&(art.source!=='custom'||!uuid(art.id)||path!==principal.ownerId+'/'+art.id+'.jpg'||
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
      const blocks=found?loaded.draft.blocks.map(b=>b.id===blockId?block:b):[...loaded.draft.blocks,block];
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
      op={p_action:'product_save',p_data:{channel,editor_id:loaded.editor_id,campaign_id:campaignId,
       publication_id:item.publicationId,request_id:item.requestId,revision:item.revision,draft:{...loaded.draft,blocks}}};
     }else if(Object.hasOwn(item,'destinations')){
      const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_wa_sync',{
       method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),
       body:JSON.stringify({p_action:'catalog',p_id:null,p_data:{}})
      });
      if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
      const rows=await response.json();
      if(!Array.isArray(rows))throw Error('UPSTREAM_UNAVAILABLE');
      const available=new Map(await Promise.all(rows.filter(row=>row?.state==='eligible'&&typeof row.id==='string'&&row.id)
       .map(async row=>[await destinationSelector(profile.name,principal.ownerId,row.id),row.id])));
      const groups=item.destinations.map(selector=>available.get(selector));
      if(groups.some(id=>!id)||new Set(groups.map(id=>id.split(':').at(-1))).size!==groups.length)
       throw Error('DESTINATION_UNAVAILABLE');
      op={p_action:'save',p_data:{campaign_id:campaignId,publication_id:item.publicationId,
       request_id:item.requestId,revision:item.revision,draft:{...loaded.draft,groups}}};
     }else if(Object.hasOwn(item,'appSettings')){
      const existing=loaded.draft?.app_settings;
      if(existing&&(existing.push_requested!==false||existing.popup_enabled!==true||
       !['all','plan','segment'].includes(existing.audience)||!Array.isArray(existing.targets)))throw Error('INVALID_APP_SETTINGS');
      const settings={popup_enabled:true,push_requested:false,priority:0,frequency_hours:24,max_views:1,
       weekdays:[0,1,2,3,4,5,6],opens_at:'00:00',closes_at:'24:00',ends_local:'',
       audience:loaded.draft?.audience==='all'?'all':'plan',
       targets:loaded.draft?.audience==='all'?[]:[loaded.draft?.audience],...existing,...item.appSettings};
      if(!settings.weekdays?.length||!Array.isArray(settings.targets)||settings.targets.length>20)throw Error('INVALID_APP_SETTINGS');
      if(Object.hasOwn(item.appSettings,'audience')!==Object.hasOwn(item.appSettings,'targets'))
       throw Error('INVALID_APP_SETTINGS');
      let allowedTargets=existing?.targets??settings.targets;
      if(Object.hasOwn(item.appSettings,'audience')){
       if(!['all','plan','segment','users'].includes(settings.audience))throw Error('INVALID_APP_SETTINGS');
       if(settings.audience==='all')allowedTargets=[];
       if(settings.audience==='segment')allowedTargets=['recent','established','community'];
       if(settings.audience==='users'){
        if(!settings.targets.length||new Set(settings.targets).size!==settings.targets.length||
         !settings.targets.every(target=>uuid(target)&&target===target.toLowerCase()))throw Error('INVALID_APP_SETTINGS');
        const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_test_admin_v1',{
         method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),
         body:JSON.stringify({p_action:'diagnostics',p_data:{users:settings.targets}})
        });
        if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
        const diagnostics=await response.json();
        if(diagnostics?.destinations!==settings.targets.length||!/^[a-f0-9]{32}$/.test(diagnostics.audience_key??''))
         throw Error('INVALID_APP_SETTINGS');
        allowedTargets=settings.targets;
       }
       if(settings.audience==='plan'){
        const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_app_report_014',{
         method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),
         body:JSON.stringify({p_action:'plans',p_data:{}})
        });
        if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
        const plans=await response.json();
        if(!Array.isArray(plans))throw Error('UPSTREAM_UNAVAILABLE');
        allowedTargets=plans.filter(code=>typeof code==='string'&&/^[a-z0-9_-]{1,40}$/.test(code));
       }
      }
      reviewAppSettings(settings,new Set(allowedTargets));
      op={p_action:'app_save',p_data:{campaign_id:campaignId,publication_id:item.publicationId,
       request_id:item.requestId,revision:item.revision,draft:{...loaded.draft,app_settings:settings}}};
     }else if(item.composition){
      const {references=[],...composition}=item.composition;
      if(!Array.isArray(references)||references.length>6)throw Error('INVALID_DRAFT');
      const resolved=new Map();
      for(const reference of references){
       shape(reference,['blockId','id','type','search','caption']);
       if(!uuid(reference.id)||!uuid(reference.blockId)||!['product','document'].includes(reference.type)||
        typeof reference.search!=='string'||!reference.search.trim()||reference.search.length>100||
        !Array.isArray(composition.orderedIds)||!composition.orderedIds.includes(reference.blockId)||
        (Array.isArray(composition.textBlocks)&&composition.textBlocks.some(block=>block?.id===reference.blockId))||
        loaded.draft?.blocks?.some(block=>block.id===reference.blockId)||resolved.has(reference.blockId))throw Error('INVALID_DRAFT');
       const caption=reference.caption??'';
       if(typeof caption!=='string'||caption.trim().length>1000||
        /\/storage\/v1\/|[?&](token|signature|apikey|x-amz-[^=]*)=/i.test(caption))throw Error('INVALID_CAPTION');
       let label;
       const [review]=await reviewEditorialReferences([reference],async ({type,id})=>{
        const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_editor_v1',{
         method:'POST',headers:{...headers,'Content-Type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(5000),
         body:JSON.stringify({p_action:'catalog',p_data:{kind:type,search:reference.search.trim()}})
        });
        if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
        const rows=await response.json();
        if(!Array.isArray(rows))throw Error('UPSTREAM_UNAVAILABLE');
        const row=rows.find(row=>row?.id===id&&typeof row.label==='string'&&row.label.trim());
        if(!row)return null;
        label=row.label.slice(0,200);
        return {id,type};
       });
       if(review.status!=='available')throw Error('REFERENCE_UNAVAILABLE');
       resolved.set(reference.blockId,{id:reference.blockId,type:reference.type,ref:reference.id,label,text:caption.trim()});
      }
      const current={...currentDraft,draft:{...loaded.draft,blocks:[...loaded.draft.blocks,...resolved.values()]}};
      const {draft}=prepareCompositionEdit({...composition,revision:item.revision,current});
      op={p_action:prefix+'save',p_data:{campaign_id:campaignId,publication_id:item.publicationId,
       request_id:item.requestId,revision:item.revision,draft}};
     }else op=item.albumEdit
      ?prepareAlbumDraftEdit({channel,campaignId,...item,current:currentDraft})
      :item.mediaCaption
      ?prepareMediaCaptionEdit({channel,campaignId,...item,...item.mediaCaption,current:currentDraft})
      :prepareDraftTextEdit({channel,campaignId,...item,current:currentDraft});
    }
    const saved=await rpc(op.p_action,op.p_data);
    if(!Number.isSafeInteger(saved?.revision)||saved.revision!==op.p_data.revision+1)throw Error('UPSTREAM_UNAVAILABLE');
    results.push({publicationId:item.publicationId,status:'draft_saved_or_reused',revision:saved.revision});
   }catch(e){results.push({publicationId:item.publicationId,status:'not_confirmed',error:known.has(e.message)?e.message:'UPSTREAM_UNAVAILABLE'});}
  }
  return {campaignId,channel,results};
 };
}
