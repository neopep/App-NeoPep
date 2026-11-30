const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('dist/admin/admin-connect.js','utf8');
const status=new Function(source.slice(0,source.indexOf('function mountNeoConnect'))+'return connectComputerStatus')();
test('Windows heartbeat and actual WhatsApp connection are independent',()=>{
 const now=Date.parse('2026-11-30T12:00:00Z');
 const seen=ms=>new Date(now-ms).toISOString();
 const device={id:'fixture',state:'approved',last_seen:seen(100)};
 const session={device_id:'fixture',status:'connected',last_seen_at:seen(200)};
 assert.deepEqual(status(device,[session],now),{online:true,whatsapp:true,whatsappState:'connected'});
 for(const change of [{last_seen_at:seen(70000)},{last_seen_at:seen(-1)},{device_id:'other'},{status:'revoked'},{status:'unknown'}])
  assert.deepEqual(status(device,[{...session,...change}],now),{online:true,whatsapp:false,whatsappState:'unknown'});
 assert.deepEqual(status(device,[{...session,status:'disconnected'}],now),{online:true,whatsapp:false,whatsappState:'disconnected'});
 assert.deepEqual(status(device,[{device_id:'fixture',connected:true,last_seen:seen(100)}],now),{online:true,whatsapp:false,whatsappState:'unknown'});
 assert.deepEqual(status({...device,last_seen:seen(70000)},[session],now),{online:false,whatsapp:false,whatsappState:'unknown'});
 assert.deepEqual(status({...device,state:'revoked'},[session],now),{online:false,whatsapp:false,whatsappState:'unknown'});
});
test('overview uses the real health action and never the simulation snapshot as WhatsApp evidence',()=>{
 assert.match(source,/Promise\.all\(\[rpc\('health'\),rpc\('wa_reconnect_status',\{\}\)/);
 assert.match(source,/renderHeartbeat\(result\[4\]\)/);
 assert.doesNotMatch(source,/renderHeartbeat\(snapshot\)/);
 assert.match(source,/Date\.parse\(data\?\.server_now\)/);
 assert.match(source,/renderHeartbeat\(null\)/);
});

test('remote reconnect shows queued state and confines requests to approved owned devices',()=>{
 assert.match(source,/d\.id===id&&d\.owner_id===owner&&d\.state==='approved'/);
 assert.match(source,/rpc\('wa_reconnect_request',\{id,request_id:request\.id,\.\.\.\(command==='sync_groups'\?\{command\}:\{\}\)\}\)/);
 assert.match(source,/\['queued','claimed'\]\.includes\(command\.state\)/);
 assert.match(source,/Solicitação expirada/);
 assert.match(source,/Aguarde a confirmação do Connect/);
});
