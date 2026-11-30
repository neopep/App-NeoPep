const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium,devices}=require('playwright');

const base='797dbc79330d363ca75df400521b72b4cafffd6f';
const approved='32e4365ca21c11ed3ebd02d2e21263b98f1fdffa';
const assetAt=(rev,file)=>execFileSync('git',['show',rev+':dist/'+file]);
const output=process.env.NEO_THEME_SCREENSHOTS;
const modules=[
 ['Início','Sua evolução','<div class="hero"><h2>Minha evolução</h2><p class="sub">Últimos registros</p><div class="progress"><i style="width:65%"></i></div></div>'],
 ['Evolução e registros','Peso e medidas','<div class="chart"><svg viewBox="0 0 300 110" role="img" aria-label="Evolução fictícia"><polyline points="10,25 80,38 150,34 220,73 290,82" fill="none" stroke="var(--chart)" stroke-width="3"/></svg></div><label>Data<input type="date"></label>'],
 ['Calculadora','Volume e acompanhamento','<div class="result"><p>Resultado da simulação</p><div class="syringe"><i style="width:40%"></i></div></div><input type="range" aria-label="Volume visual">'],
 ['Comunidade','Grupo de homologação','<p class="chat-other chat-bubble">Mensagem de demonstração</p><p class="chat-own chat-bubble">Resposta de demonstração</p><textarea aria-label="Mensagem" placeholder="Escreva uma mensagem"></textarea>'],
 ['Biblioteca','Material demonstrativo','<div class="library-file"><strong>PDF de demonstração</strong><p class="sub">Material privado</p><button class="secondary">Abrir material</button></div>'],
 ['Loja','Produto fictício','<div class="shop-product-visual">Imagem do produto</div><p class="sub">Até 2× de R$ 25,00</p><button class="primary">Adicionar ao carrinho</button>'],
 ['Perfil','Preferências e privacidade','<label>Nome<input value="Pessoa de teste"></label><label>Preferência<select><option>Seguir sistema</option></select></label>'],
 ['Administração','Campanhas e configurações','<div class="central-publication"><span class="central-status-tone-success">Confirmada</span> <span class="central-status-tone-unconfirmed">Em revisão</span><p class="sub">Publicação fictícia</p></div><details><summary>Configurações</summary><input aria-label="Nome da campanha"></details>']
];
function markup(theme){
 return '<!doctype html><html lang="pt-BR" data-theme="'+theme+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><body><div class="ambient"></div><div id="app"><header class="app-header"><strong class="brand">NeoPep</strong><span class="tag">Teste</span></header><main>'+modules.map(([name,title,body])=>'<section class="card space"><p class="sub">'+name+'</p><h2>'+title+'</h2>'+body+'</section>').join('')+'</main></div></body></html>';
}
function luminance(hex){
 const channels=hex.slice(1).match(/.{2}/g).map(code=>parseInt(code,16)/255)
  .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
 return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
function checkContrast(colors){
 for(const [text,surface] of [['--ink','--bg'],['--ink','--surface-raised'],['--ink-subtle','--field'],['--muted','--surface-raised'],['--accent','--surface-raised'],['--on-accent','--blue-steel']]){
  const values=[luminance(colors[text]),luminance(colors[surface])].sort((a,b)=>b-a);
  assert.ok((values[0]+.05)/(values[1]+.05)>=4.5,text+' sobre '+surface);
 }
}
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const context=await browser.newContext({reducedMotion:'reduce'});
  await context.route('https://theme.test/**',route=>{
   const url=new URL(route.request().url());
   const file=url.pathname.slice(1);
   if(!file)return route.fulfill({contentType:'text/html',body:markup(url.searchParams.get('theme')||'dark')});
   const documentUrl=new URL(route.request().frame().url());
   const old=documentUrl.searchParams.has('base')?base:documentUrl.searchParams.has('approved')?approved:null;
   if(!fs.existsSync('dist/'+file)&&!old)return route.fulfill({status:404});
   return route.fulfill({body:old?assetAt(old,file):fs.readFileSync('dist/'+file),contentType:file.endsWith('.svg')?'image/svg+xml':'text/css'});
  });
  const page=await context.newPage();
  for(const width of [320,360,375,390,414,430,768,820,1024,1280,1440,1920]){
   await page.setViewportSize({width,height:width<500?812:940});
   await page.goto('https://theme.test/');
   const values=await page.evaluate(()=>({text:getComputedStyle(document.body).color,background:getComputedStyle(document.body).backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth,ambient:getComputedStyle(document.querySelector('.ambient')).backgroundImage}));
   assert.equal(values.text,'rgb(255, 255, 255)');
   assert.equal(values.background,'rgb(14, 42, 77)');
   assert.equal(values.overflow,false);
   assert.match(values.ambient,/background-blue.svg/);
   if(width===320)checkContrast(await page.evaluate(()=>{
    const styles=getComputedStyle(document.documentElement);
    return Object.fromEntries(['--ink','--bg','--ink-subtle','--field','--muted','--surface-raised','--accent','--on-accent','--blue-steel'].map(name=>[name,styles.getPropertyValue(name).trim()]));
   }));
   if(output&&[375,768,1440].includes(width))await page.screenshot({path:path.join(output,'escuro-'+width+'.png'),fullPage:true,animations:'disabled'});
  }
  for(const width of [375,1440]){
   await page.setViewportSize({width,height:850});
   await page.goto('https://theme.test/?approved=1');
   const reference=await page.screenshot({fullPage:true,animations:'disabled'});
   await page.goto('https://theme.test/');
   const candidate=await page.screenshot({fullPage:true,animations:'disabled'});
   assert.ok(reference.equals(candidate),'Tema escuro diverge da revisão aprovada na largura '+width);
  }
  await page.goto('https://theme.test/');
  const palette=await page.evaluate(()=>{
   const style=getComputedStyle(document.documentElement);
   return ['--panel-base','--solid','--surface','--surface-raised'].map(name=>style.getPropertyValue(name).trim());
  });
  assert.deepEqual(palette,['#1B2C3D','#273848','#314252','#384B5D']);
  const glass=await page.locator('.card').first().evaluate(element=>{
   const style=getComputedStyle(element);
   return {background:style.backgroundImage,filter:style.backdropFilter,color:style.color};
  });
  assert.match(glass.background,/rgba\(105, 119, 137, 0\.72\)/);
  assert.match(glass.background,/rgba\(86, 101, 121, 0\.78\)/);
  assert.equal(glass.filter,'blur(20px) saturate(1.15)');
  assert.equal(glass.color,'rgb(255, 255, 255)');
  for(const stop of glass.background.matchAll(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g)){
   const alpha=Number(stop[4]);
   const backdrop=[55,84,117];
   const blended='#'+backdrop.map((channel,index)=>
    Math.round(Number(stop[index+1])*alpha+channel*(1-alpha)).toString(16).padStart(2,'0')).join('');
   assert.ok((luminance('#E6EEF7')+.05)/(luminance(blended)+.05)>=4.5);
  }
  for(const width of [375,1440]){
   await page.setViewportSize({width,height:850});
   await page.goto('https://theme.test/?theme=light&base=1');
   const before=await page.screenshot({fullPage:true,animations:'disabled'});
   await page.goto('https://theme.test/?theme=light');
   const after=await page.screenshot({fullPage:true,animations:'disabled'});
   if(output&&!before.equals(after)){
    fs.writeFileSync(path.join(output,'claro-base-'+width+'.png'),before);
    fs.writeFileSync(path.join(output,'claro-candidata-'+width+'.png'),after);
   }
   assert.ok(before.equals(after),'Tema claro mudou na largura '+width);
   if(output)fs.writeFileSync(path.join(output,'claro-'+width+'.png'),after);
  }
  for(const name of ['iPhone X','iPhone 13','iPhone 13 landscape','Pixel 5','iPad Mini']){
   const mobile=await browser.newPage(devices[name]);
   await mobile.route('https://theme.test/**',route=>route.request().url().endsWith('/')?route.fulfill({contentType:'text/html',body:markup('dark')}):route.fulfill({path:'dist'+new URL(route.request().url()).pathname}));
   await mobile.goto('https://theme.test/');
   await mobile.locator('details > summary').click({timeout:5000});
   assert.equal(await mobile.getByRole('textbox',{name:'Nome da campanha'}).isVisible(),true);
   assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await mobile.close();
  }
  console.log('12 larguras, 5 perfis mobile, tema claro de Produção e tema escuro aprovado comparados pixel a pixel a 375 e 1440 px.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
