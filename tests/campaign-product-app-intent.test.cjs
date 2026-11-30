const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('dist/admin/campaign-editor.js','utf8');
const snippet=source.slice(source.indexOf('  function productAppIntent('),source.indexOf('  async function requestDispatch('));
const make=new Function('testApp','current','publication','state','sameDraft','draft','editing','message','hasNativeAlbum','testGate',snippet+';return productAppIntent;');
const draft={blocks:[{type:'product_draft'}],planned_local:'2099-01-01T12:00'};
const state={productRemote:true,productSavedDraft:JSON.stringify(draft),editorId:'fixture',revision:2};
const gate={enabled:true,destinations:1,audience_key:'fixture-audience'};
const build=(p={})=>make(p.testApp??true,()=>true,p.publication??null,p.state??state,(a,b)=>a===JSON.stringify(b),p.draft??draft,p.editing??null,{value:p.message??''},()=>p.album??false,p.gate??gate);
test('private product intent is limited to saved Teste App revisions and current audience',()=>{
 assert.equal(build()(false).revision,2);
 assert.equal(build()(true).local_time,draft.planned_local);
 assert.equal(build()(true,'old').replaces_batch,'old');
 for(const p of [{testApp:false},{draft:{...draft,planned_local:'2098-01-01T12:00'}},{gate:{...gate,enabled:false}},{gate:{...gate,destinations:0}},{publication:{paused:true}},{state:{...state,productRemote:false}},{message:'draft'},{album:true}])
  assert.equal(build(p)(false),null);
});
test('private dispatch uses explicit server scope and separate confirmation before Teste publication',()=>{
 assert.match(source,/result\?\.ready===true&&result\.scope==='test_app_only'&&intent/);
 assert.match(source,/confirmation\.fingerprint!==stableDraft\(draft\)/);
 assert.match(source,/cloud\.campaignTest\('publish',\{\.\.\.intent,request_id:request\.id\}\)/);
 assert.match(source,/state\.revision<=Number\(control\.dataset\.revision\)/);
});
