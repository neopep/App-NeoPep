const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),{parseHTML}=require('linkedom'),C=require('../dist/shop-core.js'),{webcrypto}=require('node:crypto');
const P='20000000-0000-4000-8000-000000000001',O='10000000-0000-4000-8000-000000000001';
function setup({ready=false,admin=false,gallery=false,promotions=false,initialMethod='any',initialCoupon='',rejectOrder=false,photoPaths=[],url='https://app.test/neo/#loja',onInterval=()=>{}}={}){const {window}=parseHTML('<html><body><main></main></body></html>');const calls=[],navigation=[];let cart=[],addresses=[],couponCode=initialCoupon,paymentMethod=initialMethod;const promotionRows=[];const settings={seller_name:'Loja Teste',seller_document:'12345678901',business_address:'Rua Comercial 100',support_email:'loja@example.test',returns_policy:'Condições de troca da loja.',shipping_ready:true,shipping_cents:500,payments_ready:ready,payment_environment:'test',delivery_min:3,delivery_max:8};const products=[{id:P,name:'Produto de teste',description:'Descrição',category:'Acessórios',price_cents:1990,stock:4,active:true,photo_path:photoPaths[0]||null,photo_paths:photoPaths}];window.NeoShopCore=C;window.NeoCloud={shop:async(action,payload)=>{calls.push([action,payload]);if(action==='catalog')return {products,settings,cart,can_manage:admin,promotions_ready:promotions,...(gallery?{shop_extensions:{gallery:true,delete_product:true,max_photos:6}}:{})};if(action==='promotions')return {mode:'best',rules:promotionRows};if(action==='promotion_save'){promotionRows.push({...payload,id:'rule-1'});return {id:'rule-1'}}if(action==='discount_settings')return {ok:true};if(action==='discount_options'){couponCode=payload.coupon_code;paymentMethod=payload.payment_method;return {ok:true}}if(action==='delete_product'){const index=products.findIndex(p=>p.id===payload.id);if(index>=0)products.splice(index,1);return {ok:true}}if(action==='product'){Object.assign(products[0],payload);return {id:P}}if(action==='cart'){cart=payload.items;return cart}if(action==='quote')return {...settings,subtotal_cents:cart.reduce((n,r)=>n+1990*r.quantity,0),total_cents:cart.reduce((n,r)=>n+1990*r.quantity,500)-(promotions&&cart.some(r=>r.quantity>=2)?398:0),...(promotions?{discount_cents:cart.some(r=>r.quantity>=2)?398:0,discounts:cart.some(r=>r.quantity>=2)?[{id:'auto',name:'Duas unidades · 10%',amount_cents:398}]:[],coupon_code:couponCode,payment_method:paymentMethod,coupon_message:couponCode?'Cupom registrado.':'',quote_token:'server-token'}:{})};if(action==='order'){if(rejectOrder)throw Error('Os valores ou descontos mudaram.');return {id:O,status:'awaiting_payment'}};if(action==='manage_orders')return [];if(action==='orders')return [{id:O,items:[],address:{},total_cents:2490,status:'awaiting_payment',fulfillment:'processing',created_at:new Date().toISOString()}];return {ok:true}},shopAddress:async(action,payload)=>{calls.push(['shopAddress:'+action,payload]);if(action==='list')return addresses;if(action==='save'){const saved={...payload,id:payload.id||'10000000-0000-4000-8000-000000000099'};addresses=[saved];return saved}throw Error('Unexpected address action: '+action)},shopPhotoURL:async path=>'https://images.example.test/'+encodeURIComponent(path),uploadShopPhoto:async blob=>{calls.push(['upload',blob]);return 'A/upload-'+calls.filter(c=>c[0]==='upload').length+'.jpg'},shopPayment:async()=>({payment_url:'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x',environment:'test'})};const location={href:url,assign:value=>navigation.push(value)},ctx={window,document:window.document,location,history:{replaceState:(a,b,value)=>location.href=value},URL,Date,Intl,TextDecoder,crypto:webcrypto,requestAnimationFrame:cb=>queueMicrotask(()=>cb(0)),setTimeout,clearTimeout,setInterval:(fn,ms)=>{onInterval(fn,ms);return 0}};window.location=location;window.confirm=()=>true;ctx.FormData=class extends Map{constructor(form){super();for(const input of form.querySelectorAll('input[name],textarea[name],select[name]'))if(input.type!=='checkbox'||input.checked)this.set(input.getAttribute('name'),input.type==='checkbox'?(input.getAttribute('value')||'on'):input.value)}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/shop-promotions.js','utf8'),ctx);vm.runInContext(fs.readFileSync('dist/shop.js','utf8'),ctx);const ui=window.NeoShop,context={cloud:true,user:{id:'A',email:'buyer@example.test'},sanitizePhoto:async file=>file};window.document.querySelector('main').innerHTML=ui.view(context);return {ui,context,document:window.document,window,calls,navigation}}
const tick=()=>new Promise(setImmediate);
function submit(document,window,values){const form=document.querySelector('[data-shop-form]');for(const [key,value] of Object.entries(values)){const input=form.querySelector(`[name=${key}]`);if(input.type==='checkbox'){input.checked=value;if(value)input.setAttribute('checked','')}else if(input.tagName==='SELECT'){for(const option of input.querySelectorAll('option')){if(option.value===value)option.setAttribute('selected','');else option.removeAttribute('selected')}}else input.value=value}form.reportValidity=()=>true;form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}))}
test('catálogo mostra carrinho e entrega, mas bloqueia pagamento sem integração',async()=>{const s=setup();await s.ui.load();assert.equal(s.document.querySelector('.shop-hero h2').textContent,'Encontre o que você procura.');assert.equal(s.document.querySelector('[data-shop=manage]'),null);s.document.querySelector('[data-shop=buy]').click();await tick();assert.ok(s.document.querySelector('[data-shop=address]'));s.document.querySelector('[data-shop=address]').click();await tick();assert.ok(s.document.querySelector('[data-shop-form=address]'));assert.match(s.document.querySelector('.shop-summary').textContent,/Produto de teste/);submit(s.document,s.window,{name:'Pessoa Teste',email:'buyer@example.test',phone:'11999999999',document_type:'CPF',document_number:'11144477735',postal_code:'01001000',street:'Rua de Teste',number:'10',complement:'',district:'Centro',city:'São Paulo',state:'SP'});await tick();assert.ok(s.document.querySelector('[data-shop-form=pay] button').disabled);assert.equal(s.calls.filter(c=>c[0]==='order').length,0);assert.ok(s.document.querySelector('.shop-mp img'))});
test('checkout preparado cria pedido com total conferido e redireciona ao provedor',async()=>{const s=setup({ready:true});await s.ui.load();s.document.querySelector('[data-shop=buy]').click();await tick();assert.ok(s.document.querySelector('[data-shop=address]'));s.document.querySelector('[data-shop=address]').click();await tick();submit(s.document,s.window,{name:'Pessoa Teste',email:'buyer@example.test',phone:'11999999999',document_type:'CPF',document_number:'11144477735',postal_code:'01001000',street:'Rua de Teste',number:'10',complement:'',district:'Centro',city:'São Paulo',state:'SP'});await tick();submit(s.document,s.window,{accept:true});await tick();assert.equal(s.calls.find(c=>c[0]==='order')[1].expected_total_cents,2490);assert.equal(s.calls.find(c=>c[0]==='order')[1].address.postal_code,'01001000');assert.equal(s.navigation.length,1);assert.ok(s.navigation[0].startsWith('https://www.mercadopago.com.br/'));assert.ok(!s.document.querySelector('main').textContent.includes('Pagamento aprovado'))});
test('retorno do navegador não confirma compra e troca de conta limpa o checkout',async()=>{const s=setup({url:'https://app.test/neo/?order='+O+'&status=approved#loja'});await s.ui.load();assert.match(s.document.querySelector('main').textContent,/Aguardando pagamento/);assert.ok(!s.document.querySelector('main').textContent.includes('Pagamento aprovado'));s.ui.session({id:'B'});s.document.querySelector('main').innerHTML=s.ui.view({...s.context,user:{id:'B'}});assert.ok(!s.document.querySelector('[data-shop-form=pay]'));assert.ok(!s.document.querySelector('main').textContent.includes('Pessoa Teste'))});
test('gestor tem cadastro com foto, preço e estoque',async()=>{const s=setup({admin:true});await s.ui.load();s.document.querySelector('[data-shop=manage]').click();await tick();s.document.querySelector('[data-shop=new]').click();await tick();assert.ok(s.document.querySelector('[data-shop-photo]'));for(const name of ['name','description','category','price','stock','active'])assert.ok(s.document.querySelector(`[name=${name}]`))});
test('destaques reais preenchem carrossel e estrela aparece no cadastro de produto',async()=>{const {ui,context,window,document}=setup({admin:true});const base=window.NeoCloud.shop;window.NeoCloud.shop=async(action,payload)=>action==='featured'?{products:[{id:P,name:'Produto em destaque',price_cents:1990,stock:2},{id:'two',name:'Outro destaque',price_cents:2990,stock:1}]}:base(action,payload);document.querySelector('main').innerHTML=ui.home();await ui.loadHome(context);assert.match(document.querySelector('[data-shop-home]').textContent,/Produto em destaque/);assert.match(document.querySelector('[data-shop-home]').textContent,/19,90/);document.querySelector('[data-featured-step="1"]').click();assert.match(document.querySelector('[data-shop-home]').textContent,/Outro destaque/);document.querySelector('main').innerHTML=ui.view(context);await ui.load(true);document.querySelector('[data-shop=manage]').click();await tick();document.querySelector('[data-shop=new]').click();await tick();assert.ok(document.querySelector('input[name=featured]'));assert.match(document.querySelector('.shop-featured-choice').textContent,/Destacar na tela inicial/)});
test('carrossel avança automaticamente com dois destaques e loja possui Voltar',async()=>{let advance;const {ui,context,window,document}=setup({onInterval:(fn,ms)=>{if(ms===6500)advance=fn}});assert.ok(document.querySelector('.shop-back-home[data-go=inicio]'));const base=window.NeoCloud.shop;window.NeoCloud.shop=async(action,payload)=>action==='featured'?{products:[{id:P,name:'Primeiro destaque',price_cents:1000},{id:'second',name:'Segundo destaque',price_cents:2000}]}:base(action,payload);document.querySelector('main').innerHTML=ui.home();await ui.loadHome(context);Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});const query=document.querySelector.bind(document);document.querySelector=selector=>selector.includes(':hover')||selector.includes(':focus-within')?null:query(selector);assert.match(query('[data-shop-home]').textContent,/Primeiro destaque/);advance();assert.match(query('[data-shop-home]').textContent,/Segundo destaque/);advance();assert.match(query('[data-shop-home]').textContent,/Primeiro destaque/);query('[data-featured-pause]').click();advance();assert.match(query('[data-shop-home]').textContent,/Primeiro destaque/)});
test('Voltar da loja retorna da ficha ao catálogo e da entrega ao carrinho',async()=>{const {ui,document,window}=setup();await ui.load();document.querySelector('[data-shop=detail]').click();await tick();assert.ok(document.querySelector('.shop-detail'));document.querySelector('.shop-back-home').click();await tick();assert.ok(document.querySelector('.shop-products'));document.querySelector('[data-shop=buy]').click();await tick();assert.ok(document.querySelector('[data-shop=address]'));document.querySelector('[data-shop=address]').click();await tick();assert.ok(document.querySelector('[data-shop-form=address]'));document.querySelector('.shop-back-home').click();await tick();assert.match(document.querySelector('[data-shop-root]').textContent,/Confira seus produtos/)});

