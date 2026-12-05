const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('stage04 UI is additive and closed by default',()=>{
 const ui=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8'),config=fs.readFileSync('dist/config.js','utf8');
 for(const id of ['assisted','autonomous','management'])assert.ok(ui.includes('<details data-connect-ai-'+id+'>'));
 for(const name of ['autonomousNativeSchedulingEnabled','campaignManagementV82Enabled'])assert.match(config,new RegExp(name+': false'));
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
