const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

// Pure preparation only. Do not enable a mutation before native ACL and revision tests.
export function prepareDraftCreation({channel,title,requestId}){
 const value=typeof title==='string'?title.trim():'';
 if(!['app','whatsapp'].includes(channel)||!value||value.length>120||
    typeof requestId!=='string'||!uuid.test(requestId))throw Error('INVALID_DRAFT');
 return {p_action:channel==='app'?'app_create':'create',p_data:{title:value,request_id:requestId}};
}

// The caller must load the authorized native draft and use a revision-checked write.
export function prepareDraftTextEdit({channel,campaignId,publicationId,requestId,revision,current,edits}){
 if(!['app','whatsapp'].includes(channel)||
  ![campaignId,publicationId,requestId].every(value=>typeof value==='string'&&uuid.test(value))||
  !Number.isSafeInteger(revision)||revision<0||current?.revision!==revision||
  current.campaignId!==campaignId||current.publicationId!==publicationId||current.channel!==channel||
  current.status!=='draft'||!Array.isArray(current.draft?.blocks)||
  !Array.isArray(edits)||edits.length<1||edits.length>6)throw Error('INVALID_DRAFT');
 const draft=structuredClone(current.draft);
 const edited=new Set();
 for(const edit of edits){
  if(!edit||typeof edit.id!=='string'||!uuid.test(edit.id)||edited.has(edit.id)||
   typeof edit.text!=='string'||!edit.text.trim()||edit.text.length>2000)throw Error('INVALID_DRAFT');
  const matches=draft.blocks.filter(block=>block.id===edit.id);
  if(matches.length!==1||matches[0].type!=='text')throw Error('INVALID_DRAFT');
  matches[0].text=edit.text;
  edited.add(edit.id);
 }
 return {p_action:channel==='app'?'app_save':'save',p_data:{
  campaign_id:campaignId,publication_id:publicationId,request_id:requestId,revision,draft
 }};
}

// Plans each edit independently for review. The returned operations are never dispatched here.
export function reviewDraftTextBatch(items){
 if(!Array.isArray(items)||!items.length||items.length>20)throw Error('INVALID_BATCH');
 const publications=new Set(),requests=new Set();
 return items.map((item,index)=>{
  try{
   const operation=prepareDraftTextEdit(item);
   const {publication_id,request_id}=operation.p_data;
   if(publications.has(publication_id)||requests.has(request_id))throw Error('DUPLICATE_DRAFT');
   publications.add(publication_id);
   requests.add(request_id);
   return {index,eligible:true,operation};
  }catch(error){
   return {index,eligible:false,reason:error.message==='DUPLICATE_DRAFT'?'DUPLICATE_DRAFT':'INVALID_DRAFT'};
  }
 });
}

// Preserve the editor's native editable marker. The renderer attaches it to
// the first photo and the native product renderer appends the canonical link.
export function prepareFirstPhotoCaption({channel,campaignId,publicationId,requestId,revision,current,targetId,markerId,text}){
 if(channel!=='whatsapp'||![campaignId,publicationId,requestId,targetId,markerId].every(id=>typeof id==='string'&&uuid.test(id))||
    !markerId.startsWith('01432001-')||!Number.isSafeInteger(revision)||revision<0||
    current?.revision!==revision||current.channel!==channel||current.status!=='draft'||
    current.campaignId!==campaignId||current.publicationId!==publicationId||
    !Array.isArray(current.draft?.blocks)||typeof text!=='string'||!text.trim())
  throw Error('INVALID_DRAFT');
 const draft=structuredClone(current.draft);
 const blocks=draft.blocks;
 const index=blocks.findIndex(block=>block.id===targetId);
 const target=blocks[index];
 if(!target||!['image','product_draft'].includes(target.type))throw Error('INVALID_DRAFT');
 let first=index,last=index;
 if(target.type==='image'){
  const same=block=>block?.type==='image'&&(block.album_id??null)===(target.album_id??null);
  while(first>0&&same(blocks[first-1]))first--;
  while(last+1<blocks.length&&same(blocks[last+1]))last++;
  if(index!==first)throw Error('INVALID_DRAFT');
 }else if(!target.product_media?.length||!uuid.test(current.editorId??''))throw Error('INVALID_DRAFT');
 const existing=blocks[last+1];
 const editing=existing?.type==='text'&&existing.id===markerId;
 if(!editing&&blocks.length>=32||blocks.some((block,i)=>block.id===markerId&&i!==last+1)||
    !editing&&existing?.type==='text'&&/^014(?:21000|32001|32002)-/.test(existing.id))
  throw Error('INVALID_DRAFT');
 if(!editing&&existing?.id===markerId)throw Error('INVALID_DRAFT');
 const individual=target.type==='image'?target.text:target.product_media[0].caption;
 const combined=[String(individual??'').trim(),text.trim()].filter(Boolean).join('\n\n');
 if(combined.length>1000||target.type==='product_draft'&&
    /(https?:\/\/|www\.|\/storage\/v1\/|[?&](token|signature|apikey)=)/i.test(combined))
  throw Error('INVALID_DRAFT');
 if(editing)existing.text=text.trim();
 else blocks.splice(last+1,0,{id:markerId,type:'text',text:text.trim()});
 return {p_action:target.type==='product_draft'?'product_save':'save',
  p_data:{campaign_id:campaignId,publication_id:publicationId,request_id:requestId,revision,draft,
   ...(target.type==='product_draft'?{editor_id:current.editorId,channel}:{})}};
}
