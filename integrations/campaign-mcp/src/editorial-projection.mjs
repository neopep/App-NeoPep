// Read-only projection of the production editor. Do not return media paths or audience identities.
export function projectEditorialDraft(draft,channel){
 const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
 const field=(v,max)=>typeof v==='string'?v.slice(0,max):null;
 const kinds=['text','image','file','link','product','document','community','product_draft'];
 const count=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:null;
 const prefixes={separate:'01421000-',first:'01432001-',last:'01432002-'};
 const blocks=[];let incomplete=0;
 for(const b of draft.blocks.slice(0,32)){
  if(!b||!uuid(b.id)||!kinds.includes(b.type)){incomplete++;continue;}
  const out={id:b.id,type:b.type,text:field(b.text,4000),label:field(b.label,200),name:field(b.name,200),...(channel==='whatsapp'&&b.type==='image'&&uuid(b.album_id)?{album_id:b.album_id}:{}),has_attachment:typeof b.media_path==='string'&&!!b.media_path,has_link:typeof b.url==='string'&&!!b.url};
  if(channel==='whatsapp'&&b.type==='text'){
   const mode=Object.keys(prefixes).find(k=>b.id.startsWith(prefixes[k]));
   if(mode)out.general_caption_mode=mode;
  }
  if(['image','file'].includes(b.type)&&['caption','separate'].includes(b.layout))out.layout=b.layout;
  if(b.type==='product_draft'){
   const media=Array.isArray(b.product_media)?b.product_media:null;
   if(b.product_version!==1||!media||media.length>12||media.some(p=>!p||!['gallery','custom'].includes(p.source))){incomplete++;}
   else{
    out.product_gallery={version:1,album_native:b.album_native===true,photos:media.map((p,i)=>({position:i+1,source:p.source,caption:field(p.caption,1000)}))};
    out.has_attachment=media.length>0;
   }
  }
  blocks.push(out);
 }
 incomplete+=Math.max(0,draft.blocks.length-32);
 let app_settings=null;
 if(channel==='app'&&draft.app_settings&&typeof draft.app_settings==='object'&&!Array.isArray(draft.app_settings)){
  const a=draft.app_settings;
  const time=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v)?v:null;
  const bool=v=>typeof v==='boolean'?v:null;
  app_settings={audience:['all','plan','segment','users'].includes(a.audience)?a.audience:null,target_count:Array.isArray(a.targets)?a.targets.length:null,
   popup_enabled:bool(a.popup_enabled),push_requested:bool(a.push_requested),priority:count(a.priority,0,100),frequency_hours:count(a.frequency_hours,1,8760),max_views:count(a.max_views,1,100),
   weekdays:Array.isArray(a.weekdays)?[...new Set(a.weekdays.filter(v=>Number.isInteger(v)&&v>=0&&v<=6))]:null,
   opens_at:time(a.opens_at),closes_at:time(a.closes_at),ends_local:typeof a.ends_local==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a.ends_local)?a.ends_local:null};
 }
 return {blocks,omitted_or_unsupported_blocks:incomplete,app_settings};
}
