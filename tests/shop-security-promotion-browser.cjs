const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [profile,theme] of [[devices['iPhone 13'],'dark'],[devices['iPhone 13 landscape'],'light'],[{viewport:{width:1280,height:800}},'light']]){
   const page=await browser.newPage(profile);
   await page.route('https://shop.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><main></main>'}));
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
      if(action==='catalog')return {products:[p],cart:items,promotions_ready:true,settings:{shipping_ready:true,shipping_cents:1000}};
      if(action==='cart')return items=payload.items;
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
      return {enabled:true,quotes:[41000,81000].filter(amount=>amounts.includes(amount)).map(amount=>({amount_cents:amount,expires_at:new Date(Date.now()+60000).toISOString(),rows:[{method:'visa',installments:2,total_cents:amount,installment_cents:amount/2,buyer_rate:0}]}))};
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
   await modal.getByRole('button',{name:'Entendi, continuar comprando'}).click();
   await modal.waitFor({state:'hidden'});
   await page.getByText(/100,00 por unidade/).first().waitFor();
   await page.locator('[data-shop="detail"]').first().click();
   await page.getByText(/100,00 por unidade/).first().waitFor();
   await page.locator('[data-shop="buy"]').first().click();
   await page.locator('.shop-grand').getByText(/410,00/).first().waitFor({timeout:5000});
   await page.locator('[data-shop="add"]').first().click();
   await page.locator('.shop-grand').getByText(/810,00/).first().waitFor({timeout:5000});
   await page.getByText(/Black Friday.*100,00 por unidade/).first().waitFor();
   assert.match(await page.locator('.shop-saving').first().textContent(),/200,00/);
   assert.ok(await page.evaluate(()=>requestedAmounts.some(amounts=>amounts.includes(81000))));
   await page.locator('[data-installment-amount="81000"] summary').getByText(/405,00/).first().waitFor({timeout:5000});
   await open('another-synthetic');
   await modal.getByRole('button',{name:'Fechar aviso'}).click();
   await modal.waitFor({state:'hidden'});
   console.log(theme,geometry.vw,geometry.vh,'centralizado, overlay, ambos os botões e selo por unidade');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
