const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium,devices}=require('playwright');
const source=fs.readFileSync('src/app.js','utf8');
const renderer=source.slice(source.indexOf('let campaignOwner=null'),source.indexOf('// A campanha de homologação usa'));
const output=process.env.NEO_CAMPAIGN_SCREENSHOTS;
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [name,profile,theme] of [
   ['iphone-x',devices['iPhone X'],'dark'],
   ['iphone-13-landscape',devices['iPhone 13 landscape'],'light'],
   ['android',devices['Pixel 5'],'light'],
   ['desktop',{viewport:{width:1440,height:900}},'dark']
  ]){
   const page=await browser.newPage(profile);
   await page.setContent(`<!doctype html><html data-theme="${theme}" lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body></body></html>`);
   await page.addStyleTag({path:'dist/style.css'});
   await page.addScriptTag({content:`
    const mode='cloud',demo=false,sessionLoading=false,recoveryFlow=false,arrivalReady=true,page='inicio',busy=false,formDirty=false;
    const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
    const calls=[];
    const image = 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><rect width="600" height="400" fill="#466781"/><circle cx="300" cy="200" r="110" fill="#a9bed4"/></svg>');
    const blocks=[1,2,3].map(i=>({type:'image',media_path:'00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-00000000000'+i+'.jpg',text:'Legenda fictícia '+i}));
    const Cloud={user:{id:'fixture'},onboardingComplete:true,campaignImageURL:async()=>image,campaignVisit:async(action,id)=>{
     calls.push([action,id]);
     if(action==='next')return {impression:'fixture',title:'Título administrativo privado',blocks};
     return true;
    }};
    ${renderer}
    syncCampaign();`});
   const dialog=page.getByRole('dialog',{name:'Campanha NeoPep'});
   await dialog.waitFor();
   assert.doesNotMatch(await dialog.innerText(),/Título administrativo/);
   assert.equal(await dialog.locator('.neo-campaign-image-gallery section').count(),3);
   const image=dialog.locator('img').first();
   await image.evaluate(el=>el.decode());
   const bounds=await image.boundingBox();
   assert.ok(bounds.width>200&&bounds.height>100);
   assert.equal(await image.evaluate(el=>getComputedStyle(el).objectFit),'contain');
   assert.equal(await dialog.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);
   assert.deepEqual(await page.evaluate(()=>calls.map(row=>row[0])),['next','displayed']);
   if(output)await page.screenshot({path:path.join(output,name+'-'+theme+'.png'),animations:'disabled'});
   await dialog.getByRole('button',{name:'Fechar campanha'}).click();
   await dialog.waitFor({state:'detached'});
   await page.close();
   console.log(name,theme,'ok');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
