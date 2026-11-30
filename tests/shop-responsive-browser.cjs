const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const widths=[320,360,375,390,393,414,428,430,768,820,1024,1280,1440,1920];
const artifacts=process.env.NEO_SHOP_SCREENSHOTS;
const css=path.resolve('dist/style.css');
const card='[data-shop-root] .shop-product';
async function checkWidth(page,label){
 const sizes=await page.evaluate(()=>{
  const viewport=document.documentElement.clientWidth;
  const overflow=[...document.querySelectorAll('[data-shop-root] *')].filter(el=>{
   const r=el.getBoundingClientRect();
   return r.width>0&&r.height>0&&r.right>viewport+2&&!el.closest('.shop-gallery-thumbnails,.shop-installment-table,.table-wrap,.shop-categories');
  }).slice(0,6).map(el=>[el.className,el.getBoundingClientRect().right]);
  return {viewport,width:document.documentElement.scrollWidth,overflow};
 });
 assert.ok(sizes.width<=sizes.viewport+2,label+' '+JSON.stringify(sizes));
 assert.deepEqual(sizes.overflow,[],label+' '+JSON.stringify(sizes));
}
async function checkOfferSeals(page,label){
 const seals=await page.locator('.shop-offer-badge').evaluateAll(badges=>badges.map(b=>{
  const r=b.getBoundingClientRect(),svg=b.querySelector('svg'),box=svg.getBoundingClientRect();
  const lengths=[...svg.querySelectorAll('text')].map(t=>Number(t.getAttribute('textLength')));
  const corners=[...svg.querySelectorAll('text')].flatMap(t=>{
   const q=t.getBBox(),m=t.getScreenCTM();
   return [[q.x,q.y],[q.x+q.width,q.y],[q.x,q.y+q.height],[q.x+q.width,q.y+q.height]].map(([x,y])=>{
    const pt=new DOMPoint(x,y).matrixTransform(m);
    return Math.hypot(pt.x-r.left-r.width/2,pt.y-r.top-r.height/2);
   });
  });
  return {width:r.width,height:r.height,radius:Math.min(r.width,r.height)/2,svgWidth:box.width,lengths,corners};
 }));
 assert.ok(seals.length,label+' selos ausentes');
 for(const s of seals){
  assert.ok(Math.abs(s.width-s.height)<2,label+' selo não circular');
  assert.ok(s.svgWidth<=s.width&&s.lengths.every(n=>n<=72),label+' tipografia proporcional');
  assert.ok(s.corners.every(n=>n<=s.radius+1),label+' texto fora do círculo '+JSON.stringify(s));
 }
}
async function shopFixture(page,theme){
 await page.route('https://shop.test/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/assets/brands/mercadopago.svg')return route.fulfill({contentType:'image/svg+xml',body:fs.readFileSync('dist/assets/brands/mercadopago.svg')});
  if(url.pathname.startsWith('/admin/'))return route.fulfill({contentType:'text/html',body:'<!doctype html><html class="shop-payment-settings-page"><div id="app"><p>Configurações fictícias</p></div></html>'});
  if(url.pathname.endsWith('.jpg')){
   const [width,height]=url.pathname.endsWith('/b.jpg')?[90,180]:[180,90];
   return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#ddd"/></svg>`});
  }
  return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><div id="app"><main id="content"></main></div>'});
 });
 await page.goto('https://shop.test/');
 await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
 await page.addStyleTag({path:css});
 await page.addScriptTag({path:path.resolve('dist/shop-core.js')});
 await page.evaluate(()=>{
  const products=[1,2,3,4].map((n,index)=>({id:'11111111-2222-4333-8444-55555555555'+n,name:index?'Kit regular '+n:'Produto de homologação com nome muito longo para testar a quebra de linhas no catálogo',category:'Acessórios de homologação',description:'Descrição do produto com várias palavras, detalhes da compra e condições promocionais.',price_cents:98765432,stock:10,active:true,photo_paths:['mock/a.jpg','mock/b.jpg'],offer:{original_price_cents:98765432,price_cents:76543210,unit_discount_cents:22222222}}));
  let cart=[{product_id:products[0].id,quantity:1}];
  window.fixtureProducts=products;
  const settings={shipping_ready:true,payments_ready:true,shipping_cents:1000,payment_environment:'test'};
  const addr={id:'fixture',name:'Pessoa de Teste',label:'Casa',state:'SP',email:'teste@example.invalid',street:'Rua das Flores',number:'20',district:'Centro',city:'São Paulo',postal_code:'01234000',phone:'11999999999',document_type:'CPF',document_number:'52998224725'};
  window.NeoCloud={
   shopPhotoURL:async path=>'https://shop.test/'+path,
   shopAddress:async(action,input)=>action==='save'?{...addr,...input}:[addr],
   shopProductInstallments:async()=>({}),
   shopPaymentIntegration:async()=>({active_environment:'test'}),
   shop:async(action,payload)=>{
    if(action==='catalog')return {products:products.map(p=>({...p})),settings,cart,can_manage:true,promotions_ready:true};
    if(action==='product_detail')return {product:{...products.find(p=>p.id===payload.id)}};
    if(action==='cart')return cart=payload.items;
    if(action==='manage_orders')return [];
    if(action==='orders')return [{id:'11111111-2222-4333-8444-555555555888',status:'awaiting_payment',environment:'test',total_cents:76544210,subtotal_cents:98765432,shipping_cents:1000,discount_cents:22222222,items:[{name:products[0].name,quantity:1}],created_at:new Date().toISOString()}];
    if(action==='quote')return {...settings,items:[],subtotal_cents:98765432,total_cents:76544210,discount_cents:22222222,discounts:[{name:'Promoção com descrição longa para evitar corte do texto',unit_discount_cents:22222222,amount_cents:22222222}]};
    return {};
   },
   shopInstallmentQuotes:async({amounts})=>({enabled:true,environment:'test',quotes:amounts.map(amount=>({amount_cents:amount,expires_at:new Date(Date.now()+60000).toISOString(),rows:[
    {method:'visa',installments:2,total_cents:amount,installment_cents:Math.round(amount/2),buyer_rate:0},
    ...Array.from({length:11},(_,i)=>({method:'master',installments:i+3,total_cents:amount+50000,installment_cents:Math.round((amount+50000)/(i+3)),buyer_rate:2}))
   ]}))})
  };

 });
 await page.addScriptTag({path:path.resolve('dist/shop.js')});
 await page.evaluate(async()=>{
  window.ctx={cloud:true,user:{id:'fixture'}};
  document.querySelector('#content').innerHTML=NeoShop.view(ctx);
  await NeoShop.load(true);
 });
}
async function exercise(browser,label,options,theme,{zoom=false,screenshot=false,standalone=false}={}){
 const page=await browser.newPage(options);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{
  if(standalone)await page.addInitScript(()=>{
   Object.defineProperty(navigator,'standalone',{get:()=>true});
  });
  await shopFixture(page,theme);
  if(zoom)await page.evaluate(()=>document.documentElement.style.fontSize='125%');
  await page.locator(card).first().waitFor();
  const security=page.getByRole('dialog',{name:'Compre com segurança'});
  await security.waitFor();
  const securityBounds=await security.boundingBox();
  const screen=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  assert.ok(securityBounds.x>=0&&securityBounds.x+securityBounds.width<=screen.width+1,label+' modal de segurança');
  assert.ok(securityBounds.y>=0&&securityBounds.y+securityBounds.height<=screen.height+1,label+' altura do aviso');
  await security.getByRole('button',{name:'Continuar comprando'}).click();
  await security.waitFor({state:'hidden'});
  await checkWidth(page,label+' catálogo');
  await checkOfferSeals(page,label+' catálogo');
  const grid=await page.locator('.shop-products').evaluate(el=>{
   const cards=[...el.children].filter(c=>c.matches('.shop-product')).map(c=>{
    const r=c.getBoundingClientRect();
    const bottom=selector=>c.querySelector(selector).getBoundingClientRect().bottom;
    return {x:r.x,y:r.y,h:r.height,w:r.width,stock:bottom('.shop-product-stock'),buy:bottom('[data-shop=buy]'),add:bottom('[data-shop=add]')};
   });
   return {width:el.clientWidth,cards};
  });
  const firstRow=grid.cards.filter(c=>Math.abs(c.y-grid.cards[0].y)<2);
  for(const c of grid.cards){
   const row=grid.cards.filter(other=>Math.abs(other.y-c.y)<2);
   assert.ok(row.every(other=>Math.abs(other.h-c.h)<2),label+' altura dos cards');
   for(const key of ['stock','buy','add'])assert.ok(row.every(other=>Math.abs(other[key]-c[key])<2),label+' rodapé alinhado: '+key);
  }
  const controls=await page.locator('.shop-product-actions button').evaluateAll(elements=>elements.map(el=>({
   height:el.getBoundingClientRect().height,clipped:el.scrollWidth>el.clientWidth+1
  })));
  assert.ok(controls.every(control=>control.height>=43.5&&!control.clipped),label+' área de toque ou texto cortado '+JSON.stringify(controls));
  const secondRow=grid.cards.find(c=>c.y>grid.cards[0].y+2);
  if(secondRow)assert.ok(secondRow.h<firstRow[0].h-8,label+' fileiras dimensionadas independentemente');
  if(grid.width>=320&&!zoom)assert.ok(firstRow.length>=2,label+' deveria comportar duas colunas');
  const installment=page.locator(card).nth(firstRow.length-1).locator('.shop-installment-popover');
  await installment.locator('summary').click();
  const balloon=installment.locator('.shop-installment-bubble');
  await page.waitForFunction(()=>document.querySelector('.shop-installment-popover[open] .shop-installment-bubble')?.style.getPropertyValue('--shop-bubble-width'));
  const bounds=await balloon.boundingBox();
  const viewport=await page.evaluate(()=>document.documentElement.clientWidth);
  assert.ok(bounds.x>=0&&bounds.x+bounds.width<=viewport+1,label+' balão fora da tela');
  const height=await page.evaluate(()=>innerHeight);
  assert.ok(bounds.y>=-1&&bounds.y+bounds.height<=height+1,label+' altura do balão');
  assert.ok(bounds.width<=220.5,label+' balão deve manter a largura compacta');
  assert.ok(bounds.height<=Math.min(300,height*.45)+1,label+' balão deve manter a altura compacta');
  if(firstRow.length>=2&&firstRow[0].w<175&&viewport>=220)assert.ok(bounds.width>firstRow[0].w,label+' balão limitado ao card estreito');
  if(screenshot&&artifacts)await page.screenshot({path:path.join(artifacts,label+'-catalogo.png'),fullPage:true});
  const lastOption=balloon.getByRole('button',{name:/13x/});
  await lastOption.scrollIntoViewIfNeeded();
  assert.ok(await lastOption.isVisible(),label+' última opção acessível');
  await balloon.getByRole('button',{name:/2x.*sem juros/}).click();
  await page.locator(card).first().locator('[data-shop=detail]').click();
  await page.locator('.shop-detail-copy').waitFor();
  await checkWidth(page,label+' detalhe interno');
  const internal=await page.locator('.shop-detail').innerHTML();
  await page.evaluate(async()=>{NeoShop.openCampaignProduct(fixtureProducts[0].id,ctx.user);await NeoShop.load(true);});
  assert.equal(await page.locator('.shop-detail').innerHTML(),internal,label+' ficha compartilhada');
  await checkWidth(page,label+' detalhe compartilhado');
  await checkOfferSeals(page,label+' detalhe compartilhado');
  const photo=page.locator('.shop-detail-photo img');
  await photo.evaluate(img=>img.decode());
  const landscape=await photo.boundingBox();
  assert.ok(landscape.height<landscape.width*.8,label+' foto horizontal sem quadro quadrado vazio');
  await page.getByRole('button',{name:'Ver foto 2'}).click();
  await photo.evaluate(img=>img.decode());
  const portrait=await photo.boundingBox();
  assert.ok(portrait.height>=landscape.height-1,label+' altura adapta-se à foto vertical');
  assert.ok(portrait.height<=screen.height*.65+2,label+' foto vertical respeita viewport');
  await page.locator('.shop-detail [data-shop=buy]').click();
  await page.locator('.shop-checkout-layout').waitFor();
  await checkWidth(page,label+' carrinho');
  await page.locator('.shop-steps [data-shop=address]').click();
  await page.locator('[data-shop=edit_address]').first().waitFor();
  await page.locator('[data-shop=edit_address]').first().click();
  const delivery=page.locator('form[data-shop-form=address]');
  await delivery.waitFor();
  await delivery.locator('input[name=name]').focus();
  await checkWidth(page,label+' formulário de entrega com foco');
  if(screenshot&&artifacts&&label==='largura-375')await page.screenshot({path:path.join(artifacts,'largura-375-entrega.png'),fullPage:true});
  await delivery.getByRole('button',{name:'Salvar e continuar'}).click();
  await page.getByText('Resumo da compra').waitFor({timeout:5000});
  await checkWidth(page,label+' revisão de pagamento');
  await page.locator('[data-shop-header] [data-shop=orders], .shop-header-actions [data-shop=orders]').first().click();
  await page.getByText('Aguardando pagamento').first().waitFor();
  await checkWidth(page,label+' pedidos');
  await page.locator('.shop-header-actions [data-shop=manage]').click();
  await page.getByRole('heading',{name:'Gerenciar loja'}).waitFor();
  await checkWidth(page,label+' gerenciamento');
  const gear=page.getByRole('button',{name:'Configurações da loja e do Mercado Pago'});
  await gear.click();
  const modal=page.locator('.shop-payment-settings-dialog');
  await modal.waitFor();
  await page.waitForFunction(()=>document.querySelector('.shop-payment-settings-dialog')?.style.getPropertyValue('--shop-settings-height'));
  const m=await modal.boundingBox();
  assert.ok(m.height<screen.height/2,label+' configurações curtas não ocupam altura fixa');
  assert.ok(m.x>=0&&m.x+m.width<=viewport+1,label+' configurações');
  await modal.getByRole('button',{name:'Fechar configurações'}).click();
  const app=fs.readFileSync('dist/app.js','utf8');
  const terms=app.slice(app.indexOf('function commercialTermsPage()'),app.indexOf('function clearShopDestination()'));
  const orders=app.slice(app.indexOf('function returnedOrdersPage()'),app.indexOf('function confirmedReturnedPayment('));
  await page.evaluate(functions=>{
   const html=new Function('mode','demo','Cloud',functions+';return commercialTermsPage()+returnedOrdersPage()')('cloud',false,{user:{id:'fixture'}});
   document.querySelector('#content').innerHTML=html;
  },terms+orders);
  await page.locator('#commercialTermsForm').waitFor();
  await checkWidth(page,label+' termos comerciais e retorno');
  assert.deepEqual(errors,[],label+' erros JS');
  console.log(label,theme,firstRow.length+' colunas',grid.width+'px úteis');
 }finally{await page.close();}
}
(async()=>{
 if(artifacts)fs.mkdirSync(artifacts,{recursive:true});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const w of widths)await exercise(browser,'largura-'+w,{viewport:{width:w,height:812}},w%2?'dark':'light',{screenshot:[320,375,768,1280].includes(w)});
  await exercise(browser,'iphone-x-retrato',devices['iPhone X'],'dark');
  await exercise(browser,'tablet-emulado',devices['iPad Mini'],'light');
  await exercise(browser,'iphone-x-paisagem',devices['iPhone X landscape'],'dark');
  await exercise(browser,'se-texto-ampliado',{viewport:{width:320,height:568},isMobile:true,hasTouch:true},'dark',{zoom:true});
  await exercise(browser,'whatsapp-iphone-emulado',{...devices['iPhone X'],userAgent:devices['iPhone X'].userAgent+' WhatsApp/2.26'},'dark');
  await exercise(browser,'pwa-standalone-emulada',devices['iPhone X'],'light',{standalone:true});
  await exercise(browser,'pixel-teclado-simulado',{...devices['Pixel 5'],viewport:{width:393,height:420}},'light');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
