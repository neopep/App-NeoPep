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
