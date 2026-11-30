const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const connect=fs.readFileSync(path.join(__dirname,'Connect.cs'),'utf8'),wa=fs.readFileSync(path.join(__dirname,'WhatsApp.cs'),'utf8');
test('album worker stages all photos and does not advertise in production',()=>{
 assert.match(connect,/album_v1=!profile.IsProduction/g);
 assert.match(connect,/kind=="album"&&!profile.IsProduction/);
 assert.match(connect,/await LoadRichCampaignJpeg\("neo-campaign-images",Value\(row,"media_path"\)\)/);
 assert.match(connect,/await window.DispatchCampaignAlbumAsync/);
 assert.match(connect,/album_receipt=albumReceipt/);
 assert.match(wa,/if\(environment.IsProduction\|\|!CampaignSessionReady/);
});
test('album waits for all distinct child receipts; partial is uncertain',()=>{
 assert.match(wa,/media.Length==automatedAlbumCount/);
 assert.match(wa,/!seen.Add\(id\)/);
 assert.match(wa,/if\(automatedAlbumReceipt!=null&&!accepted\)outcome="uncertain"/);
 assert.match(wa,/action="send_album"/);
});

test('controlled disconnect does not revoke or delete the saved vault',()=>{
 const body=wa.slice(wa.indexOf('async void SimulateConnectionLoss()'),wa.indexOf('internal void ShutdownSession()'));
 assert.match(body,/deliveryReceipts.Count!=0/);
 assert.match(body,/StopBridge\(\)/);
 assert.match(body,/generation==stoppedGeneration/);
 assert.match(body,/TimeSpan.FromMinutes\(5\)/);
 assert.match(body,/ConnectSession\(\)/);
 assert.doesNotMatch(body,/WriteVault\(null\)|Disconnect\(\)|File.Delete|revoked/);
});
