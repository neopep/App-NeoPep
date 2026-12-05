const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const width of [320,375,430,1280])for(const theme of ['light','dark']){
   const page=await browser.newPage({viewport:{width,height:800}});
   await page.setContent('<html data-theme="'+theme+'"><meta name="viewport" content="width=device-width"><main><div class="neo-campaign-toolbar"></div></main>');
   for(const sheet of ['dist/style.css','dist/admin/connect-ui.css'])await page.addStyleTag({path:path.resolve(sheet)});
   await page.addScriptTag({path:path.resolve('dist/admin/admin-connect-ai.js')});
   await page.evaluate(()=>window.NeoAdminConnectAI.mount(document.querySelector('main')));
   await page.locator('[data-connect-ai-open]').click();
   const dialog=page.locator('dialog');
   assert.equal(await dialog.locator('[data-connect-ai-autonomous]').count(),1);
   assert.equal(await dialog.locator('.neo-ai-card').count(),8);
   assert.ok(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth));
   const card=dialog.getByRole('button',{name:'Instalação e integrações',exact:true});
   await card.focus();await page.keyboard.press('Enter');
   await dialog.getByRole('heading',{name:'Instalação e integrações'}).waitFor();
   assert.ok(await dialog.evaluate(element=>element.scrollWidth<=element.clientWidth));
   await dialog.getByRole('button',{name:'← Visão geral'}).click();
   assert.equal(await card.evaluate(element=>document.activeElement===element),true);
   if(process.env.NEO_SCREENSHOTS)await page.screenshot({path:path.join(process.env.NEO_SCREENSHOTS,width+'-'+theme+'.png')});
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('[data-connect-ai-open]').evaluate(element=>document.activeElement===element),true);
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
