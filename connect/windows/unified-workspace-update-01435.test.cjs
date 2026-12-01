const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
const connect=read('Connect.cs'),wa=read('WhatsApp.cs'),update=read('UpdateUi.cs'),video=read('VideoPreview.cs'),profile=read('ConnectProfile.cs');
test('single root and tray, two independent embedded profiles',()=>{
 assert.match(connect,/Application.Run\(host\)/);
 assert.equal((connect.match(/new NotifyIcon\(\)/g)||[]).length,1);
 assert.match(connect,/production.EmbedProfile\(host,environments\)/);
 assert.match(connect,/test.EmbedProfile\(host,environments\)/);
 assert.match(connect,/TopLevel=false;ShowInTaskbar=false/);
 assert.match(connect,/Task.WhenAll\(production.InitializeProfile\(\),test.InitializeProfile\(\)\)/);
 assert.doesNotMatch(connect,/production.Show\(\)|whatsapp.Show\(this\)|Application.Run\(test\)/);
 assert.match(profile,/IsProduction\?Path.Combine\(InstallFolder,"profiles","production"\):InstallFolder/);
});
test('embedded WhatsApp keeps original session and sections',()=>{
 assert.match(connect,/whatsapp.TopLevel=false;whatsapp.ShowInTaskbar=false/);
 assert.match(connect,/whatsappPage.Controls.Add\(whatsapp\)/);
 assert.match(connect,/whatsapp.ResumeSavedSession\(\)/);
 assert.match(wa,/if\(embedded\)\{[\s\S]*?Controls.Add\(tabs\)/);
 assert.match(wa,/ProtectedData.Unprotect/);
});
test('updater drains both environments rather than refusing active background session',()=>{
 const body=update.slice(update.indexOf('async Task InstallUpdate()'));
 assert.doesNotMatch(body,/whatsappOpen/);
 assert.match(body,/updateRequested=true/);
 assert.match(body,/await WaitUpdateIdle\(\)/);
 assert.match(update,/sibling.UpdateOperationsPending\(\)/);
 assert.match(wa,/UpdateOperationsPending[\s\S]*?CampaignDeliveryReceipts\(\).Length!=0/);
 assert.match(body,/updateRequested=false;SetUpdateControls\(true\)/);
 assert.match(body,/UpdateTrust.Verify\(selected/);
 assert.match(body,/UpdateTrust.Matches\(output,selected\)/);
 assert.match(body,/FetchUpdate\("authorize",selected.Version\)/);
 assert.match(body,/handedOff=true;ExitBoth\(\)/);
});
test('no new dispatch, reconnect or video claims while draining',()=>{
 assert.match(connect,/if\(updateRequested\|\|installingUpdate\)return;\s*var lease=await CampaignDispatch\("claim"/);
 assert.match(connect,/if\(updateRequested\|\|installingUpdate\|\|Value\(local,"campaign_worker_enabled"\)/);
 assert.match(connect,/if\(updateRequested\|\|installingUpdate\|\|window==null/);
 assert.match(video,/exiting\|\|installingUpdate\|\|updateRequested\|\|!deviceApproved/);
});

test('workspace icon remains owned by the root until the tray and child forms are closed',()=>{
 assert.match(connect,/using\(var workspaceIcon=Icon.ExtractAssociatedIcon\(Application.ExecutablePath\)\)/);
 assert.doesNotMatch(connect,/host.Icon=production.Icon|sharedTray.Icon=production.Icon/);
 assert.match(connect,/sharedTray.Visible=false;sharedTray.Icon=null;sharedTray.ContextMenuStrip=null;\s*production.CloseProfile\(\);test.CloseProfile\(\)/);
 assert.match(connect,/finally\{sharedTray.Visible=false;sharedTray.Icon=null;sharedTray.ContextMenuStrip=null;menu.Dispose\(\);\}/);
});
