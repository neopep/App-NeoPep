const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('dist/admin/admin-connect.js','utf8');
const status=new Function(source.slice(0,source.indexOf('function mountNeoConnect'))+'return connectComputerStatus')();
test('Windows heartbeat and a current WhatsApp session are independent',()=>{
 const now=Date.parse('2026-11-30T12:00:00Z');
 const seen=ms=>new Date(now-ms).toISOString();
 const device={id:'fixture',state:'approved',last_seen:seen(100)};
 const session={device_id:'fixture',connected:true,last_seen:seen(200)};
 assert.deepEqual(status(device,[session],now),{online:true,whatsapp:true});
 for(const change of [{last_seen:seen(70000)},{last_seen:seen(-1)},{device_id:'other'},{connected:false}])
  assert.deepEqual(status(device,[{...session,...change}],now),{online:true,whatsapp:false});
 assert.deepEqual(status({...device,last_seen:seen(70000)},[session],now),{online:false,whatsapp:false});
});
