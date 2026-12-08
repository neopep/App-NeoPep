const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseHTML}=require('linkedom');
const id=n=>'a2000000-0000-4000-8000-'+String(n).padStart(12,'0');
const connection=id(1),batch=id(2),expires='2099-01-01T00:00:00Z';
const inbox={state:'ok',execution_available:false,items:[{id:batch,item_count:2,channels:['app','whatsapp'],expires_at:expires}]};
const selection={state:'review_only',id:batch,fingerprint:'a'.repeat(64),expires_at:expires,items:[
 {id:id(3),channel:'app',intent:{action:'app_delete',campaign_id:id(4),expected_title:'Homologação App'}},
 {id:id(5),channel:'whatsapp',intent:{action:'wa_delete_publication',campaign_id:id(6),publication_id:id(7),expected_revision:2}}
]};
async function setup({enabled=true,listing=inbox,review=selection}={}){
 const {document}=parseHTML('<html><body><main></main></body></html>');
 global.document=document;
 const {mountManagementBatchReview}=await import('../dist/admin/campaign-management-v82.mjs');
 const root=document.querySelector('main'),calls=[];
 const rpc=async(name,args)=>{calls.push({name,args});return {data:name.endsWith('inbox_v1')?listing:review};};
 const dispose=mountManagementBatchReview(root,{rpc,connectionId:connection,enabled});
 const tick=()=>new Promise(r=>setImmediate(r));await tick();
 const click=async(label)=>{const b=[...root.querySelectorAll('button')].find(x=>x.textContent===label);assert.ok(b);b.onclick();await tick();};
 return {root,calls,click,dispose};
}
test('automatic inbox loads only current connection and no review or confirmation',async()=>{
 const f=await setup();assert.equal(f.root.querySelector('details').hidden,false);
 assert.match(f.root.textContent,/2 operações/);
 assert.deepEqual(f.calls,[{name:'neo_campaign_management_batch_inbox_v1',args:{p_connection:connection}}]);
 f.dispose();
});
test('explicit collective review renders exact selection and never confirms',async()=>{
 const f=await setup();await f.click('Revisar seleção');
 assert.deepEqual(f.calls[1],{name:'neo_campaign_management_batch_review_v1',args:{p_phase:'review',p_data:{id:batch}}});
 assert.match(f.root.textContent,/Homologação App/);assert.match(f.root.textContent,/Revisão: 2/);
 assert.match(f.root.textContent,/Nenhuma campanha ou publicação foi excluída/);
 assert.equal([...f.root.querySelectorAll('button')].some(b=>/confirmar|executar/i.test(b.textContent)),false);
 f.dispose();
});
test('disabled gate or missing endpoint remains hidden without changing existing UI',async()=>{
 const f=await setup({listing:{state:'disabled',items:[]}});assert.equal(f.root.querySelector('details').hidden,true);f.dispose();
 const g=await setup({enabled:false});assert.equal(g.calls.length,0);assert.equal(g.root.querySelector('details').hidden,true);g.dispose();
});
test('unexpected execution capability or invalid selection fails closed',async()=>{
 const f=await setup({listing:{...inbox,execution_available:true}});assert.equal(f.root.querySelector('details').hidden,true);f.dispose();
 const g=await setup({review:{...selection,items:[selection.items[0],selection.items[0]]}});await g.click('Revisar seleção');
 assert.match(g.root.textContent,/Lote alterado, vencido ou indisponível/);assert.doesNotMatch(g.root.textContent,/Seleção revisada/);g.dispose();
});
