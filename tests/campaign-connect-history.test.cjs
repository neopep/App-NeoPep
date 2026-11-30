const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('dist/admin/campaign-editor.js','utf8');
const snippet=source.slice(source.indexOf(' function campaignConnectView('),source.indexOf(' function mountCampaignConnectStatus('));
const grouping=source.slice(source.indexOf(' function richHistoryGroups('),source.indexOf(' const states={eligible:'));
const {campaignConnectView,richHistoryGroups}=new Function(snippet+grouping+'return {campaignConnectView,richHistoryGroups};')();
const now=Date.parse('2026-11-30T12:00:00Z'),seen=n=>new Date(now-n).toISOString();
const health={server_now:seen(0),devices:[{id:'a',label:'Fixture',state:'approved',last_seen:seen(500)}],connections:[{device_id:'a',status:'connected',last_seen_at:seen(1000)}]};
const view=(h=health,c=[],elapsed=0)=>campaignConnectView(h,c,elapsed)[0];
test('campaign Connect status requires fresh actual matching health and unique binding',()=>{
 assert.equal(view().whatsapp,'connected');
 assert.equal(view(health,[],70000).online,false);
 assert.equal(view(health,[],70000).whatsapp,'unknown');
 assert.equal(view({...health,connections:[{...health.connections[0],status:'disconnected'}]}).whatsapp,'disconnected');
 assert.equal(view({...health,connections:[...health.connections,...health.connections]}).canRequest,false);
 assert.equal(view({...health,connections:[{...health.connections[0],device_id:'b'}]}).whatsapp,'unknown');
 assert.equal(view(health,null).canRequest,false);
 assert.equal(view(health,[{device_id:'a',state:'claimed',expires_at:new Date(now+60000).toISOString()}]).canRequest,false);
 assert.equal(view(health,[{device_id:'a',state:'claimed',expires_at:seen(1)}]).command,'expired');
 assert.equal(view({...health,connections:[{...health.connections[0],status:'revoked'}]}).canRequest,false);
 assert.deepEqual(campaignConnectView(null,[]),[]);
});
test('rich history separates groups and batches, including unknown historical groups',()=>{
 const rows=[{batch_id:'b',id:'1',connection_id:'c',group_jid:'A'},{batch_id:'b',id:'2',connection_id:'c',group_jid:'B'},{batch_id:'b',id:'3',connection_id:'c',group_jid:'A'},{batch_id:'b2',id:'4',connection_id:'c',group_jid:'A'}];
 assert.deepEqual(richHistoryGroups(rows).map(g=>g.rows.length),[2,1,1]);
 assert.equal(richHistoryGroups([{id:'1',batch_id:'b'},{id:'2',batch_id:'b'}]).length,2);
});
