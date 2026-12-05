const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('stage04 UI is additive and server-gated',()=>{
 const ui=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8'),config=fs.readFileSync('dist/config.js','utf8');
 for(const id of ['assisted','autonomous','management'])assert.ok(ui.includes('<details data-connect-ai-'+id+'>'));
 for(const name of ['autonomousNativeSchedulingEnabled','campaignManagementV82Enabled'])assert.match(config,new RegExp(name+': true'));
 assert.match(ui,/select.hidden=eligible.length===1/);
 assert.match(ui,/choice.autonomous===true/);
 assert.match(config,/assistedNativeSchedulingEnabled: true/);
});
test('closed adapter refuses mutations and detects same-account session change',async()=>{
 const {autonomousBrowserCallbacks}=await import('../dist/admin/autonomous-schedule-admin.mjs');let same=true,calls=[];
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'actor'}}}})},rpc:async(name,args)=>{calls.push(args.p_phase);return {data:[]}}};
 const b=autonomousBrowserCallbacks({client,current:()=>true,accountId:'actor',sameSession:async()=>same,enabled:false});
 await b.rpc('neo_campaign_autonomous_v1',{p_phase:'list'});
 await assert.rejects(b.rpc('neo_campaign_autonomous_v1',{p_phase:'grant_arm'}));await assert.rejects(b.challengeTotp());
 same=false;await assert.rejects(b.rpc('neo_campaign_autonomous_v1',{p_phase:'list'}));assert.deepEqual(calls,['list']);
});

test('management loads proposals without copying a code; only explicit review and confirmation mutate',async()=>{
 const {parseHTML}=require('linkedom');const {mountCampaignManagement}=await import('../dist/admin/campaign-management-v82.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');
 const saved={document:global.document,window:global.window};global.document=document;global.window=window;
 const id='00000000-0000-4000-8000-000000000001',conn='00000000-0000-4000-8000-000000000002',calls=[];
 try{
 window.confirm=()=>false;
 const root=document.querySelector('#root');
 mountCampaignManagement(root,{connectionId:conn,enabled:true,listOptions:async args=>{assert.equal(args.connection_id,conn);calls.push('list');return{state:'ok',items:[{id,request_id:id,action:'app_pause',state:'pending'}],next:null}},challengeTotp:async()=>{throw Error('unexpected TOTP')},
 rpc:async(name,args)=>{calls.push(args.p_phase);assert.equal(args.p_data.id,id);return{data:{id,action:'app_pause'}}}});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,['list']);const find=text=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
 assert.ok(find('Revisar proposta'));find('Revisar proposta').onclick();await new Promise(r=>setImmediate(r));assert.deepEqual(calls,['list','review']);
 await find('Confirmar com autenticador').onclick();assert.deepEqual(calls,['list','review']);
 }finally{global.document=saved.document;global.window=saved.window}
});

test('review in flight cannot be replaced by a second proposal or duplicate confirmation',async()=>{
 const {parseHTML}=require('linkedom');const {mountCampaignManagement}=await import('../dist/admin/campaign-management-v82.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>'),saved={document:global.document,window:global.window};global.document=document;global.window=window;
 const one='00000000-0000-4000-8000-000000000011',two='00000000-0000-4000-8000-000000000012',calls=[];
 let resolveReview;
 try{
  window.confirm=()=>false;
  const root=document.querySelector('#root');
  mountCampaignManagement(root,{connectionId:one,enabled:true,listOptions:async()=>({state:'ok',items:[one,two].map(id=>({id,request_id:id,action:'app_pause',state:'pending'})),next:null}),challengeTotp:async()=>{throw Error('unexpected')},
  rpc:async(name,args)=>{calls.push(args.p_data.id);return new Promise(resolve=>{resolveReview=resolve})}});
  await new Promise(r=>setImmediate(r));
  const rows=[...root.querySelectorAll('[data-management-choice]')];
  rows[0].onclick();rows[1].onclick();assert.deepEqual(calls,[one]);assert.equal(rows[1].disabled,true);
  resolveReview({data:{id:one,action:'app_pause'}});await new Promise(r=>setImmediate(r));assert.equal(rows[1].disabled,false);
 }finally{global.document=saved.document;global.window=saved.window}
});

test('autonomous dates conform exactly to native UTC contract and reject invalid calendar dates',async()=>{
 const {autonomousUtc}=await import('../dist/admin/autonomous-schedule-admin.mjs');
 assert.equal(autonomousUtc('2026-12-05T21:30'),'2026-12-06T00:30:00Z');
 assert.match(autonomousUtc('2026-12-05T10:00'),/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/);
 for(const value of ['','2026-02-30T10:00','2026-12-05T24:00','2026-12-05T10:00:00','2026-12-05T10:00Z'])assert.throws(()=>autonomousUtc(value));
});

test('server gate closed prevents management review even when UI flags permit discovery',async()=>{
 const {parseHTML}=require('linkedom');const {mountCampaignManagement}=await import('../dist/admin/campaign-management-v82.mjs');
 const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>'),saved={document:global.document,window:global.window};global.document=document;global.window=window;
 const calls=[];try{
 const root=document.querySelector('#root');
 mountCampaignManagement(root,{enabled:true,connectionId:'00000000-0000-4000-8000-000000000001',listOptions:async()=>({state:'disabled',items:[],next:null}),challengeTotp:async()=>{throw Error('unexpected TOTP')},rpc:async(name,args)=>{calls.push(args.p_phase);throw Error('unexpected mutation')}});
 await new Promise(r=>setImmediate(r));
 const review=[...root.querySelectorAll('button')].find(x=>x.textContent==='Revisar operação');
 const input=root.querySelector('input');input.value='00000000-0000-4000-8000-000000000002';input.oninput();
 assert.equal(review.disabled,true);await review.onclick();assert.deepEqual(calls,[]);assert.match(root.textContent,/Novas propostas ainda não estão liberadas/);
 }finally{global.document=saved.document;global.window=saved.window}
});
