import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const src=readFileSync(new URL('../src/production-commercial-runtime.mjs',import.meta.url),'utf8');
const compile=new Function("AbortSignal",src.replaceAll("export const ","const ").replaceAll("export function ","function ")+"\nreturn createProductionCommercialRuntime;");
async function acceptance(compile){
 const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error('mismatch '+JSON.stringify([a,b]))};
 const reject=async(fn,msg)=>{try{await fn()}catch(e){eq(e.message,msg);return}throw Error('expected '+msg)};
 const p={id:id(1),ownerId:id(2),environment:'production',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts','campaigns:media']};
 const product={id:id(3),label:'Fixture',active:true,hidden:false,visibility:'public',stock:3,price_cents:1000,offer:{price_cents:800,original_price_cents:1000,valid_until:null},gallery:['private/a.jpg','private/b.jpg'],thumbnail_path:'private/a.jpg'};
 const input={campaignId:id(4),publicationId:id(5),requestId:id(6),revision:0,title:'Fixture',blockId:id(7),productId:product.id,photos:[{index:0,caption:'Fixture'}],guideVersion:'v',guideReceipt:'r'};
 let calls=[],allowed=true,failSave=false;
 const make=compile({timeout:()=>null}), config={enabled:true,mediaRuntime:{authorizeCurrent:async()=>allowed,sessionFor:async()=> 'synthetic'},publishableKey:'fixture',request:async(url,opts)=>{const args=JSON.parse(opts.body);calls.push({url,args});return {ok:true,json:async()=>url.endsWith('neo_connect_ai_product_gallery_v1')?{publicationId:input.publicationId,revision:failSave?9:args.p_data.revision+1,status:'draft_saved'}:args.p_action==='list'?[product,{...product,id:id(8),hidden:true},{...product,id:id(9),stock:0}]:product}}};
 const f=make(config),receipts={verify:async(_p,r)=>r==='r'},run=(name,args,principal=p)=>f(principal,name,args,'v',receipts);
 const results=[];async function test(name,fn){await fn();results.push(name)}
 await test('closed gate',async()=>{eq(make({...config,enabled:false}),undefined);await reject(()=>run('list_campaign_products',{search:'fixture'},{...p,scopes:p.scopes.slice(0,2)}),'FORBIDDEN');eq(calls.length,0)});
 await test('search filters hidden and out of stock',async()=>{const x=await run('list_campaign_products',{search:'fixture'});eq(x.products.length,1);eq(x.products[0].offer.priceCents,800);eq(JSON.stringify(x).includes('private/'),false)});
 await test('detail only positions, no private paths',async()=>{const x=await run('get_campaign_product',{productId:product.id});eq(x.galleryPositions,[0,1]);eq(JSON.stringify(x).includes('private/'),false)});
 await test('write requires guide and exact selector',async()=>{const n=calls.length;await reject(()=>run('save_product_gallery_draft',{...input,guideReceipt:'bad'}),'GUIDE_REFRESH_REQUIRED');await reject(()=>run('save_product_gallery_draft',{...input,priceCents:1}),'INVALID_DRAFT');await reject(()=>run('save_product_gallery_draft',{...input,photos:[{index:0,caption:'x',path:'arbitrary'}]}),'INVALID_DRAFT');eq(calls.length,n)});
 await test('native save only, strips guide receipt',async()=>{eq(await run('save_product_gallery_draft',input),{publicationId:input.publicationId,revision:1,status:'draft_saved'});const c=calls.at(-1);eq(c.url.endsWith('neo_connect_ai_product_gallery_v1'),true);eq('guideReceipt'in c.args.p_data,false);eq(c.args.p_connection_id,p.id)});
 await test('uncertain receipt not marked saved',async()=>{failSave=true;await reject(()=>run('save_product_gallery_draft',input),'DRAFT_NOT_CONFIRMED');failSave=false});
 await test('revocation prevents call',async()=>{allowed=false;const n=calls.length;await reject(()=>run('save_product_gallery_draft',input),'FORBIDDEN');eq(calls.length,n)});
 return results;
}
test('commercial runtime: seven isolated scenarios',async()=>{if((await acceptance(compile)).length!==7)throw Error('incomplete');});
