// Read-only projection of native Library sharing permissions.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const pathPattern=new RegExp('^[a-f0-9-]{36}/[a-f0-9-]{36}[.][a-z0-9]{1,12}$');
const video=new Set(['video/mp4','video/quicktime','video/webm']);
const originals=new Set(['video/mp4','video/quicktime','application/pdf']);
const images=new Set(['image/jpeg','image/png','image/webp']);
export async function reviewLibraryMaterial(materialId,rpc){
 if(!uuid(materialId)||typeof rpc!=='function')throw Error('INVALID_INPUT');
 const material=(await rpc('neo_library',{p_action:'get',p_payload:{id:materialId}}))?.material;
 if(!material||material.id!==materialId)throw Error('NOT_FOUND_OR_FORBIDDEN');
 if(!Array.isArray(material.attachments)||material.attachments.length>6)throw Error('UPSTREAM_UNAVAILABLE');
 const paths=new Set();
 for(const f of material.attachments){
  if(!f||typeof f.path!=='string'||!pathPattern.test(f.path)||paths.has(f.path)||
   !Number.isSafeInteger(f.size)||f.size<=0||typeof f.mime!=='string')throw Error('UPSTREAM_UNAVAILABLE');
  paths.add(f.path);
 }
 const attachments=[];
 for(const [index,f] of material.attachments.entries()){
  const kind=video.has(f.mime)?'video':f.mime==='application/pdf'?'pdf':images.has(f.mime)?'image':'other';
  // Native get checks actor, ownership and current access. Never set or authorize here.
  const policy=await rpc('neo_library_campaign_share',{p_action:'get',p_data:{material_id:materialId,path:f.path}});
  if(!policy||!['cover','preview','original','inherit'].includes(policy.mode)||
   typeof policy.preview!=='boolean'||typeof policy.original!=='boolean'||
   typeof policy.member_download!=='boolean')throw Error('UPSTREAM_UNAVAILABLE');
  attachments.push({position:index+1,kind,size_bytes:f.size,
   sharing_mode:policy.mode,member_download:policy.member_download,
   preview_authorized:policy.preview===true&&video.has(f.mime)&&f.size<=209715200,
   original_authorized:policy.original===true&&originals.has(f.mime)&&f.size<=52428800});
 }
 return {material_id:materialId,cover_link:true,attachments,status:'authorization_only'};
}
