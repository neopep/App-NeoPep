const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../dist/admin/campaign-editor.js'),'utf8');
const body=source.slice(source.indexOf('  const replacesOfficialApp='),source.indexOf('  async function jpegForDispatch('));
const create=new Function('env','with(env){'+body+';return {requestDispatch,dispatch};}');
function fixture({enabled=true,replace=null,wait=null}={}){
 const calls=[],nodes={},draft={title:'Fixture',groups:['g'],blocks:[{type:'product_draft'}],planned_local:'2099-01-01T12:00'},state={revision:2,productRemote:true,productSavedDraft:JSON.stringify(draft)};
 const env={draft,state,hasNativeAlbum:blocks=>blocks.some(b=>Boolean(b.album_id)),hasProductDraft:blocks=>blocks.some(b=>b.type==='product_draft'),albumAllowed:()=>false,field:()=>wait===null?null:{value:wait},pendingGeneralCaptions:new Map(),productPhotoEditing:null,publication:{id:'pub',campaignId:'camp',replaceBatch:replace},channel:'whatsapp',message:{value:''},saving:false,dispatching:false,editing:false,preparingDispatch:false,mediaSelectionBusy:false,preparation:null,lastSaveError:'',flushCaptions:()=>true,generalCaptionPlan:blocks=>({blocks,error:''}),showGate:()=>{},startPreparation:()=>{},preparationView:()=>{},productAppConfirmation:null,productWAConfirmation:null,checkDispatch:false,checkScheduled:false,pendingDispatch:null,current:()=>true,paintIssues:()=>{},openPane:pane=>calls.push(['pane',pane]),tell:v=>calls.push(['tell',v]),$:k=>nodes[k]??(nodes[k]={}),productWAContext:()=>true,sameDraft:(a,b)=>a===JSON.stringify(b),stableDraft:JSON.stringify,dispatchSummary:()=>'fixture',uuid:()=>'req',saveLocal:()=>true,draftIsClean:()=>true,dialog:{close:()=>calls.push(['close'])},onSaved:()=>{},cloud:{campaignScheduleWithDeadline:async(a,p,minutes)=>{calls.push(['with_deadline',a,p,minutes]);return {batch_id:'b'};},campaignCentral:async(a,p)=>{calls.push([a,p]);if(a==='product_preview')return {preview_valid:true,publish_enabled:enabled,confirmation_fingerprint:'a'.repeat(64),message_count_per_group:1,preview:{messages:[{kind:'text',body:'fixture'}]}};return {batch_id:'b'};}}};
 return {calls,env,api:create(env)};
}
test('WA gallery disabled gate never confirms or dispatches',async()=>{
 const t=fixture({enabled:false});await t.api.requestDispatch(false,null);assert.ok(!t.calls.some(x=>x[0]==='pane'&&x[1]==='confirmation'));await t.api.dispatch(false);assert.ok(!t.calls.some(x=>x[0]==='product_publish'));
});
test('WA gallery requires confirmation and sends exact fingerprint',async()=>{
 const t=fixture();await t.api.requestDispatch(false,null);assert.ok(t.calls.some(x=>x[0]==='pane'&&x[1]==='confirmation'));assert.ok(!t.calls.some(x=>x[0]==='product_publish'));await t.api.dispatch(false);assert.ok(t.calls.some(x=>x[0]==='product_publish'&&x[1].confirmed===true&&x[1].fingerprint==='a'.repeat(64)));
});
test('WA gallery rejects changed draft after confirmation',async()=>{
 const t=fixture();await t.api.requestDispatch(false,null);t.env.draft.title='changed';await t.api.dispatch(false);assert.ok(!t.calls.some(x=>x[0]==='product_publish'));
});
test('WA gallery reschedule requires future schedule and confirmation',async()=>{
 const t=fixture({replace:'old'});await t.api.requestDispatch(false,null);assert.ok(!t.calls.some(x=>x[0]==='product_preview'));await t.api.requestDispatch(true,null);assert.ok(!t.calls.some(x=>x[0]==='product_replace'));await t.api.dispatch(true);assert.ok(t.calls.some(x=>x[0]==='product_replace'&&x[1].batch_id==='old'));
});

