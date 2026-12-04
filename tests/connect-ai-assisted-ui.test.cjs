const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {parseHTML}=require('linkedom');
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const load=()=>import('../dist/admin/assisted-schedule-admin.mjs');
test('review: native single and batch and fail closed on other actions',async()=>{
 const {reviewLines}=await load();const a={action:'schedule',publication_id:uid(1),title:'Fixture',revision:1,planned_local:'2026-12-05T10:00',destinations:['Grupo'],messages:['Legenda']};const b={...a,publication_id:uid(2),action:'app_schedule',settings:{audience:'all'},blocks:[{type:'text',text:'Fixture'}]};
 assert.equal(reviewLines(a)[0].date,a.planned_local);assert.deepEqual(reviewLines({publications:[a,b]}).map(x=>x.title),['Fixture','Fixture']);assert.throws(()=>reviewLines({publications:[a,a]}),/invalid_review/);assert.throws(()=>reviewLines({...a,action:'publish'}));assert.throws(()=>reviewLines({...a,planned_local:null}));
});
test('browser adapter: no TOTP or mutation when disabled, identity changes stop calls',async()=>{
 const {assistedBrowserCallbacks}=await load();let valid=true,calls=0,challenge=0;const client={auth:{getSession:async()=>({data:{session:{user:{id:uid(1)}}}}),mfa:{listFactors:async()=>({data:{totp:[{id:uid(2),status:'verified'}]}}),challengeAndVerify:async()=>{challenge++;return{}}}},rpc:async()=>{calls++;return{data:[]}}};
 const args={client,accountId:uid(1),current:()=>valid,listCampaigns:async()=>[],askCode:()=> '123456'};
 const off=assistedBrowserCallbacks(args);await off.rpc('neo_campaign_assisted_native_v1',{p_phase:'list'});await assert.rejects(off.rpc('neo_campaign_assisted_native_v1',{p_phase:'grant_arm'}));await assert.rejects(off.challengeTotp());assert.equal(calls,1);assert.equal(challenge,0);
 const on=assistedBrowserCallbacks({...args,enabled:true});assert.equal(await on.challengeTotp(),true);assert.equal(challenge,1);valid=false;await assert.rejects(on.rpc('neo_campaign_assisted_native_v1',{p_phase:'list'}));assert.equal(calls,1);
});
test('inert UI loads only list and does not arm on submit; channel select uses campaign names',async()=>{
 const {mountAssistedScheduleAdmin}=await load();const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');const old={document:global.document,window:global.window};global.document=document;global.window=window;
 try{let calls=[],lanes=[];const root=document.querySelector('#root');mountAssistedScheduleAdmin(root,{connectionId:uid(3),enabled:false,rpc:async(_,args)=>{calls.push(args.p_phase);return{data:[]}},challengeTotp:async()=>{throw Error('must not challenge')},listCampaigns:async(channel)=>{lanes.push(channel);return [{campaign_id:uid(4),title:'Campanha de teste'}]}});
 await new Promise(r=>setImmediate(r));const form=root.querySelector('form'),grant=form.querySelector('button[type="submit"]');assert.equal(grant.disabled,true);assert.match(root.textContent,/Em homologação/);assert.match(root.textContent,/Campanha de teste/);assert.deepEqual(calls,['list']);assert.equal(lanes.length,1);await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,['list']);
 }finally{global.document=old.document;global.window=old.window}
});
test('preserve existing cards and editor; App selection uses app_list',()=>{const s=fs.readFileSync('src/cloud.js','utf8');assert.match(s,/campaignCentral\(channel==='app'\?'app_list':'list'/);const c=fs.readFileSync('dist/config.js','utf8');assert.match(c,/assistedNativeSchedulingEnabled: true/);});

test('enabled grant requires explicit selection, browser confirmation and TOTP before grant_confirm',async()=>{
 const {mountAssistedScheduleAdmin}=await load();const {document,window}=parseHTML('<html><body><div id="root"></div></body></html>');const old={document:global.document,window:global.window};global.document=document;global.window=window;
 try{const root=document.querySelector('#root');let calls=[],verified=false,consent=true,allowTotp=false;window.confirm=()=>consent;
 mountAssistedScheduleAdmin(root,{connectionId:uid(3),enabled:true,listCampaigns:async()=>[{campaign_id:uid(4),title:'Fixture'}],challengeTotp:async()=>{calls.push('totp');verified=allowTotp;return verified},rpc:async(_,args)=>{const {p_phase,p_data}=args;calls.push(p_phase);if(p_phase==='list')return {data:[]};if(p_phase==='grant_arm'){assert.equal(p_data.campaign_id,uid(4));return{data:{id:uid(5),campaign_id:uid(4),connection_id:uid(3),channel:p_data.channel}}}if(p_phase==='grant_confirm'){assert.equal(verified,true);return{data:{state:'active'}}}throw Error('unexpected mutation')}});
 await new Promise(r=>setImmediate(r));const form=root.querySelector('form'),select=form.querySelectorAll('select')[1];select.querySelectorAll('option')[1].selected=true;select.onchange();assert.equal(select.value,uid(4));consent=false;await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,['list']);consent=true;await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,['list','grant_arm','totp']);allowTotp=true;await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,['list','grant_arm','totp','grant_arm','totp','grant_confirm','list']);
 }finally{global.document=old.document;global.window=old.window}
});
test('seções de agendamento independem da lista de conexões e verificam acesso no servidor',()=>{
 const ui=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8');
 assert.match(ui,/<details data-connect-ai-assisted>/);
 assert.match(ui,/<details data-connect-ai-autonomous>/);
 assert.match(ui,/cloud.verifyConnectAISchedulingAdmin\(\)/);
 assert.match(ui,/eligible.length===1/);
 assert.match(ui,/assisted-schedule-admin\.mjs\?v=account-security-1/);
 assert.match(fs.readFileSync('dist/admin/index.html','utf8'),/admin-connect-ai\.js\?v=connect-ai-account-security-1/);
 assert.match(fs.readFileSync('dist/sw.js','utf8'),/account-security-1/);
 const cloud=fs.readFileSync('src/cloud.js','utf8');
 assert.match(cloud,/const allowed=ok\(await sdk.rpc\('neo_admin_access'\)\)/);
 assert.doesNotMatch(cloud.match(/get assistedScheduleAvailable[^\n]+/)[0],/isAdmin/);
});
