const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [profile,theme] of [[devices['iPhone 13'],'dark'],[devices['iPhone 13 landscape'],'light'],[{viewport:{width:1280,height:800}},'light']]){
   const page=await browser.newPage(profile);
   await page.route('https://shop.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><main></main>'}));
   await page.route('https://shop.test/admin/**',route=>{
    if(new URL(route.request().url()).pathname==='/admin/admin.js'){
     return route.fulfill({contentType:'text/javascript',body:fs.readFileSync('dist/admin/admin.js','utf8')});
    }
    return route.fulfill({contentType:'text/html',body:`<h1 id="adminTitle"></h1><p id="adminStatus"></p><button id="adminRefresh"></button><nav id="adminTabs" hidden></nav><main id="adminContent"></main>
     <script>
      window.NEO_CONFIG={supabaseUrl:'https://fixture.invalid'};
      window.NeoCore={escape:String};
      window.NeoCloud={configured:true,user:{id:'fixture-admin'},init:async()=>({id:'fixture-admin'}),adminSummary:async()=>({}),shopProductInstallments:async()=>({}),shopPaymentIntegration:async()=>({active_environment:'test',environments:{test:{configured:true}}})};
     </script><script src="/admin/admin.js"></script>`});
   });
   await page.goto('https://shop.test/');
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
   await page.addStyleTag({path:path.resolve('dist/style.css')});
   await page.addScriptTag({path:path.resolve('dist/shop-core.js')});
   await page.evaluate(()=>{
    const p={id:'11111111-2222-4333-8444-555555555555',name:'Produto fictício',description:'',category:'Teste',price_cents:50000,stock:10,active:true,offer:{original_price_cents:50000,price_cents:40000,unit_discount_cents:10000}};
    let items=[];
    window.requestedAmounts=[];
    window.NeoCloud={
     shop:async (action,payload)=>{
      if(action==='catalog')return {products:[p],cart:items,can_manage:true,promotions_ready:true,settings:{shipping_ready:true,shipping_cents:1000}};
      if(action==='cart')return items=payload.items;
      if(action==='manage_orders')return [];
      if(action==='quote'){
       const quantity=items[0]?.quantity||0;
       return {items:items.map(item=>({...item,unit_price_cents:50000})),subtotal_cents:50000*quantity,shipping_ready:true,shipping_cents:1000,total_cents:40000*quantity+1000,discount_cents:10000*quantity,discounts:[{name:'Black Friday',unit_discount_cents:10000,amount_cents:10000*quantity}]};
      }
      if(action==='product_detail')return {product:{...p}};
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
   const detail=page.locator('.shop-detail');
   const traditional=await detail.innerHTML();
   await page.evaluate(async()=>{
    NeoShop.openCampaignProduct('11111111-2222-4333-8444-555555555555',ctx.user);
    await NeoShop.load(true);
   });
   assert.equal(await detail.innerHTML(),traditional,'same authorized product renders the same details from either entry');
   const productInstallments=page.locator('.shop-detail [data-installment-amount="40000"]');
   await productInstallments.locator('summary').click();
   await productInstallments.getByRole('button',{name:/2x.*sem juros/}).click();
   await productInstallments.locator('details:not([open])').waitFor();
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
   await page.getByRole('button',{name:'Configurações da loja e do Mercado Pago'}).click();
   await page.frameLocator('.shop-payment-settings-dialog iframe').locator('[data-admin-payment]').waitFor({timeout:5000});
   await page.getByRole('button',{name:'Fechar configurações'}).click();
   console.log(theme,geometry.vw,geometry.vh,'modal, promoção, parcelas e engrenagem validada com fixtures');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
