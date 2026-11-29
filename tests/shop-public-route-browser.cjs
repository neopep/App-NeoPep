// Playwright + Chromium. Static files and a synthetic RPC, with all network intercepted.
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const origin='https://example.test';
const id='11111111-0000-4000-8000-000000000001';
const files=new Map([
 ['/vitrine/','vitrine/index.html'],['/vitrine/catalogue.js','vitrine/catalogue.js'],
 ['/core.js','core.js'],['/shop-core.js','shop-core.js'],['/shop.js','shop.js'],
 ['/appearance.js','appearance.js'],['/style.css','style.css'],['/assets/logo-neopep.png','assets/logo-neopep.png']
]);
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote']});
 try{
  for(const [label,settings] of [['desktop',{viewport:{width:1280,height:800}}],['celular',devices['iPhone 13']]]){
   const page=await browser.newPage(settings);
   const images=await page.evaluate(()=>['red','green'].map(color=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,8,8);
    return canvas.toDataURL('image/jpeg').split(',')[1];
   }));
   const reads=[];
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin==='https://fixture.supabase.co'){
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'apikey,content-type','access-control-allow-methods':'POST'};
     if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
     if(url.pathname.endsWith('/neo_public_shop_gallery')){
      assert.equal(route.request().postDataJSON().p_id,id);
      return route.fulfill({json:images,headers});
     }
     assert.ok(url.pathname.endsWith('/neo_public_shop_information'));
     reads.push(route.request().postDataJSON().p_id);
     return route.fulfill({json:{items:[{id,name:'Caderno fictício',category:'Papelaria',description:'Papel pautado.'}]},headers});
    }
    if(url.origin!==origin&&url.origin!=='http://localhost')return route.abort();
    if(url.pathname==='/config.js')return route.fulfill({contentType:'text/javascript',
     body:'window.NEO_CONFIG={publicStoreEnabled:true,supabaseUrl:"https://fixture.supabase.co",supabasePublishableKey:"sb_publishable_fixture"};'});
    const file=files.get(url.pathname);
    if(!file)return route.abort();
    return route.fulfill({contentType:types[path.extname(file)],body:fs.readFileSync(path.resolve(__dirname,'../dist',file))});
   });
   await page.goto(origin+'/vitrine/');
   await page.getByRole('heading',{name:'Caderno fictício'}).waitFor();
   await page.getByLabel('Buscar produtos').fill('sem resultado');
   await page.getByRole('button',{name:'Buscar',exact:true}).click();
   assert.equal(await page.getByRole('heading',{name:'Caderno fictício'}).count(),0);
   await page.getByLabel('Buscar produtos').fill('Caderno');
   await page.getByRole('button',{name:'Buscar',exact:true}).click();
   await page.getByRole('button',{name:'Ver Caderno fictício'}).click();
   await page.getByText('Papel pautado.').waitFor();
   assert.match(page.url(),new RegExp('produto='+id));
   assert.deepEqual(reads,[null,id]);
   await page.getByRole('button',{name:'Ver foto 2'}).click();
   const photo=page.locator('.shop-detail-photo img');
   assert.equal(await photo.getAttribute('src'),'data:image/jpeg;base64,'+images[1]);
   await photo.evaluate(img=>img.decode());
   assert.equal(await page.locator('[data-shop=buy],[data-shop=add]').count(),0);
   assert.equal(await page.getByRole('link',{name:'Entrar na conta'}).getAttribute('href'),'/?produto='+id+'&vitrine=1#loja');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   assert.ok(await page.getByRole('link',{name:'Link direto do produto'}).isVisible());
   const beforeDemo=reads.length;
   await page.goto('http://localhost/vitrine/?demo=1');
   await page.getByText('Prévia local com itens fictícios.').waitFor();
   assert.equal(await page.getByRole('link',{name:'Entrar na conta'}).count(),0);
   await page.getByLabel('Tema').selectOption('dark');
   assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
   await page.getByLabel('Tema').selectOption('light');
   assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
   await page.getByRole('button',{name:'Ver Caderno fictício'}).click();
   await page.getByText('Caderno pautado de demonstração.').waitFor();
   assert.equal(new URL(page.url()).searchParams.get('demo'),'1');
   assert.equal(reads.length,beforeDemo);
   await page.close();
   console.log(label+' aprovado');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
