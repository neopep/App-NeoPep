// Production-only commercial selectors. No client-supplied price, path, link, or dispatch.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const id={type:'string',format:'uuid'},guide={guideVersion:{type:'string'},guideReceipt:{type:'string'}};
const annotation={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false};
export const productionCommercialTools=[
 {name:'list_campaign_products',description:'Buscar produtos elegíveis no catálogo comercial. Não retorna caminhos privados nem permite publicar.',inputSchema:obj({search:{type:'string',minLength:2,maxLength:100}}),annotations:{...annotation,readOnlyHint:true}},
 {name:'get_campaign_product',description:'Consultar produto autorizado, quantidade de fotos e oferta vigente. As posições começam em zero.',inputSchema:obj({productId:id}),annotations:{...annotation,readOnlyHint:true}},
 {name:'save_product_gallery_draft',description:'Criar publicação comercial nova (revision 0) ou editar rascunho comercial existente. Não converte rascunho comum. Seleciona fotos nativas e legenda geral na primeira foto. Não agenda ou publica.',inputSchema:obj({campaignId:id,publicationId:id,requestId:id,revision:{type:'integer',minimum:0},title:{type:'string',minLength:1,maxLength:120},blockId:id,productId:id,photos:{type:'array',minItems:1,maxItems:6,items:obj({index:{type:'integer',minimum:0,maximum:5},caption:{type:'string',maxLength:1000}})},generalCaption:obj({id,text:{type:'string',minLength:1,maxLength:1000}}),...guide},['campaignId','publicationId','requestId','revision','blockId','productId','photos',...Object.keys(guide)]),annotations:annotation}
];
const eligible=x=>uuid(x?.id)&&typeof x.label==='string'&&x.visibility==='public'&&x.hidden===false&&x.active===true&&Number.isInteger(x.stock)&&x.stock>0&&Number.isSafeInteger(x.price_cents)&&x.price_cents>0;
function summary(x,details=false){
 const o=x.offer,offer=o&&Number.isSafeInteger(o.price_cents)&&o.price_cents>0&&o.price_cents<x.price_cents&&o.original_price_cents===x.price_cents&&(o.valid_until==null||Date.parse(o.valid_until)>Date.now())?{priceCents:o.price_cents,originalPriceCents:o.original_price_cents,validUntil:o.valid_until??null}:null;
 return {productId:x.id,label:x.label.slice(0,200),priceCents:x.price_cents,offer,...(details?{galleryPositions:Array.isArray(x.gallery)?x.gallery.slice(0,6).map((_,index)=>index):[]}:{} )};
}
export function createProductionCommercialRuntime({enabled=false,mediaRuntime,publishableKey,request=fetch}={}){
 if(!enabled||!mediaRuntime||typeof mediaRuntime.authorizeCurrent!=='function'||typeof mediaRuntime.sessionFor!=='function'||!publishableKey)return undefined;
 const gate=async p=>{if(p?.environment!=='production'||p.campaignAdmin!==true||p.revoked||!scopes.every(s=>p.scopes?.includes(s))||await mediaRuntime.authorizeCurrent(p)!==true)throw Error('FORBIDDEN');};
 async function rpc(p,name,args){
  await gate(p);const token=await mediaRuntime.sessionFor(p.id,p.ownerId);if(!token)throw Error('AUTH_REQUIRED');
  const res=await request('https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!res.ok){const e=await res.json().catch(()=>null);throw Error({'42501':'FORBIDDEN','40001':'REVISION_CONFLICT','23505':'REQUEST_CONFLICT','55000':'DRAFT_LOCKED','22023':'INVALID_DRAFT'}[e?.code]||'UPSTREAM_UNAVAILABLE');}
  return res.json();
 }
 return async(p,name,args,guideVersion,receipts)=>{
  await gate(p);
  const t=productionCommercialTools.find(x=>x.name===name);
  if(!t||!args||typeof args!=='object'||Array.isArray(args)||t.inputSchema.required.some(k=>!Object.hasOwn(args,k))||Object.keys(args).some(k=>!Object.hasOwn(t.inputSchema.properties,k)))throw Error('INVALID_DRAFT');
  if(name==='list_campaign_products'){
   if(typeof args.search!=='string'||args.search.trim().length<2||args.search.length>100)throw Error('INVALID_DRAFT');
   const rows=await rpc(p,'neo_campaign_product_draft_v1',{p_action:'list',p_data:{search:args.search.trim()}});
   if(!Array.isArray(rows))throw Error('UPSTREAM_UNAVAILABLE');
   return {products:rows.filter(eligible).slice(0,30).map(x=>summary(x))};
  }
  if(name==='get_campaign_product'){
   if(!uuid(args.productId))throw Error('INVALID_DRAFT');
   const row=await rpc(p,'neo_campaign_product_draft_v1',{p_action:'get',p_data:{id:args.productId}});
   if(!eligible(row)||row.id!==args.productId)throw Error('REFERENCE_UNAVAILABLE');
   return summary(row,true);
  }
  if(args.guideVersion!==guideVersion||!await receipts?.verify(p,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
  const {guideVersion:ignored,guideReceipt:proof,...payload}=args;
  if(![payload.campaignId,payload.publicationId,payload.requestId,payload.blockId,payload.productId].every(uuid)||!Number.isSafeInteger(payload.revision)||payload.revision<0||
    (payload.revision===0?typeof payload.title!=='string'||!payload.title.trim()||payload.title.length>120:Object.hasOwn(payload,'title'))||
    !Array.isArray(payload.photos)||payload.photos.length<1||payload.photos.length>6||new Set(payload.photos.map(x=>x?.index)).size!==payload.photos.length||
    payload.photos.some(x=>!x||Object.keys(x).some(k=>!['index','caption'].includes(k))||!Number.isInteger(x.index)||x.index<0||x.index>5||typeof x.caption!=='string'||x.caption.length>1000))throw Error('INVALID_DRAFT');
  const receipt=await rpc(p,'neo_connect_ai_product_gallery_v1',{p_connection_id:p.id,p_data:payload});
  if(receipt?.revision!==payload.revision+1||receipt.publicationId!==payload.publicationId||receipt.status!=='draft_saved')throw Error('DRAFT_NOT_CONFIRMED');
  return {publicationId:receipt.publicationId,revision:receipt.revision,status:receipt.status};
 };
}
