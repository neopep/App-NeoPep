const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [host,width,enabled] of [['app.neopep.com.br',1440,true],['app.neopep.com.br',375,true],['teste.app.neopep.com.br',375,false]]){
   const page=await browser.newPage({viewport:{width,height:812}});
   try{
    const origin='https://'+host;
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html',
     body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><section><div class="neo-campaign-toolbar">Campanhas</div></section>'}));
    const query=new URLSearchParams({client_id:'fixture',scope:'campaigns:read campaigns:drafts campaigns:media campaigns:app-drafts'});
    await page.goto(origin+'/admin/?'+new URLSearchParams({connectAiRequest:query.toString(),connectAiCsrf:'synthetic',connectAiExpires:'123'}));
    await page.addStyleTag({path:path.join(__dirname,'../dist/style.css')});
    await page.addScriptTag({path:path.join(__dirname,'../dist/admin/admin-connect-ai.js')});
    await page.evaluate(()=>{
     window.approvals=[];
     window.NeoCloud={connectAIAvailable:true,approveConnectAI:async(...args)=>{
      window.approvals.push(args);throw Error('fixture without navigation');
     }};
     window.NeoAdminConnectAI.mount(document.querySelector('section'));
    });
    const panel=page.locator('[data-connect-ai-consent]');
    const button=panel.getByRole('button');
    assert.ok(await panel.isVisible());
    assert.equal(await button.isEnabled(),enabled);
    assert.deepEqual(await page.evaluate(()=>window.approvals),[]);
    const box=await button.boundingBox();
    assert.ok(box.x>=0&&box.x+box.width<=width);
    if(enabled){
     await button.click();
     assert.equal((await page.evaluate(()=>window.approvals))[0][3],'approve_app_media');
    }
   }finally{await page.close();}
  }
  process.stdout.write('Consentimento: Chromium desktop 1440 e mobile 375, incluindo recusa em Teste.\n');
 }finally{await browser.close();}
})().catch(error=>{process.stderr.write(String(error.stack||error)+'\n');process.exitCode=1;});
