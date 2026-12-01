// Reference input is a selector, never a trusted native block. Resolve again before saving.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const shape=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('INVALID_DRAFT');};
export function validateReference(reference){
 shape(reference,['blockId','id','type','search','caption']);
 if(!uuid(reference.blockId)||!uuid(reference.id)||!['product','document'].includes(reference.type)||
  typeof reference.search!=='string'||!reference.search.trim()||reference.search.length>100)throw Error('INVALID_DRAFT');
 const caption=reference.caption??'';
 if(typeof caption!=='string'||caption.trim().length>1000||/(https?:[/][/]|www[.]|[/]storage[/]v1[/]|[?&](token|signature|apikey|x-amz-[^=]*)=)/i.test(caption))throw Error('INVALID_CAPTION');
 return {...reference,search:reference.search.trim(),caption:caption.trim()};
}
export function splitReferenceAddition(input){
 if(!Array.isArray(input.blocks))throw Error('INVALID_DRAFT');
 const references=[],seen=new Set();
 const blocks=input.blocks.map(b=>{
  if(!b||!uuid(b.id)||seen.has(b.id.toLowerCase()))throw Error('INVALID_DRAFT');
  seen.add(b.id.toLowerCase());
  if(!Object.hasOwn(b,'reference'))return b;
  if(input.channel!=='whatsapp')throw Error('INVALID_DRAFT');
  shape(b,['id','text','reference']);shape(b.reference,['id','type','search']);
  if(typeof b.text!=='string')throw Error('INVALID_DRAFT');
  references.push(validateReference({...b.reference,blockId:b.id,caption:b.text}));
  return {id:b.id,text:'Reference pending resolution'};
 });
 return {input:{...input,blocks},references};
}
export async function resolveReferenceBlock(reference,rpc){
 const r=validateReference(reference);
 const rows=await rpc('neo_campaign_editor_v1',{p_action:'catalog',p_data:{kind:r.type,search:r.search}});
 if(!Array.isArray(rows))throw Error('UPSTREAM_UNAVAILABLE');
 const matches=rows.filter(v=>v?.id===r.id);
 if(matches.length!==1||typeof matches[0].label!=='string'||!matches[0].label.trim())throw Error('REFERENCE_UNAVAILABLE');
 if(r.type==='document'){
  const value=await rpc('neo_library',{p_action:'get',p_payload:{id:r.id}});
  if(value?.material?.id!==r.id)throw Error('REFERENCE_UNAVAILABLE');
 }
 return {id:r.blockId,type:r.type,ref:r.id,label:matches[0].label.slice(0,200),text:r.caption};
}
export async function bindReferenceAddition(operation,references,rpc){
 const blocks=operation?.p_data?.draft?.blocks;
 if(!Array.isArray(blocks))throw Error('INVALID_DRAFT');
 const resolved=new Map();
 for(const reference of references){
  const r=validateReference(reference);
  const matches=blocks.filter(b=>b.id===r.blockId&&b.type==='text'&&b.text==='Reference pending resolution');
  if(matches.length!==1||resolved.has(r.blockId))throw Error('INVALID_DRAFT');
  resolved.set(r.blockId,await resolveReferenceBlock(r,rpc));
 }
 return {...operation,p_data:{...operation.p_data,draft:{...operation.p_data.draft,blocks:blocks.map(b=>resolved.get(b.id)??b)}}};
}
