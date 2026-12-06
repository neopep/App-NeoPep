const {test}=require('node:test'),assert=require('node:assert/strict');
test('Windows indicators require ownership and a fresh heartbeat, preserve missing counts and scope commands',async()=>{
 const {windowsIndicators}=await import('../dist/admin/connect-ai-indicators.mjs');
 const approved={owner_id:'owner',state:'approved',last_seen:'2026-12-06T12:00:00Z'};
 const health={server_now:'2026-12-06T12:00:10Z',
  devices:[{...approved,id:'local',version:'0.2.39'},{...approved,id:'other',owner_id:'other'},{...approved,id:'old',last_seen:'2026-12-06T11:50:00Z'}],
  connections:[{device_id:'local',last_seen_at:approved.last_seen,status:'connected'},{device_id:'old',last_seen_at:approved.last_seen,status:'connected'}]};
 const data=windowsIndicators(health,[{device_id:'local',group_count:0},{device_id:'local'},{device_id:'other',group_count:25}],
  [{device_id:'other',state:'connected'},{device_id:'local',state:'claimed',command:'sync_groups'}],'owner');
 assert.equal(data.length,2);
 assert.equal(data[0].version,'0.2.39');
 assert.deepEqual(data[0].links.map(row=>row.count),[0,null]);
 assert.equal(data[0].whatsapp,'Conectado');
 assert.equal(data[0].command.state,'Em execução');
 assert.equal(data[1].online,false);
 assert.match(data[1].whatsapp,/Sem conexão recente/);
 assert.equal(data[1].command,null);
});
test('biometric enrollment is independent of device capability and rejects account switches',async()=>{
 const {biometricIndicators}=await import('../dist/admin/connect-ai-indicators.mjs');
 const cloud={user:{id:'owner'},accountBiometricPilot:async()=>({status:async()=>({registered:true})})};
 assert.equal((await biometricIndicators(cloud)).registered,true);
 cloud.accountBiometricPilot=async()=>({status:async()=>{cloud.user={id:'other'};return {registered:true};}});
 await assert.rejects(biometricIndicators(cloud),/account_changed/);
});
