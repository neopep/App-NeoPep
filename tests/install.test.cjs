const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
const source=fs.readFileSync('dist/install.js','utf8');
function boot({ua='Mozilla/5.0 (iPhone) Safari/605',seen=false,standalone=false,search='',recovery=false,storageFails=false,hash='',historyState=null}={}){const events={},clicks={},saved=new Map(seen?[['neo-install-guide-v1','done']]:[]);let continued=0;const location={protocol:'https:',search,hash};const window={history:{state:historyState},matchMedia:()=>({matches:false}),addEventListener:(n,f)=>events[n]=f,dispatchEvent:()=>continued++};const document={addEventListener:(n,f)=>clicks[n]=f,querySelectorAll:()=>[]};vm.runInNewContext(source,{window,document,URLSearchParams,navigator:{userAgent:ua,standalone},location,localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>{if(storageFails)throw Error();saved.set(k,v)}},sessionStorage:{getItem:()=>recovery?'yes':null},Event:class{}});return {api:window.NeoInstall,location,events,saved,continued:()=>continued,click:target=>clicks.click({target:{closest:s=>s===target?{}:null}})};}
test('first visit is guided; skipping persists once per browser',async()=>{const b=boot();assert.equal(b.api.blocking,true);assert.match(b.api.guide(),/Compartilhar/);await b.click('[data-install-continue]');assert.equal(b.api.blocking,false);assert.equal(b.saved.get('neo-install-guide-v1'),'done');assert.equal(boot({seen:true}).api.blocking,false)});
test('installed applications and recovery bypass the guide',()=>{for(const options of [{standalone:true},{search:'?code=abc'},{recovery:true}])assert.equal(boot(options).api.blocking,false)});
test('Android uses menu instructions and only offers a real install event',async()=>{const b=boot({ua:'Android Chrome/130'});assert.match(b.api.guide(),/menu do Chrome/);assert.match(b.api.guide(),/data-install-native hidden/);let prompts=0,prevented=false;b.events.beforeinstallprompt({preventDefault:()=>prevented=true,prompt:async()=>prompts++,userChoice:Promise.resolve({outcome:'dismissed'})});assert.equal(prevented,true);assert.doesNotMatch(b.api.guide(),/data-install-native hidden/);await b.click('[data-install-native]');await b.click('[data-install-native]');assert.equal(prompts,1);assert.equal(b.api.blocking,true);assert.equal(b.saved.size,0)});
test('native acceptance shows app handoff without opening browser login; visitor can still continue',async()=>{const b=boot();b.events.beforeinstallprompt({preventDefault(){},prompt:async()=>{},userChoice:Promise.resolve({outcome:'accepted'})});await b.click('[data-install-native]');assert.equal(b.api.blocking,true);assert.match(b.api.screen(),/Agora abra pelo ícone/);assert.match(b.api.screen(),/menu de aplicativos/);b.events.appinstalled();assert.equal(b.api.blocking,true);await b.click('[data-install-continue]');assert.equal(b.api.blocking,false);b.events.appinstalled();assert.equal(b.api.blocking,false);const c=boot({storageFails:true});await c.click('[data-install-continue]');assert.equal(c.api.blocking,false)});
test('Chrome on iPhone and embedded browsers have specific guidance',()=>{assert.match(boot({ua:'iPhone CriOS/130'}).api.guide(),/direita da barra/);assert.match(boot({ua:'iPhone Instagram'}).api.guide(),/Abra no navegador/)});

test('manual browser installation also shows handoff while standalone launch bypasses it',()=>{const b=boot({ua:'Android Chrome/130'});b.events.appinstalled();assert.equal(b.api.blocking,true);assert.match(b.api.screen(),/Agora abra pelo ícone/);assert.equal(boot({standalone:true,seen:true}).api.blocking,false)});

test('login offers installation again after previous visit and hides notice inside installed app',()=>{const b=boot({seen:true,ua:'Android Chrome/130'});assert.equal(b.api.blocking,false);assert.match(b.api.loginNotice(),/Ainda não tem o aplicativo/);assert.match(b.api.loginNotice(),/Instalar aplicativo/);assert.match(b.api.loginNotice(),/menu de aplicativos/);assert.equal(boot({standalone:true}).api.loginNotice(),'')});

test('canonical private product link skips installation guidance',()=>{
 const visit=boot({search:'?produto=11111111-0000-4000-8000-000000000001',hash:'#loja'});
 assert.equal(visit.api.blocking,false);
 assert.equal(visit.api.loginNotice(),'');
 assert.equal(boot({search:'?produto=wrong',hash:'#loja'}).api.blocking,true);
});

test('ficha compartilhada restaurada pelo histórico abre sem bloquear na instalação',()=>{
 const product='11111111-0000-4000-8000-000000000001';
 const saved={neoShopProduct:{account:'fixture',product}};
 assert.equal(boot({hash:'#loja',historyState:saved}).api.blocking,false);
 assert.equal(boot({hash:'#inicio',historyState:saved}).api.blocking,true);
});
