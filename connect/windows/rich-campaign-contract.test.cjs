'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const connect=fs.readFileSync(path.join(__dirname,'Connect.cs'),'utf8');
const whatsapp=fs.readFileSync(path.join(__dirname,'WhatsApp.cs'),'utf8');
const migration=fs.readFileSync(path.join(root,'release/campaign-rich/20261125042000_campaign_rich_staging.sql'),'utf8');
const editor=fs.readFileSync(path.join(root,'dist/admin/campaign-editor.js'),'utf8');
const cloud=fs.readFileSync(path.join(root,'dist/cloud.js'),'utf8');

test('worker oficial e Teste exigem opt-in local e gate remoto',()=>{
  assert.match(connect,/profile\.IsProduction\|\|Environment\.GetEnvironmentVariable\("NEO_CONNECT_CAMPAIGN_WORKER"\)/);
  assert.match(connect,/Value\(local,"campaign_worker_enabled"\)!="1"\|\|!deviceApproved\|\|!SessionReady\(\)/);
  assert.match(connect,/TickRichCampaign\(window,connection\)/);
  assert.match(connect,/neo_campaign_rich_device_v1/);
});
test('worker baixa midia autenticada, JPEG de ate 1 MB e originais sob gate',()=>{
  assert.match(connect,/neo-campaign-images/);
  assert.match(connect,/neo-shop-products/);
  assert.match(connect,/storage\/v1\/object\/authenticated/);
  assert.match(connect,/data\.Length>1048576/);
  assert.match(whatsapp,/DispatchCampaignImageAsync/);
  assert.match(whatsapp,/jpeg\.Length>1048576/);
  assert.match(whatsapp,/action="send_image"/);
});
test('outbox e segura, sequencial e sem repeticao automatica',()=>{
  assert.match(migration,/enabled boolean not null default false/);
  assert.match(migration,/check\(sequence between 1 and 6\)/);
  assert.match(migration,/preceding\.state<>'accepted'/);
  assert.match(migration,/lease_until<now\(\)/);
  assert.match(migration,/state='uncertain'/);
  assert.match(migration,/select job\.\* into m/);
  assert.match(migration,/d\.version='0\.2\.12'/);
  assert.match(migration,/campaign_wa_test_ready/);
});
test('editor so libera multi-blocos via gate rico e confirmacao',()=>{
  assert.match(editor,/gates\.whatsapp_rich\?\.ready===true/);
  assert.match(editor,/rich\?await cloud\.campaignRich\('publish'/);
  assert.match(editor,/cloud\.campaignMediaUpload/);
  assert.match(editor,/if\(\(hasNativeAlbum\(draft.blocks\)\|\|testWA\|\|testApp\|\|channel==='app'&&gates\.app_rich_popup===true\)&&draft\.blocks\.some/);
  assert.match(editor,/draft\.blocks\.some\(b=>b\.type==='file'\)&&!libraryOriginalReady\(\)/);
  const snippet=editor.slice(editor.indexOf('  function libraryOriginalReady(){'),editor.indexOf('  function libraryShareActive('));
  const ready=(channel,testWA,testApp,gates,testGate={})=>new Function('channel','testWA','testApp','gates','testGate',snippet+';return libraryOriginalReady();')(channel,testWA,testApp,gates,testGate);
  assert.equal(ready('whatsapp',true,false,{whatsapp_rich:{originals_enabled:false}}),false);
  assert.equal(ready('whatsapp',true,false,{whatsapp_rich:{originals_enabled:true}}),true);
  assert.equal(ready('whatsapp',false,false,{whatsapp_rich:{originals_enabled:true}}),false);
  assert.equal(ready('app',false,true,{},{rich_popup:false}),false);
  assert.equal(ready('app',false,true,{},{rich_popup:true}),true);
  assert.equal(ready('app',false,false,{app_rich_popup:false}),false);
  assert.match(editor,/block\.type!=='file'\|\|\(gates\.whatsapp_rich\?\.originals_enabled===true/);
  assert.match(cloud,/async campaignRich\(/);
  assert.match(cloud,/async campaignMediaUpload\(/);
});

test('originais exigem transporte privado, opt-in e capacidade do cliente',()=>{
 assert.match(connect,/LoadRichCampaignOriginal/);
 assert.match(connect,/neo-campaign-originals/);
 assert.match(connect,/originals_v1=true/);
 assert.match(connect,/data\.Length>\(mime=="application\/pdf"\?5:50\)\*1024\*1024/);
 assert.match(whatsapp,/DispatchCampaignFileAsync/);
 assert.match(whatsapp,/action="send_file"/);
});

test('0.2.35 advertises video only with verified tools and preserves album and 50 MiB in both operations',()=>{
 const code=require('node:fs').readFileSync(require('node:path').join(__dirname,'Connect.cs'),'utf8');
 for(const action of ['claim','start']){
  const line=code.split('\n').find(line=>line.includes('RichCampaign("'+action+'"'));
  for(const capability of ['originals_v1=true','originals_25mb=true','originals_mov=true','originals_50mb=true','native_video_v1=nativeVideoReady','album_v1=true'])
   require('node:assert/strict').ok(line.includes(capability),action+' '+capability);
 }
 require('node:assert/strict').match(code,/PreviewToolReady\(runtime\)/);
 require('node:assert/strict').match(code,/PrepareNativeCampaignVideo\(bytes\)/);
 require('node:assert/strict').match(code,/blocked_reason=.*video_conversion/);
});

// Regression: preview polling used to mark the converter busy before the campaign claim.
test('campaigns claim before preview polling and converter reservations span both profiles',()=>{
 const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
 const connect=fs.readFileSync(path.join(__dirname,'Connect.cs'),'utf8');
 const preview=fs.readFileSync(path.join(__dirname,'VideoPreview.cs'),'utf8');
 const tick=connect.slice(connect.indexOf('async Task Tick()'));
 assert.ok(tick.indexOf('await TickCampaignDispatch();')>=0);
 assert.ok(tick.indexOf('await TickCampaignDispatch();')<tick.indexOf('TickVideoPreview();'));
 const rich=connect.slice(connect.indexOf('async Task TickRichCampaign('),connect.indexOf('Dictionary<string,object> remoteReconnect;'));
 assert.match(preview,/static readonly SemaphoreSlim videoConverterGate=new SemaphoreSlim\(1,1\)/);
 assert.match(rich,/converterReserved=await videoConverterGate\.WaitAsync\(2000\)/);
 assert.match(rich,/nativeVideoReady=converterReserved&&/);
 assert.ok(rich.indexOf('videoConverterGate.WaitAsync(2000)')<rich.indexOf('RichCampaign("claim"'));
 assert.ok(rich.indexOf('RichCampaign("finish"')<rich.indexOf('videoConverterGate.Release()'));
 assert.match(rich,/finally\{if\(converterReserved\)videoConverterGate\.Release\(\);\}/);
 const poll=preview.slice(preview.indexOf('async Task TickVideoPreview()'));
 assert.ok(poll.indexOf('videoConverterGate.Wait(0)')<poll.indexOf('videoPreviewBusy=true'));
 assert.ok(poll.indexOf('videoConverterGate.Wait(0)')<poll.indexOf('VideoPreviewRpc("claim"'));
 assert.match(poll,/finally\{[\s\S]*videoPreviewBusy=false;\s*videoConverterGate.Release\(\);/);
 const install=preview.slice(preview.indexOf('async Task PrepareVideoTools()'),preview.indexOf('bool PreviewToolReady('));
 assert.match(install,/videoConverterGate.Wait\(0\)/);
 assert.match(install,/provisioningVideoTools=false;videoConverterGate.Release\(\)/);
});