test('gerenciar organiza ações; galeria salva capa escolhida e preserva campos digitados',async()=>{const s=setup({admin:true,gallery:true});await s.ui.load();s.document.querySelector('[data-shop=manage]').click();await tick();assert.ok(s.document.querySelector('.shop-admin-head h2'));assert.equal(s.document.querySelector('.shop-admin-actions').querySelectorAll('button').length,6);s.document.querySelector('[data-shop=new]').click();await tick();const name=s.document.querySelector('[name=name]');name.value='Nome digitado';name.dispatchEvent(new s.window.Event('input',{bubbles:true}));const input=s.document.querySelector('[data-shop-photo]');assert.ok(input.hasAttribute('multiple'));Object.defineProperty(input,'files',{value:[new Blob(['one'],{type:'image/jpeg'}),new Blob(['two'],{type:'image/jpeg'})]});input.dispatchEvent(new s.window.Event('change',{bubbles:true}));await tick();assert.equal(s.document.querySelectorAll('.shop-editor-photo').length,2);assert.equal(s.document.querySelector('[name=name]').value,'Nome digitado');s.document.querySelector('[data-shop=photo_cover]').click();await tick();submit(s.document,s.window,{name:'Produto de teste',description:'Descrição',category:'Teste',price:'25,00',stock:'3',active:true,featured:true});await tick();const payload=s.calls.find(c=>c[0]==='product')[1];assert.equal(payload.photo_paths.length,2);assert.equal(payload.photo_path,payload.photo_paths[0]);assert.equal(payload.photo_paths[0],'A/upload-1.jpg');assert.equal(s.calls.filter(c=>c[0]==='upload').length,2);assert.ok(s.document.querySelector('.shop-manage-list'));
});
test('fotos existentes podem virar capa e sair da galeria; miniaturas alternam na ficha',async()=>{const s=setup({admin:true,gallery:true,photoPaths:['A/one.jpg','A/two.jpg']});await s.ui.load();s.document.querySelector('[data-shop=detail]').click();await tick();assert.equal(s.document.querySelectorAll('[data-shop=gallery]').length,2);s.document.querySelector('[data-shop=gallery][data-index="1"]').click();await tick();assert.ok(s.document.querySelector('.shop-detail-photo img').src.includes('two.jpg'));s.document.querySelector('[data-shop=manage]').click();await tick();s.document.querySelector('[data-shop=edit]').click();await tick();s.document.querySelector('[data-shop=photo_cover]').click();await tick();assert.ok(s.document.querySelector('.shop-editor-photo img').src.includes('two.jpg'));s.document.querySelector('[data-shop=photo_remove][data-index="1"]').click();await tick();assert.equal(s.document.querySelectorAll('.shop-editor-photo').length,1);submit(s.document,s.window,{name:'Produto de teste',description:'Descrição',category:'Teste',price:'25,00',stock:'3',active:true});await tick();const payload=s.calls.find(c=>c[0]==='product')[1];assert.equal(payload.photo_path,'A/two.jpg');assert.equal(payload.photo_paths.length,1);assert.equal(s.calls.filter(c=>c[0]==='upload').length,0);
});
test('lixeira exige confirmação e atualização de banco; exclusão recarrega catálogo',async()=>{const s=setup({admin:true,gallery:true});await s.ui.load();s.document.querySelector('[data-shop=manage]').click();await tick();s.window.confirm=()=>false;s.document.querySelector('[data-shop=delete_product]').click();await tick();assert.equal(s.calls.filter(c=>c[0]==='delete_product').length,0);s.window.confirm=()=>true;s.document.querySelector('[data-shop=delete_product]').click();await tick();assert.equal(s.calls.filter(c=>c[0]==='delete_product').length,1);assert.equal(s.document.querySelectorAll('.shop-manage-row').length,0);const old=setup({admin:true});await old.ui.load();old.document.querySelector('[data-shop=manage]').click();await tick();assert.ok(old.document.querySelector('[data-shop=delete_product]').disabled);
});