test('edição futura App abre confirmação sem salvar nem cancelar o lote anterior',async()=>{
 const t=fixture({replace:'old'}),changes=[];
 Object.assign(t.env,{channel:'app',testApp:false,saveRemote:async replace=>changes.push(replace)});
 t.env.state.productRemote=false;
 await t.api.requestDispatch(false,null);
 assert.ok(!t.calls.some(x=>x[0]==='pane'&&x[1]==='confirmation'));
 await t.api.requestDispatch(true,null);
 assert.ok(t.calls.some(x=>x[0]==='pane'&&x[1]==='confirmation'));
 assert.deepEqual(changes,[]);
 await t.api.dispatch(true);
 assert.deepEqual(changes,[true]);
});

test('scheduled WhatsApp product publication sends its explicit deadline to the transactional RPC',async()=>{
 const t=fixture({wait:'0'});
 await t.api.requestDispatch(true,null);
 await t.api.dispatch(true);
 assert.ok(t.calls.some(row=>row[0]==='with_deadline'&&row[1]==='product_publish'&&row[3]===0));
 assert.ok(!t.calls.some(row=>row[0]==='product_publish'));
});

test('native album with gallery uses the server confirmation path',async()=>{const t=fixture();t.env.draft.blocks.push({type:'image',album_id:'album'});t.env.state.productSavedDraft=JSON.stringify(t.env.draft);await t.api.requestDispatch(false,null);assert.ok(t.calls.some(x=>x[0]==='product_preview'));assert.ok(!t.calls.some(x=>x[0]==='product_publish'));await t.api.dispatch(false);assert.ok(t.calls.some(x=>x[0]==='product_publish'));});

test('product preview shows only eligible public link after the individual and general captions',()=>{
 const id='00000000-0000-0000-0000-000000000001';
 const start=source.indexOf('  function productPreviewLink('),end=source.indexOf('  function loadProduct(',start);
 assert.ok(start>=0&&end>start);
 const make=new Function('products','draftProducts','productDraft','channel','location',source.slice(start,end)+';return productPreviewLink;');
 const row={visibility:'public',hidden:false,active:true,stock:1};
 const draftProducts=new Map([[id,row]]),products=new Map([[id,{link:'https://app.neopep.com.br/?produto='+id+'#loja'}]]);
 const get=make(products,draftProducts,b=>b.type==='product_draft','whatsapp',{origin:'https://app.neopep.com.br'});
 const block={type:'product_draft',ref:id};
 assert.equal(get(block),'https://app.neopep.com.br/?produto='+id+'#loja');
 for(const invalid of [{hidden:true},{active:false},{stock:0},{visibility:'private'}]){
  draftProducts.set(id,{...row,...invalid});assert.equal(get(block),'');
 }
 assert.equal(get({type:'product',ref:id}),products.get(id).link);
 const render=source.slice(source.indexOf('  function render(){'),source.indexOf('   if(channel===\'app\'){',source.indexOf('  function render(){')));
 assert.ok(render.includes('productPreviewLink(block)||linkFor(block)'));
 const caption=render.indexOf('data-block-text'),general=render.indexOf('structured-attached-caption'),link=render.indexOf('neo-wa-link');
 assert.ok(caption>=0&&general>caption&&link>general);
});


test('promoção da galeria exige estoque conhecido e oferta vigente do catálogo',()=>{
 const start=source.indexOf(' function productOffer('),end=source.indexOf(' function hasNativeAlbum(',start);
 const offer=new Function(source.slice(start,end)+';return productOffer;')();
 const now=Date.parse('2026-12-03T15:00:00Z');
 const row={visibility:'public',hidden:false,active:true,stock:2,price_cents:90000,
  offer:{price_cents:64500,original_price_cents:90000,valid_until:'2026-12-03T16:00:00Z'}};
 assert.deepEqual(offer(row,now),{sale:64500,percentage:28.33,validUntil:row.offer.valid_until});
 for(const stock of [undefined,null,0,-1,1.5,'unknown',Infinity])assert.equal(offer({...row,stock},now),null);
 assert.equal(offer(row,Date.parse(row.offer.valid_until)),null);
 assert.equal(offer({...row,price_cents:95000},now),null);
 assert.equal(offer({...row,visibility:'private'},now),null);
});
