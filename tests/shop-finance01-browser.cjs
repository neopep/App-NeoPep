const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium,devices}=require('playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [theme,profile] of [['light',{viewport:{width:1280,height:800}}],['dark',devices['iPhone 13']]]){
   const page=await browser.newPage(profile);
   try{
    await page.route('https://shop.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width"><main></main>'}));
    await page.goto('https://shop.test/');
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
    await page.addStyleTag({path:path.join(root,'dist/style.css')});
    await page.addScriptTag({path:path.join(root,'dist/shop-core.js')});
    await page.evaluate(()=>{
     let ready=false;
     window.demandCalls=[];
     const product={id:'11111111-2222-4333-8444-555555555555',name:'Item sintético',category:'Teste',description:'Fixture',price_cents:50000,stock:2,active:true};
     const installments=async()=>({enabled:true,environment:'production',quotes:ready?[{amount_cents:50000,expires_at:new Date(Date.now()+60000).toISOString(),rows:[{method:'visa',installments:2,installment_cents:25000,total_cents:50000,buyer_rate:0}]}]:[]});
     window.NeoCloud={shop:async action=>{
      if(action==='catalog')return {products:[product],cart:[],settings:{payment_environment:'production'}};
      return {};
     },shopInstallmentQuotes:installments,shopInstallments:installments,shopInstallmentDemand:async payload=>{demandCalls.push(payload);ready=true;return {status:'success'};}};
    });
    await page.addScriptTag({path:path.join(root,'dist/shop.js')});
    await page.evaluate(async()=>{window.ctx={cloud:true,user:{id:'synthetic'}};document.querySelector('main').innerHTML=NeoShop.view(ctx);await NeoShop.load(true);});
    const notice=page.getByRole('dialog',{name:'Compre com segurança'});
    await notice.waitFor({timeout:5000});
    await notice.getByRole('button',{name:'Entendi, continuar comprando'}).click();
    await page.getByText(/Até 2x/).first().waitFor({timeout:5000});
    assert.equal(await page.evaluate(()=>demandCalls.length),1);
    assert.equal(await page.evaluate(()=>demandCalls[0].amount_cents),50000);
    await page.evaluate(()=>NeoShop.load(true));
    assert.equal(await notice.count(),0);
    console.log(theme+': aviso único e cotação exata com provedor simulado');
   }finally{await page.close();}
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
