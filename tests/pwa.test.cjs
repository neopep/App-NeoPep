const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),{parseHTML}=require('linkedom');
test('manifesto, ícones e áreas seguras do iPhone',()=>{const m=JSON.parse(fs.readFileSync('dist/manifest.webmanifest','utf8'));assert.equal(m.name,'NeoPep');assert.equal(m.display,'standalone');assert.equal(m.scope,'./');for(const i of m.icons){assert.ok(fs.existsSync('dist/'+i.src));const buf=fs.readFileSync('dist/'+i.src);assert.equal(buf.toString('hex',0,8),'89504e470d0a1a0a')}const {document}=parseHTML(fs.readFileSync('dist/index.html','utf8'));assert.match(document.querySelector('meta[name=viewport]').content,/viewport-fit=cover/);const css=fs.readFileSync('dist/style.css','utf8');assert.match(css,/safe-area-inset-bottom/);assert.match(css,/prefers-reduced-motion/);assert.match(css,/-webkit-backdrop-filter/);assert.match(css,/data-theme=dark/)});
test('service worker intercepta somente shell: APIs, sessões e fotos ficam fora do cache',()=>{const events={},ctx={URL,Response,Request,Set,console,self:{location:{origin:'https://app.test'},registration:{scope:'https://app.test/neo/'},addEventListener:(k,fn)=>events[k]=fn},caches:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/sw.js','utf8'),ctx);for(const url of ['https://project.supabase.co/auth/v1/token','https://project.supabase.co/storage/v1/object/private','https://app.test/api/data','https://app.test/neo/?code=private','https://app.test/signin-with-chatgpt','https://app.test/neo/photo.jpg']){let called=false;events.fetch({request:new Request(url),respondWith(){called=true}});assert.equal(called,false,url)}let intercepted=false;ctx.fetch=async()=>new Response('shell');ctx.caches={open:async()=>({put:async()=>{}})};events.fetch({request:new Request('https://app.test/neo/style.css'),respondWith(p){intercepted=true;p.catch(()=>{})}});assert.equal(intercepted,true)});
test('push usa mensagem discreta e clique abre somente a área do app',async()=>{const handlers={},shown=[],opened=[];const ctx={URL,self:{registration:{scope:'https://app.test/neo/',showNotification:async(...args)=>shown.push(args)},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{url:'https://other.test/neo/',focus:async()=>{throw Error('wrong origin')}}],openWindow:async url=>opened.push(url)}}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/sw.js','utf8'),ctx);let pending;handlers.push({data:{json:()=>({tag:'00000000-0000-4000-8000-000000000001',body:'PRIVATE WEIGHT',url:'https://evil.test'})},waitUntil:p=>pending=p});await pending;assert.equal(shown.length,1);assert.ok(!JSON.stringify(shown).includes('PRIVATE WEIGHT'));handlers.notificationclick({notification:{close(){}},waitUntil:p=>pending=p});await pending;assert.deepEqual(opened,['https://app.test/neo/#lembretes'])});
test('notificação comunitária não repete conteúdo e abre a conversa',async()=>{const handlers={},shown=[],opened=[];const ctx={URL,self:{registration:{scope:'https://app.test/neo/',showNotification:async(...args)=>shown.push(args)},addEventListener:(n,f)=>handlers[n]=f,clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/sw.js','utf8'),ctx);let pending;handlers.push({data:{json:()=>({kind:'community',body:'DADO PRIVADO',tag:'00000000-0000-4000-8000-000000000001'})},waitUntil:p=>pending=p});await pending;assert.match(shown[0][1].body,/nova postagem/);assert.ok(!JSON.stringify(shown).includes('DADO PRIVADO'));handlers.notificationclick({notification:{data:shown[0][1].data,close(){}},waitUntil:p=>pending=p});await pending;assert.deepEqual(opened,['https://app.test/neo/#comunidade'])});

test('push de campanha usa texto local e abre somente o Início',async()=>{
 const handlers={},shown=[],opened=[];
 const ctx={URL,self:{registration:{scope:'https://app.test/neo/',showNotification:async(...args)=>shown.push(args)},
  addEventListener:(name,handler)=>handlers[name]=handler,clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}}};
 vm.createContext(ctx);
 vm.runInContext(fs.readFileSync('dist/sw.js','utf8'),ctx);
 let pending;
 handlers.push({data:{json:()=>({kind:'campaign',title:'TEXTO INTERNO',url:'https://externo.invalid'})},waitUntil:p=>pending=p});
 await pending;
 assert.equal(shown[0][1].body,'Confira as novidades no NeoPep.');
 assert.ok(!JSON.stringify(shown).includes('TEXTO INTERNO'));
 handlers.notificationclick({notification:{data:shown[0][1].data,close(){}},waitUntil:p=>pending=p});
 await pending;
 assert.deepEqual(opened,['https://app.test/neo/#inicio']);
});


test('PWA serve a revisão exata da ficha offline sem aceitar parâmetros arbitrários',async()=>{
 const handlers={},cached=new Response('bundle offline'),scope='https://app.test/neo/';
 const {document}=parseHTML(fs.readFileSync('dist/index.html','utf8'));
 const shop=document.querySelector('script[src^="shop.js?v="]').getAttribute('src');
 const style=document.querySelector('link[href^="style.css?v="]').getAttribute('href');
 const ctx={URL,Response,Request,Set,self:{location:{origin:'https://app.test'},registration:{scope},addEventListener:(type,fn)=>handlers[type]=fn},
  caches:{open:async()=>({match:async request=>[scope+shop,scope+style].includes(request.url)?cached.clone():null})},
  fetch:async()=>{throw Error('offline');}};
 vm.runInNewContext(fs.readFileSync('dist/sw.js','utf8'),ctx);
 let response;
 handlers.fetch({request:new Request(scope+shop),respondWith:value=>response=value});
 assert.equal(await (await response).text(),'bundle offline');
 response=null;
 handlers.fetch({request:new Request(scope+style),respondWith:value=>response=value});
 assert.equal(await (await response).text(),'bundle offline');
 response=null;
 handlers.fetch({request:new Request(scope+shop+'&code=private'),respondWith:value=>response=value});
 assert.equal(response,null);
});


test('fundo molecular do tema claro mantém paleta, camada decorativa e cache próprio',()=>{
 const css=fs.readFileSync('dist/style.css','utf8'),svg=fs.readFileSync('dist/assets/background-light.svg','utf8'),sw=fs.readFileSync('dist/sw.js','utf8');
 assert.match(css,/\[data-theme=light\] \.ambient\s*\{[^}]*background-image:url\('assets\/background-light\.svg'\)[^}]*radial-gradient[^}]*pointer-events:none/s);
 assert.match(css,/--navy:#142743/);assert.match(css,/--accent:#223F63/);assert.match(svg,/viewBox="0 0 900 1200"/);assert.match(svg,/<circle/);assert.match(sw,/'assets\/background-light\.svg'/);assert.match(css,/background-blue\.svg/);
});


test('moléculas claras usam sombreamento radial, ligações volumétricas e planos estáticos',()=>{
 const svg=fs.readFileSync('dist/assets/background-light.svg','utf8');
 assert.match(svg,/<radialGradient id="sphere"/);assert.match(svg,/<linearGradient id="bond"/);assert.match(svg,/fill="url\(#sphereBlue\)"/);assert.match(svg,/fill="url\(#shadow\)"/);assert.doesNotMatch(svg,/<(?:animate|script|image|foreignObject)\b/);
});


test('fundos claro e escuro compartilham geometria e ondas, com paletas próprias',()=>{
 const light=fs.readFileSync('dist/assets/background-light.svg','utf8'),dark=fs.readFileSync('dist/assets/background-blue.svg','utf8');
 for(const svg of [light,dark]){assert.match(svg,/<linearGradient id="waveFill"/);assert.match(svg,/<linearGradient id="waveEdge"/);assert.match(svg,/<radialGradient id="glimmer"/);assert.match(svg,/scale\(0\.968\)/);assert.match(svg,/<linearGradient id="bond"/);assert.doesNotMatch(svg,/<(?:animate|script|image|foreignObject)\b/);}
 assert.deepEqual(light.match(/ d="[^"]+"/g),dark.match(/ d="[^"]+"/g));assert.match(dark,/#6EA6D8/);assert.match(light,/#a8b4cc/);
});

test('push administrativo de campanha mostra apenas o resumo autorizado; outros pushes mantêm privacidade',async()=>{
 const handlers={},shown=[];
 const ctx={URL,self:{registration:{scope:'https://app.test/',showNotification:async(...args)=>shown.push(args)},addEventListener:(name,fn)=>handlers[name]=fn}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/sw.js','utf8'),ctx);
 const id='00000000-0000-4000-8000-000000000001';
 for(const data of [
  {kind:'campaign_admin',campaign_id:id,campaign_channel:'wa',title:'Envio WhatsApp retomado',body:'Campanha fictícia · publicação fictícia'},
  {kind:'campaign_admin',title:'NÃO EXIBIR',body:'DADO PRIVADO'},
  {kind:'campaign',title:'NÃO EXIBIR',body:'DADO PRIVADO'},
  {kind:'support',title:'Conversa',body:'Mensagem'}
 ]){
  let pending;handlers.push({data:{json:()=>data},waitUntil:p=>pending=p});await pending;
 }
 assert.equal(shown[0][0],'Envio WhatsApp retomado');
 assert.equal(shown[0][1].body,'Campanha fictícia · publicação fictícia');
 assert.equal(shown[1][0],'NeoPep');assert.equal(shown[2][0],'NeoPep');
 assert.notEqual(shown[1][1].body,'DADO PRIVADO');assert.notEqual(shown[2][1].body,'DADO PRIVADO');
 assert.equal(shown[3][0],'Conversa');
});
