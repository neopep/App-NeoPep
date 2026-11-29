const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),{parseHTML}=require('linkedom'),C=require('../dist/shop-core.js'),{webcrypto}=require('node:crypto');
const P='20000000-0000-4000-8000-000000000001',O='10000000-0000-4000-8000-000000000001';
function setup({ready=false,admin=false,gallery=false,promotions=false,initialMethod='any',initialCoupon='',rejectOrder=false,photoPaths=[],url='https://app.test/neo/#loja',onInterval=()=>{}}={}){const {window}=parseHTML('<html><body><main></main></body></html>');const calls=[],navigation=[];let cart=[],addresses=[],couponCode=initialCoupon,paymentMethod=initialMethod;const promotionRows=[];const settings={seller_name:'Loja Teste',seller_document:'12345678901',business_address:'Rua Comercial 100',support_email:'loja@example.test',returns_policy:'Condições de troca da loja.',shipping_ready:true,shipping_cents:500,payments_ready:ready,payment_environment:'test',delivery_min:3,delivery_max:8};const products=[{id:P,name:'Produto de teste',description:'Descrição',category:'Acessórios',price_cents:1990,stock:4,active:true,photo_path:photoPaths[0]||null,photo_paths:photoPaths}];window.NeoShopCore=C;window.NeoCloud={shop:async(action,payload)=>{calls.push([action,payload]);if(action==='catalog')return {products,settings,cart,can_manage:admin,promotions_ready:promotions,...(gallery?{shop_extensions:{gallery:true,delete_product:true,max_photos:6}}:{})};if(action==='promotions')return {mode:'best',rules:promotionRows};if(action==='promotion_save'){promotionRows.push({...payload,id:'rule-1'});return {id:'rule-1'}}if(action==='discount_settings')return {ok:true};if(action==='discount_options'){couponCode=payload.coupon_code;paymentMethod=payload.payment_method;return {ok:true}}if(action==='delete_product'){const index=products.findIndex(p=>p.id===payload.id);if(index>=0)products.splice(index,1);return {ok:true}}if(action==='product'){Object.assign(products[0],payload);return {id:P}}if(action==='cart'){cart=payload.items;return cart}if(action==='quote')return {...settings,subtotal_cents:cart.reduce((n,r)=>n+1990*r.quantity,0),total_cents:cart.reduce((n,r)=>n+1990*r.quantity,500)-(promotions&&cart.some(r=>r.quantity>=2)?398:0),...(promotions?{discount_cents:cart.some(r=>r.quantity>=2)?398:0,discounts:cart.some(r=>r.quantity>=2)?[{id:'auto',name:'Duas unidades · 10%',amount_cents:398}]:[],coupon_code:couponCode,payment_method:paymentMethod,coupon_message:couponCode?'Cupom registrado.':'',quote_token:'server-token'}:{})};if(action==='order'){if(rejectOrder)throw Error('Os valores ou descontos mudaram.');return {id:O,status:'awaiting_payment'}};if(action==='manage_orders')return [];if(action==='orders')return [{id:O,items:[],address:{},total_cents:2490,status:'awaiting_payment',fulfillment:'processing',created_at:new Date().toISOString()}];return {ok:true}},shopAddress:async(action,payload)=>{calls.push(['shopAddress:'+action,payload]);if(action==='list')return addresses;if(action==='save'){const saved={...payload,id:payload.id||'10000000-0000-4000-8000-000000000099'};addresses=[saved];return saved}throw Error('Unexpected address action: '+action)},shopPhotoURL:async path=>'https://images.example.test/'+encodeURIComponent(path),uploadShopPhoto:async blob=>{calls.push(['upload',blob]);return 'A/upload-'+calls.filter(c=>c[0]==='upload').length+'.jpg'},shopPayment:async()=>({payment_url:'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x',environment:'test'})};const location={href:url,assign:value=>navigation.push(value)},ctx={window,document:window.document,location,history:{replaceState:(a,b,value)=>location.href=value},URL,Date,Intl,crypto:webcrypto,requestAnimationFrame:cb=>queueMicrotask(()=>cb(0)),setTimeout,clearTimeout,setInterval:(fn,ms)=>{onInterval(fn,ms);return 0}};window.location=location;window.confirm=()=>true;ctx.FormData=class extends Map{constructor(form){super();for(const input of form.querySelectorAll('input[name],textarea[name],select[name]'))if(input.type!=='checkbox'||input.checked)this.set(input.getAttribute('name'),input.type==='checkbox'?(input.getAttribute('value')||'on'):input.value)}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/shop-promotions.js','utf8'),ctx);vm.runInContext(fs.readFileSync('dist/shop.js','utf8'),ctx);const ui=window.NeoShop,context={cloud:true,user:{id:'A',email:'buyer@example.test'},sanitizePhoto:async file=>file};window.document.querySelector('main').innerHTML=ui.view(context);return {ui,context,document:window.document,window,calls,navigation}}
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

test('Gerenciar opens a private JSON preview and performs no catalog writes',async()=>{
 const s=setup({admin:true});
 const cloud=s.window.NeoCloud;
 const item={id:P,name:'Guia fictício de escrita',description:'Exercícios fictícios.',category:'Material educativo',
  price_cents:1200,stock:1,active:false,featured:false,payment_name:'Guia fictício',photo_paths:[]};
 const manifest=records=>({records,visibility_rules:records.map(row=>({product_id:row.id,mode:'allowlist'})),
  visibility_members:[],promotions:[],acquisitions:[],costs:[],fx_rates:[],files:[]});
 Object.assign(cloud,{admin:true, user:s.context.user,shopCatalogBackup:async()=>manifest([]),
  privateReviewStatus:async()=>({designated:true,current_reviewer:false}),
  privateReviewCapabilities:async()=>({submit_json:true}),
  privateReviewSubmitJSON:async(hash,rows)=>{s.calls.push(['private-json',{hash,rows}]);return {id:P};}});
 await s.ui.load();
 s.document.querySelector('[data-shop=manage]').click();
 await tick();
 const file=s.document.querySelector('[data-inventory-backup-file]');
 const button=s.document.querySelector('[data-inventory-preview-open]');
 assert.equal(button.textContent,'Carregar JSON de produtos');
 let opened=0;
 file.click=()=>{opened++;};
 button.click();
 assert.equal(opened,1);
 const data=JSON.stringify({format:'neopep.private-catalog.v2',metadata:manifest([item]),images:[]});
 Object.defineProperty(file,'files',{value:[{size:data.length,text:async()=>data,arrayBuffer:async()=>new TextEncoder().encode(data).buffer}]});
 file.dispatchEvent(new s.window.Event('change',{bubbles:true}));
 await tick();
 assert.match(s.document.querySelector('[data-inventory-backup-status]').textContent,/1 novos.*1 pendentes/);
 assert.match(s.document.querySelector('[data-inventory-review-results]').textContent,/Guia fictício.*responsável pela revisão documental/);
 assert.equal(s.calls.some(([action])=>action==='private-json'),false);
 const send=[...s.document.querySelectorAll('button')].find(button=>button.textContent==='Encaminhar à revisão privada');
 send.click();
 for(let attempt=0;attempt<300&&!s.calls.some(([action])=>action==='private-json');attempt++)
  await new Promise(resolve=>setTimeout(resolve,10));
 const submitted=s.calls.find(([action])=>action==='private-json');
 assert.ok(submitted,'O resumo deve ser enviado após o cálculo assíncrono do hash');
 const submission=submitted[1];
 assert.match(submission.hash,/^[a-f0-9]{64}$/);
 assert.deepEqual(JSON.parse(JSON.stringify(submission.rows)),[{id:P,name:item.name,category:item.category,description:item.description,state:'new'}]);
 assert.equal(s.calls.some(([action])=>['product','cart','order'].includes(action)),false);
});

test('Gerenciar reuses the original fingerprint for the reviewed selection and refreshes private drafts',async()=>{
 const s=setup({admin:true});
 const item={id:P,name:'Caderno de exercícios fictício',description:'Exercícios fictícios.',category:'Papelaria',
  price_cents:1200,stock:1,active:false,featured:false,payment_name:'Caderno fictício',photo_paths:[]};
 const manifest=records=>({records,visibility_rules:records.map(row=>({product_id:row.id,mode:'allowlist'})),
  visibility_members:[],promotions:[],acquisitions:[],costs:[],fx_rates:[],files:[]});
 let stored=false;
 const operations=[];
 Object.assign(s.window.NeoCloud,{admin:true,user:s.context.user,shopCatalogBackup:async()=>manifest([]),
  privateCatalogImport:async(hash,rows,preview,selected)=>{
   operations.push({hash,rows,preview,selected});
   const state=selected?'imported':stored?'draft':'new';
   if(selected)stored=true;
   return {opinion:'1',session:'fixture',rows:[{id:P,state}]};
  },
  privateCatalogDrafts:async()=>stored?[{product_id:P,name:item.name,category:item.category}]:[]});
 await s.ui.load();
 s.document.querySelector('[data-shop=manage]').click();
 await tick();
 const file=s.document.querySelector('[data-inventory-backup-file]');
 const json=JSON.stringify({format:'neopep.private-catalog.v2',metadata:manifest([item]),images:[]});
 Object.defineProperty(file,'files',{value:[new Blob([json])]});
 file.dispatchEvent(new s.window.Event('change',{bubbles:true}));
 await tick();
 const findButton=text=>[...s.document.querySelectorAll('button')].find(button=>button.textContent===text);
 const waitFor=async(predicate)=>{
  for(let attempt=0;attempt<100&&!predicate();attempt++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(predicate());
 };
 findButton('Consultar importação revisada').click();
 await waitFor(()=>findButton('Selecionar todos os autorizados'));
 findButton('Selecionar todos os autorizados').click();
 findButton('Importar seleção como rascunho privado').click();
 await waitFor(()=>s.document.querySelector('[data-private-catalog-drafts]').textContent.includes(item.name));
 assert.equal(operations.length,3);
 assert.ok(operations.every(operation=>operation.hash===operations[0].hash));
 assert.match(operations[0].hash,/^[0-9a-f]{64}$/);
 assert.equal(operations[1].selected.join(','),P);
 assert.equal(operations[1].preview.opinion,'1');
 assert.doesNotMatch(JSON.stringify(operations[1].rows),/price_cents|stock|photo_paths/);
 assert.equal(s.calls.some(([action])=>['product','cart','order'].includes(action)),false);
});

test('public shop shortcut is visible only to administrators with store access',async()=>{
 for(const [canManage,admin,expected] of [[true,true,true],[true,false,false],[false,true,false]]){
  const s=setup({admin:canManage});
  s.context.admin=admin;
  await s.ui.load();
  assert.equal(!!s.document.querySelector('.shop-header-actions a[href="/vitrine/"]'),expected);
 }
});

test('commercial onboarding invitation can appear before order creation',async()=>{
 const s=setup();
 await s.ui.load();
 assert.doesNotMatch(s.ui.view(s.context),/Você ganhou acesso/);
 assert.match(s.ui.view({...s.context,showAppInvite:true}),/Você ganhou acesso ao aplicativo NeoPep/);
 assert.equal(s.calls.some(([action])=>action==='order'),false);
});