test('carrinho recalcula economia e mantém somente Mercado Pago',async()=>{const s=setup({promotions:true});await s.ui.load();s.document.querySelector('[data-shop=add]').click();await tick();assert.equal(s.document.querySelector('.shop-saving'),null);s.document.querySelector('[data-shop=add]').click();await tick();assert.match(s.document.querySelector('.shop-saving').textContent,/Duas unidades/);assert.match(s.document.querySelector('.shop-summary').textContent,/Você economiza/);s.document.querySelector('[data-shop=cart]').click();await tick();let form=s.document.querySelector('[data-shop-form=discount_options]');form.querySelector('[name=coupon_code]').value='ORIGEM';form.reportValidity=()=>true;form.dispatchEvent(new s.window.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.equal(s.calls.find(c=>c[0]==='discount_options')[1].coupon_code,'ORIGEM');form=s.document.querySelector('[data-shop-form=discount_options]');const select=form.querySelector('[name=payment_method]');assert.deepEqual(Array.from(select.querySelectorAll('option'),option=>option.value),['any']);select.dispatchEvent(new s.window.Event('change',{bubbles:true}));await tick();assert.equal(s.calls.filter(c=>c[0]==='discount_options').at(-1)[1].payment_method,'any');s.document.querySelector('[data-shop=clear_coupon]').click();await tick();assert.equal(s.calls.filter(c=>c[0]==='discount_options').at(-1)[1].coupon_code,'');});

test('administrador cria regra de quantidade e cupom de origem, sem expor os controles ao cliente',async()=>{const s=setup({admin:true,promotions:true});await s.ui.load();s.document.querySelector('[data-shop=manage]').click();await tick();s.document.querySelector('[data-shop=promotions]').click();await tick();assert.ok(s.document.querySelector('[data-promo-form=mode]'));s.document.querySelector('[data-promo=new]').click();let f=s.document.querySelector('[data-promo-form=rule]');f.querySelector('[name=name]').value='Quantidade';f.querySelector('[name=amount]').value='15';f.querySelector('[name=min_quantity]').value='2';f.reportValidity=()=>true;f.dispatchEvent(new s.window.Event('submit',{bubbles:true,cancelable:true}));await tick();let saved=s.calls.find(c=>c[0]==='promotion_save')[1];assert.equal(saved.value,1500);assert.equal(saved.min_quantity,2);assert.equal(saved.code,'');s.document.querySelector('[data-promo=tab][data-tab=coupons]').click();s.document.querySelector('[data-promo=new]').click();f=s.document.querySelector('[data-promo-form=rule]');f.querySelector('[name=name]').value='Indicação';f.querySelector('[name=code]').value='PARCEIRO';f.querySelector('[name=amount]').value='0';f.querySelector('[name=source]').value='Instagram';f.querySelector('[name=referrer_email]').value='parceiro@example.test';const kind=f.querySelector('[name=kind]');for(const option of kind.querySelectorAll('option')){if(option.value==='tracking')option.setAttribute('selected','');else option.removeAttribute('selected');}f.reportValidity=()=>true;f.dispatchEvent(new s.window.Event('submit',{bubbles:true,cancelable:true}));await tick();saved=s.calls.filter(c=>c[0]==='promotion_save').at(-1)[1];assert.equal(saved.kind,'tracking');assert.equal(saved.value,0);assert.equal(saved.referrer_email,'parceiro@example.test');assert.equal(saved.source,'Instagram');s.ui.session({id:'B'});assert.doesNotMatch(s.window.NeoShopPromotions.view(),/parceiro@example/);const customer=setup({promotions:true});await customer.ui.load();assert.equal(customer.document.querySelector('[data-shop=manage]'),null);});

test('cotação alterada pede revisão e permite confirmar novamente sem travar o checkout',async()=>{const s=setup({ready:true,promotions:true,rejectOrder:true});await s.ui.load();s.document.querySelector('[data-shop=buy]').click();await tick();assert.ok(s.document.querySelector('[data-shop=address]'));s.document.querySelector('[data-shop=address]').click();await tick();submit(s.document,s.window,{name:'Pessoa Teste',email:'buyer@example.test',phone:'11999999999',document_type:'CPF',document_number:'11144477735',postal_code:'01001000',street:'Rua de Teste',number:'10',complement:'',district:'Centro',city:'São Paulo',state:'SP'});await tick();const pay=s.document.querySelector('[data-shop-form=pay]');pay.querySelector('[name=accept]').checked=true;pay.reportValidity=()=>true;pay.dispatchEvent(new s.window.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.match(s.document.querySelector('[role=alert]').textContent,/valores ou descontos/);assert.equal(s.document.querySelector('[data-shop-form=pay] button').disabled,false);assert.equal(s.navigation.length,0);});

test('vitrine mostra texto aprovado e um único atalho ao atendimento interno, com fallback sem link',async()=>{
 const s=setup(),root=s.document.querySelector('main');
 const ctx={cloud:true,user:{id:'customer'}};
 s.window.NeoSupport={view(){}};
 s.window.NeoCloud.support=async()=>({});
 root.innerHTML=s.ui.home(ctx);
 await s.ui.loadHome(ctx);
 const title=root.querySelector('.shop-home h2');
 const shortcuts=root.querySelectorAll('[data-shop-home-support]');
 const supportMarkup=shortcuts[0]?.outerHTML;
 assert.equal(title.textContent,'Encontre o que você procura.');
 assert.equal(shortcuts.length,1);
 assert.equal(shortcuts[0].textContent,'Não encontrou o que procura? Fale com nosso atendimento para consultar a disponibilidade.');
 assert.equal(shortcuts[0].dataset.go,'comunidade');
 assert.equal(shortcuts[0].dataset.supportShortcut,'true');
 assert.equal(shortcuts[0].querySelector('svg').getAttribute('aria-hidden'),'true');
 assert.ok(root.querySelector('[data-go=loja]'));
 root.innerHTML=s.ui.view(s.context);
 await s.ui.load();
 assert.equal(root.querySelector('.shop-hero h2').textContent,'Encontre o que você procura.');
 assert.equal(root.querySelectorAll('.shop-hero [data-shop-home-support]').length,1);
 assert.equal(root.querySelector('.shop-hero [data-shop-home-support]').outerHTML,supportMarkup);
 delete s.window.NeoCloud.support;
 root.innerHTML=s.ui.home(ctx);
 assert.equal(root.querySelector('[data-shop-home-support]'),null);
 assert.match(root.querySelector('.shop-home-support').textContent,/Atendimento indisponível/);
 assert.equal(root.querySelector('.shop-home-support a'),null);
});

test('preferência antiga é normalizada sem perder cupom',async()=>{const s=setup({promotions:true,initialMethod:'pix',initialCoupon:'ORIGEM'});await s.ui.load();s.document.querySelector('[data-shop=buy]').click();await tick();const update=s.calls.find(c=>c[0]==='discount_options');assert.equal(update[1].payment_method,'any');assert.equal(update[1].coupon_code,'ORIGEM');const form=s.document.querySelector('[data-shop-form=discount_options]');assert.equal(form.querySelector('[name=coupon_code]').value,'ORIGEM');assert.deepEqual(Array.from(form.querySelectorAll('select[name=payment_method] option'),option=>option.value),['any']);assert.equal(s.navigation.length,0);});

test('Gerenciar abre o seletor V2 e mantém material fictício não autorizado fora da importação',async()=>{
 const s=setup({admin:true});
 const cloud=s.window.NeoCloud;
 const item={id:O,name:'Guia fictício de escrita',description:'Exercícios fictícios.',category:'Material educativo',
  price_cents:1200,stock:1,active:false,featured:false,payment_name:'Guia fictício',photo_paths:[]};
 const manifest=records=>({records,visibility_rules:records.map(row=>({product_id:row.id,mode:'allowlist'})),
  visibility_members:[],promotions:[],acquisitions:[],costs:[],fx_rates:[],files:[]});
 Object.assign(cloud,{admin:true,user:s.context.user,importEducationalBackup:async()=>assert.fail('gravação indevida')});
 await s.ui.load();
 s.document.querySelector('[data-shop=manage]').click();
 await tick();
 const file=s.document.querySelector('[data-inventory-backup-file]');
 const button=s.document.querySelector('[data-inventory-preview-open]');
 assert.equal(button.textContent,'Importar produtos (JSON)');
 let opened=0;
 file.click=()=>{opened++;};
 button.click();
 assert.equal(opened,1);
 const data=JSON.stringify({format:'neopep.private-catalog.v2',metadata:manifest([item,{...item,id:P,name:'Já existente'}]),images:[]});
 Object.defineProperty(file,'files',{value:[{size:data.length,text:async()=>data,arrayBuffer:async()=>new TextEncoder().encode(data).buffer}]});
 file.dispatchEvent(new s.window.Event('change',{bubbles:true}));

 const results=s.document.querySelector('[data-inventory-review-results]');
 for(let attempt=0;attempt<100&&!results.querySelector('input[type=checkbox]');attempt++)
  await new Promise(resolve=>setTimeout(resolve,5));
 assert.match(results.textContent,/Guia fictício.*Não habilitado para importação comercial/);
 assert.match(results.textContent,/Já existente.*Já cadastrado/);
 assert.equal(results.querySelector('input[type=checkbox]').disabled,true);
 const buttons=[...results.querySelectorAll('button')];
 buttons.find(button=>button.textContent==='Selecionar todos disponíveis').click();
 buttons.find(button=>button.textContent==='Importar selecionados na loja').click();
 assert.match(s.document.querySelector('[data-inventory-backup-status]').textContent,/Selecione ao menos um material/);
 assert.equal(s.calls.some(([action])=>['product','cart','order'].includes(action)),false);
});


test('Gerenciar exige autorização administrativa para disponibilizar a importação V2',async()=>{
 const s=setup({admin:true});
 Object.assign(s.window.NeoCloud,{admin:false,user:s.context.user});
 await s.ui.load();
 s.document.querySelector('[data-shop=manage]').click();
 await tick();
 assert.equal(s.document.querySelector('[data-inventory-preview-open]'),null);
});

test('atualização silenciosa mantém o DOM e os controles quando o catálogo não mudou',async()=>{
 const s=setup();await s.ui.load();const root=s.document.querySelector('[data-shop-root]'),card=s.document.querySelector('.shop-product');
 await s.ui.load(true,true);assert.equal(s.document.querySelector('[data-shop-root]'),root);assert.equal(s.document.querySelector('.shop-product'),card);
 const orig=s.window.NeoCloud.shop;s.window.NeoCloud.shop=async(a,p)=>{const r=await orig(a,p);if(a==='catalog')return {...r,products:r.products.map(row=>({...row,price_cents:2990}))};return r;};
 await s.ui.load(true,true);assert.notEqual(s.document.querySelector('[data-shop-root]'),root);assert.match(s.document.querySelector('.shop-price').textContent,/29,90/);
});
test('link autorizado mantém detalhe completo mesmo fora da primeira página do catálogo',async()=>{
 const s=setup({ready:true,photoPaths:['fixture/photo.jpg']});const original=s.window.NeoCloud.shop;
 let allowed=true;s.window.NeoCloud.shop=async(a,p)=>{
  if(a==='catalog'){const r=await original(a,p);return {...r,products:[]};}
  if(a==='product_detail'){assert.equal(p.id,P);return {product:allowed?{id:P,active:true,name:'Produto fictício',description:'Descrição completa',category:'Acessórios',price_cents:1990,stock:4,photo_path:'fixture/photo.jpg'}:null};}
  return original(a,p);
 };
 s.ui.openCampaignProduct(P,s.context.user);await s.ui.load();
 assert.ok(s.document.querySelector('.shop-detail-photo img'));assert.match(s.document.querySelector('.shop-description').textContent,/Descrição completa/);assert.ok(s.document.querySelector('.shop-price'));assert.ok(s.document.querySelector('[data-shop=buy]'));assert.ok(s.document.querySelector('.shop-mp'));
 await s.ui.load(true,true);assert.ok(s.document.querySelector('.shop-detail [data-shop=buy]'));
 allowed=false;await s.ui.load(true,true);assert.match(s.document.querySelector('[data-shop-root]').textContent,/Produto indisponível/);assert.equal(s.document.querySelector('.shop-detail-photo img'),null);
});

test('link compartilhado recupera descrição e preço quando o catálogo contém somente a foto',async()=>{
 const s=setup({ready:true,photoPaths:['fixture/photo.jpg']});const original=s.window.NeoCloud.shop;
 let allowed=true,details=0;
 s.window.NeoCloud.shop=async(a,p)=>{
  if(a==='catalog'){const r=await original(a,p);return {...r,products:r.products.map(row=>({id:row.id,active:true,photo_path:'fixture/photo.jpg'}))};}
  if(a==='product_detail'){details++;return {product:allowed?{id:P,active:true,name:'Produto autorizável',description:'Detalhe completo',category:'Acessórios',price_cents:1990,stock:4,photo_path:'fixture/photo.jpg'}:null};}
  return original(a,p);
 };
 s.ui.openCampaignProduct(P,s.context.user);await s.ui.load();
 assert.match(s.document.querySelector('.shop-detail-copy').textContent,/Produto autorizável.*Detalhe completo/);
 assert.match(s.document.querySelector('.shop-price').textContent,/19,90/);
 assert.ok(s.document.querySelector('[data-shop=buy]'));
 assert.ok(s.document.querySelector('[data-shop=add]'));
 const originalDetail=s.document.querySelector('.shop-detail');
 await s.ui.load(true,true);
 assert.equal(details,2);
 assert.equal(s.document.querySelector('.shop-detail'),originalDetail);
 assert.match(s.document.querySelector('.shop-description').textContent,/Detalhe completo/);
 assert.match(s.document.querySelector('.shop-price').textContent,/19,90/);
 allowed=false;
 await s.ui.load(true,true);
 assert.match(s.document.querySelector('main').textContent,/Produto indisponível/);
 assert.equal(s.document.querySelector('.shop-detail'),null);
 assert.equal(s.document.querySelector('[data-shop=buy]'),null);
});
test('resposta tardia do primeiro link não substitui um segundo destino',async()=>{
 const s=setup({ready:true}),original=s.window.NeoCloud.shop;
 const second='22222222-2222-4333-8444-555555555555';
 let release,requested=false;
 s.window.NeoCloud.shop=async(action,payload)=>{
  if(action!=='product_detail')return original(action,payload);
  if(payload.id===P){requested=true;await new Promise(resolve=>{release=resolve;});}
  return {product:{id:payload.id,active:true,name:payload.id===P?'Destino antigo':'Destino atual',description:'Descrição',category:'Teste',price_cents:1990,stock:1}};
 };
 s.ui.openCampaignProduct(P,s.context.user);
 const previous=s.ui.load();
 await tick();
 assert.ok(requested);
 s.ui.openCampaignProduct(second,s.context.user);
 release();
 await previous;
 await tick();
 assert.match(s.document.querySelector('.shop-detail-copy').textContent,/Destino atual/);
 assert.doesNotMatch(s.document.querySelector('main').textContent,/Destino antigo/);
});

test('ficha vetada permanece oculta na vitrine e acessível somente no gerenciamento autorizado',async()=>{
 const s=setup({admin:true}),original=s.window.NeoCloud.shop;
 s.window.NeoCloud.shop=async(action,payload)=>{
  if(action==='product_detail')return {product:null};
  const result=await original(action,payload);
  if(action==='catalog')return {...result,products:result.products.map(p=>({...p}))};
  return result;
 };
 s.ui.openCampaignProduct(P,s.context.user);await s.ui.load();
 assert.equal(s.document.querySelector('.shop-detail'),null);
 assert.equal(s.document.querySelector('[data-shop=buy]'),null);
 s.document.querySelector('[data-shop=manage]').click();await tick();
 assert.ok(s.document.querySelector('[data-shop=edit][data-id="'+P+'"]'));
});


test('clique de compra tem prioridade sobre leitura silenciosa ainda não confirmada',async()=>{
 const s=setup();await s.ui.load();const orig=s.window.NeoCloud.shop;let release,started=false;
 s.window.NeoCloud.shop=async(action,payload)=>{
  if(action==='catalog'){started=true;await new Promise(resolve=>{release=resolve;});const result=await orig(action,payload);return {...result,cart:[],products:result.products.map(p=>({...p,price_cents:999999}))};}
  return orig(action,payload);
 };
 const refresh=s.ui.load(true,true);await tick();assert.ok(started);
 s.document.querySelector('main').innerHTML=s.ui.view(s.context);
 const buy=s.document.querySelector('[data-shop=buy]');assert.equal(buy.disabled,false);buy.click();await tick();
 assert.equal(s.calls.filter(c=>c[0]==='cart').length,1);assert.ok(s.document.querySelector('[data-shop=address]'));
 release();await refresh;await tick();assert.ok(s.document.querySelector('[data-shop=address]'));assert.equal(s.calls.filter(c=>c[0]==='cart').length,1);
});

test('clique durante finalização da leitura silenciosa é atendido uma vez quando a ficha permanece igual',async()=>{
 const s=setup();await s.ui.load();let release;
 const gate=new Promise(resolve=>{release=resolve;});
 s.window.NeoCloud.shopProductInstallments=async(action)=>{await gate;return action==='read'?{products:[]}:null;};
 const refresh=s.ui.load(true,true);await tick();
 const root=s.document.querySelector('[data-shop-root]'),add=root.querySelector('[data-shop=add]');
 add.click();add.click();assert.equal(s.calls.filter(c=>c[0]==='cart').length,0);
 release();await refresh;await tick();assert.equal(s.calls.filter(c=>c[0]==='cart').length,1);
});
