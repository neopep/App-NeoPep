const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const id='11111111-0000-4000-8000-000000000001';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [name,options] of [['desktop',{}],['celular',devices['iPhone 13']]]){
   const page=await browser.newPage(options);
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/vitrine/')return route.fulfill({contentType:'text/html',body:fs.readFileSync('dist/vitrine/index.html')});
    if(url.pathname==='/vitrine/legacy-product-link.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('dist/vitrine/legacy-product-link.js')});
    if(url.pathname==='/')return route.fulfill({body:'Destino autenticado simulado'});
    return route.abort();
   });
   await page.goto('https://fixture.test/vitrine/?produto='+id);
   await page.waitForURL('https://fixture.test/?produto='+id+'#loja');
   assert.match(await page.locator('body').textContent(),/Destino autenticado/);
   await page.goto('https://fixture.test/vitrine/');
   assert.equal(await page.getByRole('link',{name:'Abrir loja'}).getAttribute('href'),'/#loja');
   await page.close();
   console.log(name+' aprovado');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
