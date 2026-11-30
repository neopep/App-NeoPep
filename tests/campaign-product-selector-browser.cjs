const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR8sAAAAASUVORK5CYII=','base64');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [label,options,theme] of [['desktop',{viewport:{width:1280,height:900}},'light'],['iphone',devices['iPhone X'],'dark']]){
   const page=await browser.newPage(options);
   await page.route('https://fixture.test/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"><button id="start">Abrir</button><button id="app-start">Abrir App</button></div></html>'}));
   await page.route('https://fixture-storage.test/**',route=>route.fulfill({contentType:'image/png',headers:{'Access-Control-Allow-Origin':'*'},body:png}));
   await page.goto('https://fixture.test/');
   await page.addStyleTag({path:'dist/style.css'});
   await page.addStyleTag({path:'dist/admin/connect-ui.css'});
   await page.addScriptTag({path:'dist/admin/campaign-editor.js'});
   await page.evaluate(theme=>{
    document.documentElement.dataset.theme=theme;
    window.NEO_CONFIG={supabaseUrl:'https://fixture-storage.test',campaignPublicOrigin:'https://fixture.test'};
    window.catalogCalls=[];
    const owner='00000000-0000-4000-8000-000000000001';
    const item=(n,label,offer)=>({id:owner.slice(0,-1)+n,label,visibility:'public',active:true,stock:3,price_cents:20000,
     offer,thumbnail_path:'fixture'+n+'.png',gallery:['fixture'+n+'.png','secundaria.png']});
    const rows=[
     item(2,'Produto em oferta',{price_cents:15000,original_price_cents:20000,valid_until:'2099-01-01T00:00:00Z'}),
     item(3,'Produto sem oferta'),
     item(6,'Produto desconto fixo',{price_cents:16500,original_price_cents:20000,valid_until:null}),
     item(4,'Produto com oferta vencida',{price_cents:15000,original_price_cents:20000,valid_until:'2000-01-01T00:00:00Z'}),
     {...item(5,'Produto restrito',{price_cents:10000,original_price_cents:20000}),visibility:'allowlist'}
    ];
    const asset=(bucket,file)=>'https://fixture-storage.test/storage/v1/object/sign/'+bucket+'/'+file;
    const cloud={user:{id:owner},
     campaignProductDraft:async(action,args)=>{catalogCalls.push(action);return action==='list'?rows.filter(row=>row.label.toLowerCase().includes((args.search||'').toLowerCase())):rows.find(row=>row.id===args.id);},
     campaignAppReport:async action=>action==='product_photo_captions'?true:[],
     campaignThumbnailReady:async()=>theme==='light',
     campaignThumbnailURL:async(kind,file)=>{if(file==='fixture3.png')throw Error('fixture thumbnail');return asset('neo-campaign-thumbnails',file);},
     shopPhotoURL:async(file)=>asset('neo-shop-products',file),
     campaignWhatsAppSync:async()=>[],campaignDispatch:async()=>({}),campaignEditor:async()=>[]};
    document.querySelector('#start').onclick=()=>NeoCampaignEditor.open({cloud,row:{title:'Fixture'},trigger:document.querySelector('#start')});
    document.querySelector('#app-start').onclick=()=>NeoCampaignEditor.open({cloud,row:{title:'Fixture App'},channel:'app'});
   },theme);
   await page.locator('#start').click();
   const dialog=page.locator('.neo-structured-editor');
   const typingFocused=()=>page.evaluate(()=>document.activeElement.matches('textarea,input:not([type=checkbox]):not([type=radio])'));
   assert.equal(await typingFocused(),false);
   if(await dialog.getByRole('button',{name:'Salvar nome e continuar'}).isVisible()){
    await dialog.getByLabel('Nome da campanha',{exact:true}).fill('Fixture');
    await dialog.getByRole('button',{name:'Salvar nome e continuar'}).click();
   }
   await dialog.getByRole('button',{name:'Adicionar conteúdo'}).click();
   const product=dialog.getByRole('button',{name:'Produto',exact:true});
   assert.equal(await product.count(),1);
   await product.click();
   assert.equal(await dialog.getByRole('heading',{name:'Produtos',exact:true}).count(),1);
   assert.equal(await page.locator('#app').isVisible(),false);
   const first=dialog.getByRole('button',{name:/Produto em oferta/});
   await first.waitFor();
   assert.match(await first.innerText(),/25% de desconto/);
   assert.match(await first.locator('del').innerText(),/200,00/);
   assert.doesNotMatch(await dialog.getByRole('button',{name:/Produto com oferta vencida/}).innerText(),/desconto/);
   assert.doesNotMatch(await dialog.getByRole('button',{name:/Produto restrito/}).innerText(),/desconto/);
   assert.match(await dialog.getByRole('button',{name:/Produto desconto fixo/}).innerText(),/17,5|17\.5/);
   const search=dialog.getByRole('searchbox',{name:'Buscar referências'});
   await search.fill('desconto fixo');
   await search.press('Enter');
   await page.waitForFunction(()=>document.querySelectorAll('[data-editor=reference]').length===1);
   await search.fill('');
   await search.press('Enter');
   await dialog.getByRole('button',{name:/Produto sem oferta/}).click();
   const media=dialog.locator('.structured-product-photo');
   await media.first().waitFor();
   assert.equal(await media.count(),2);
   await media.first().locator('img').waitFor();
   await media.first().getByRole('button',{name:'Editar legenda da foto 1'}).click();
   assert.equal(await typingFocused(),false);
   await dialog.locator('[name=message]').fill('Legenda individual do produto');
   await dialog.locator('[data-editor=text]').click();
   assert.match(await media.first().innerText(),/Legenda individual do produto/);
   const productCaption=dialog.locator('[data-general-caption]');
   await productCaption.fill('Legenda geral do produto');
   await dialog.getByRole('button',{name:'Salvar legenda geral'}).click();
   assert.equal(await dialog.locator('[data-block-text]').filter({hasText:'Legenda geral do produto'}).count(),1);
   await media.first().locator('[data-product-replace]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
   await page.waitForFunction(()=>[...document.querySelectorAll('.structured-product-photo img')].some(img=>img.src.startsWith('blob:')));
   assert.match(await media.first().innerText(),/Legenda individual do produto/);
   await media.first().getByRole('button',{name:'Remover imagem 1'}).click();
   assert.equal(await media.count(),1);
   assert.equal(await typingFocused(),false);
   assert.equal(await dialog.locator('footer > [data-editor-connect-status]').count(),0);
   await dialog.getByRole('button',{name:'Grupos',exact:true}).click();
   assert.equal(await dialog.locator('[data-editor-pane=groups] [data-editor-connect-status]').isVisible(),true);
   assert.equal(await typingFocused(),false);
   await dialog.getByRole('button',{name:'Fechar painel'}).click();
   const message=dialog.locator('[name=message]');
   if(options.hasTouch)await message.tap();else await message.click();
   await message.fill('Texto de teste');
   assert.equal(await typingFocused(),true);
   await message.evaluate(el=>{el.setSelectionRange(0,5);el.dispatchEvent(new Event('select'));});
   await dialog.getByRole('button',{name:'Negrito',exact:true}).click();
   assert.equal(await message.inputValue(),'*Texto* de teste');
   await dialog.locator('[data-editor=text]').click();
   assert.equal(await typingFocused(),false);
   await dialog.getByRole('button',{name:'Anexos'}).click();
   await dialog.getByRole('button',{name:'Selecionar várias fotos (2–4)'}).click();
   const files=['um','dois','tres','quatro'].map(name=>({name:name+'.png',mimeType:'image/png',buffer:png}));
   await dialog.locator('[name=media]').setInputFiles(files);
   const pictures=dialog.locator('.structured-photo-set article');
   await pictures.nth(3).waitFor();
   assert.equal(await pictures.count(),4);
   assert.equal(await typingFocused(),false);
   assert.match(await dialog.locator('.structured-photo-set').innerText(),/uma mensagem por imagem/);
   assert.equal(await dialog.getByText('Converter em fotos individuais').count(),0);
   const general=dialog.locator('.structured-photo-set [data-general-caption]');
   await general.fill('Legenda após as quatro fotos');
   await dialog.locator('.structured-photo-set').getByRole('button',{name:'Salvar legenda geral'}).click();
   assert.equal(await typingFocused(),false);
   assert.equal(await dialog.locator('.structured-photo-set + article [data-block-text]').textContent(),'Legenda após as quatro fotos');
   await pictures.first().locator('summary').click();
   await pictures.first().getByRole('button',{name:'Editar legenda',exact:true}).click();
   assert.equal(await typingFocused(),false);
   assert.equal(await pictures.first().evaluate(el=>el.classList.contains('structured-caption-target')),true);
   await message.fill('Legenda da primeira foto');
   await dialog.locator('[data-editor=text]').click();
   assert.equal(await pictures.first().locator('[data-block-text]').textContent(),'Legenda da primeira foto');
   assert.equal(await typingFocused(),false);
   if(options.hasTouch){
    const full=page.viewportSize();
    await message.tap();
    for(let attempt=0;attempt<2;attempt++){
     await page.setViewportSize({...full,height:full.height-250});
     await page.waitForFunction(()=>document.querySelector('.neo-structured-editor footer').getBoundingClientRect().bottom<=visualViewport.height+1);
     await page.setViewportSize(full);
    }
    await page.waitForFunction(()=>Math.abs(document.querySelector('.neo-structured-editor').getBoundingClientRect().height-visualViewport.height)<2);
    await message.blur();
   }
   if(process.env.NEO014_SCREENSHOTS)await page.screenshot({path:require('node:path').join(process.env.NEO014_SCREENSHOTS,'editor-'+label+'.png')});
   await pictures.first().locator('[data-editor-image]').click();
   await dialog.getByRole('button',{name:'Fechar imagem'}).click();
   await pictures.first().getByRole('button',{name:'Remover foto'}).click();
   assert.equal(await pictures.count(),3);
   assert.equal(await typingFocused(),false);
   await dialog.locator('[data-editor=close]').click();
   await page.locator('#start').click();
   assert.equal(await dialog.locator('.structured-photo-set [data-general-caption]').inputValue(),'Legenda após as quatro fotos');
   await dialog.locator('.structured-photo-set [data-general-caption]').fill('');
   await dialog.locator('.structured-photo-set').getByRole('button',{name:'Salvar legenda geral'}).click();
   assert.equal(await dialog.locator('[data-block-text]').filter({hasText:'Legenda após as quatro fotos'}).count(),0);
   await dialog.locator('[data-editor=close]').click();
   await page.locator('#app-start').click();
   if(await dialog.getByRole('button',{name:'Salvar nome e continuar'}).isVisible()){
    await dialog.getByLabel('Nome da campanha',{exact:true}).fill('Fixture App');
    await dialog.getByRole('button',{name:'Salvar nome e continuar'}).click();
   }
   await dialog.getByRole('button',{name:'Adicionar conteúdo'}).click();
   await dialog.getByRole('button',{name:'Produto',exact:true}).click();
   await dialog.getByRole('button',{name:/Produto em oferta/}).waitFor();
   await dialog.locator('[data-editor=close]').click();
   await page.addScriptTag({path:'dist/admin/campaign-central.js'});
   await page.evaluate(async()=>{
    const root=document.createElement('div');document.body.append(root);
    const entry={id:'legacy-fixture',title:'Teste legado',status:'active'};
    await NeoCampaignCentral.mount({root,channel:'app',cloud:{user:{id:'admin-fixture'},
     campaignCentral:async()=>[{campaign_id:'central-fixture',title:'Campanha estruturada',publications:0,drafts:0}]},
     legacy:()=>[entry],openLegacy:()=>{throw Error('Editor antigo acionado');}}).load();
   });
   assert.equal(await page.getByText('Campanha estruturada',{exact:true}).count(),1);
   assert.equal(await page.getByText('Teste legado',{exact:true}).count(),0);
   await page.locator('[data-central-filter]').selectOption('legacy');
   assert.equal(await page.getByText('Teste legado',{exact:true}).count(),1);
   assert.equal(await page.getByRole('button',{name:'Abrir campanha existente'}).count(),0);
   await page.close();
   console.log(label,theme,'produtos, promoções, foco, fotos e filtro legado aprovados');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
