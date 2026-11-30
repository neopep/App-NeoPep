const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const desktop={viewport:{width:1280,height:800}};
  const pixel=devices['Pixel 5'];
  const profiles=[
   ['iPhone emulado',devices['iPhone 13'],'dark'],
   ['iPhone paisagem emulado',devices['iPhone 13 landscape'],'light'],
   ['Android emulado',pixel,'light'],
   ['WhatsApp emulado',{...pixel,userAgent:pixel.userAgent+' WhatsApp/2.26'},'dark'],
   ['Desktop Chromium',desktop,'light'],
   ['Edge emulado',{...desktop,userAgent:'Mozilla/5.0 Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0'},'dark']
  ];
  for(const [label,profile,theme] of profiles){
   const page=await browser.newPage(profile);
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.route('https://shop.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><main></main>'}));
   await page.route('https://shop.test/style.css',route=>route.fulfill({contentType:'text/css',body:fs.readFileSync('dist/style.css','utf8')}));
   await page.route('https://shop.test/admin/**',route=>{
    if(new URL(route.request().url()).pathname==='/admin/admin.js'){
     return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('dist/admin/admin.js','utf8')});
    }
    return route.fulfill({contentType:'text/html',body:`<!doctype html><html data-theme="${theme}"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="app"><main><h1 id="adminTitle"></h1><p id="adminStatus"></p><button id="adminRefresh"></button><nav id="adminTabs" hidden></nav><div id="adminContent"></div></main></div>
     <script>
      window.NEO_CONFIG={supabaseUrl:'https://fixture.invalid'};
      window.NeoCore={escape:String};
      window.NeoCloud={configured:true,user:{id:'fixture-admin'},init:async()=>({id:'fixture-admin'}),adminSummary:async()=>({}),shopProductInstallments:async()=>({}),sellerTariffs:async()=>({}),shopPaymentIntegration:async()=>({active_environment:'test',environments:{test:{configured:true}}})};
     </script><script src="/admin/admin.js"></script>`});
   });
   await page.goto('https://shop.test/');
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   await page.addStyleTag({path:path.resolve('dist/style.css')});
   await page.addScriptTag({path:path.resolve('dist/shop-core.js')});
   await page.evaluate(()=>{
    const p={id:'11111111-2222-4333-8444-555555555555',name:'Produto fictício',description:'Descrição fictícia completa',category:'Teste',price_cents:50000,stock:10,active:true,offer:{original_price_cents:50000,price_cents:40000,unit_discount_cents:10000}};
    let items=[];
    window.requestedAmounts=[];
    window.detailReads=0;
    window.shopTimers=[];
    const {setInterval:register}=window;
    window.setInterval=(fn,ms,...args)=>ms===60000?window.shopTimers.push(fn):register(fn,ms,...args);
    window.NeoCloud={
     shop:async (action,payload)=>{
      if(action==='catalog')return {products:[window.partialCatalog?{id:p.id,active:true}:{...p}],cart:items,can_manage:true,promotions_ready:true,settings:{shipping_ready:true,shipping_cents:1000}};
      if(action==='product_detail'){window.detailReads++;return {product:{...p}};}
      if(action==='cart')return items=payload.items;
      if(action==='manage_orders')return [];
      if(action==='quote'){
       const quantity=items[0]?.quantity||0;
       return {items:items.map(item=>({...item,unit_price_cents:50000})),subtotal_cents:50000*quantity,shipping_ready:true,shipping_cents:1000,total_cents:40000*quantity+1000,discount_cents:10000*quantity,discounts:[{name:'Black Friday',unit_discount_cents:10000,amount_cents:10000*quantity}]};
      }
      return {};
     },
     shopAddress:async()=>[{id:'fixture',state:'SP'}],
     shopInstallments:async(action,payload)=>action==='read'?window.NeoCloud.shopInstallmentQuotes(payload):{},
     shopInstallmentQuotes:async({amounts})=>{
      requestedAmounts.push(amounts);
      return {enabled:true,quotes:[40000,41000,81000].filter(amount=>amounts.includes(amount)).map(amount=>({amount_cents:amount,expires_at:new Date(Date.now()+60000).toISOString(),rows:[{method:'visa',installments:2,total_cents:amount,installment_cents:amount/2,buyer_rate:0}]}))};
     }
    };
   });
   await page.addScriptTag({path:path.resolve('dist/shop.js')});
   const open=account=>page.evaluate(async account=>{window.ctx={cloud:true,user:{id:account}};document.querySelector('main').innerHTML=NeoShop.view(ctx);await NeoShop.load(true);},account);
   await open('synthetic');
   const modal=page.getByRole('dialog',{name:/Compre com segurança/});
   await modal.waitFor();
   const geometry=await modal.evaluate(el=>{const r=el.getBoundingClientRect(),close=el.querySelector('.shop-security-close').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,closeRight:close.right,backdrop:getComputedStyle(el,'::backdrop').backgroundColor};});
   assert.ok(Math.abs(geometry.x+geometry.w/2-geometry.vw/2)<=1,JSON.stringify(geometry));
   assert.ok(Math.abs(geometry.y+geometry.h/2-geometry.vh/2)<=1,JSON.stringify(geometry));
   assert.ok(geometry.y>=15&&geometry.x>=15&&geometry.closeRight<=geometry.x+geometry.w-10);
   assert.notEqual(geometry.backdrop,'rgba(0, 0, 0, 0)');
   await modal.getByRole('button',{name:'Continuar comprando'}).click();
   await modal.waitFor({state:'hidden'});
   await page.getByText(/100,00 por unidade/).first().waitFor();
   await page.locator('[data-shop="detail"]').first().click();
   await page.getByText(/100,00 por unidade/).first().waitFor();
   const internal=await page.locator('.shop-detail').innerHTML();
   await page.evaluate(async()=>{
    window.partialCatalog=true;
    NeoShop.openCampaignProduct('11111111-2222-4333-8444-555555555555',ctx.user);
    await NeoShop.load(true);
   });
   assert.equal(await page.locator('.shop-detail').innerHTML(),internal);
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>detailReads>=2);
   await page.locator('.shop-detail-copy').getByText('Descrição fictícia completa').waitFor();
   await page.waitForFunction(()=>!document.querySelector('.shop-detail [data-shop=buy]').disabled);
   await page.evaluate(()=>shopTimers[0]());
   await page.waitForFunction(()=>detailReads>=3);
   assert.equal(await page.locator('.shop-detail').innerHTML(),internal);
   const productInstallments=page.locator('.shop-detail [data-installment-amount="40000"]');
   await productInstallments.locator('summary').click();
   await productInstallments.getByRole('button',{name:/2x.*sem juros/}).click();
   await productInstallments.locator('details:not([open])').waitFor();
   await page.evaluate(()=>{window.partialCatalog=false;});
   await page.locator('[data-shop="buy"]').first().click();
   await page.locator('.shop-grand').getByText(/410,00/).first().waitFor({timeout:5000});
   await page.locator('[data-installment-scope="cart"] summary').getByText(/^2x de/).first().waitFor({timeout:5000});
   await page.locator('[data-shop="add"]').first().click();
   await page.locator('.shop-grand').getByText(/810,00/).first().waitFor({timeout:5000});
   await page.getByText(/Black Friday.*100,00 por unidade/).first().waitFor();
   assert.match(await page.locator('.shop-saving').first().textContent(),/200,00/);
   assert.ok(await page.evaluate(()=>requestedAmounts.some(amounts=>amounts.includes(81000))));
   await page.locator('[data-installment-amount="81000"] summary').getByText(/405,00/).first().waitFor({timeout:5000});
   await open('another-synthetic');
   await modal.getByRole('button',{name:'Fechar aviso'}).click();
   await modal.waitFor({state:'hidden'});
   await page.getByRole('button',{name:'Gerenciar',exact:true}).click();
   const gear=page.getByRole('button',{name:'Configurações da loja e do Mercado Pago'});
   assert.equal(await gear.locator('svg').count(),1);
   const header=await page.locator('.shop-admin-title').boundingBox();
   const control=await gear.boundingBox();
   assert.ok(Math.abs(header.x+header.width-control.x-control.width)<2);
   await gear.click();
   const panel=page.locator('.shop-payment-settings-dialog');
   const frame=page.frameLocator('.shop-payment-settings-dialog iframe');
   const sections=frame.locator('.shop-payment-sections > details');
   await frame.locator('[data-admin-payment]').waitFor({state:'attached'});
   assert.equal(await sections.count(),5);
   assert.equal(await frame.locator('.shop-payment-sections > details[open]').count(),0);
   const first=sections.nth(0).locator('summary');
   await first.press('Enter');
   const payment=frame.locator('[data-admin-payment] > .card');
   await payment.getByLabel('Access Token').fill('fixture-only');
   assert.equal(await payment.evaluate(element=>getComputedStyle(element).borderTopWidth),'0px');
   assert.equal(await panel.evaluate(element=>getComputedStyle(element).borderTopWidth),'0px');
   await sections.nth(1).locator('summary').click();
   assert.equal(await frame.locator('.shop-payment-sections > details[open]').count(),2);
   await first.click();
   assert.equal(await frame.locator('.shop-payment-sections > details[open]').count(),1);
   await first.click();
   assert.equal(await payment.getByLabel('Access Token').inputValue(),'fixture-only');
   await page.getByRole('button',{name:'Fechar configurações'}).click();
   await panel.waitFor({state:'detached'});
   assert.deepEqual(errors,[]);
   console.log(label,theme,geometry.vw,geometry.vh,'modal, promoção, parcelas e engrenagem validada com fixtures');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
