/* Cache limité à l'interface statique : aucune API, photo ou session. */
const CACHE='neopeptideos-shell-20261127-campanhas-estatisticas-producao-6-produto-link-1-backup-v2-private-json-essential-2-demo-1-evidence-2-archive-1-educational-display-1-loja-privada-2-retirada-3-arquivo-direto-1-importacao-seletiva-1-importacao-individual-1-imagens-autorizadas-1-cadastro-comercial-pos-compra-2-financeiro-01-cotacoes-2-regras-3-avisos-4-loja-modal-promocao-1-financeiro-02-admin-1-estabilidade-1-loja-jornada-1-prazo-cotacao-1-detalhe-loja-1-tema-escuro-azul-4-galeria-014-avisos-reenvio-014-finalizacao-014-3-01441-renovacao-1-ui2-01442-private-caption-nutrition-004-account-security-1-biometric-pilot-3-device-bio-1-profile-security-compact-1-connections-1-stage03-agenda-simple-1-stage04-server-gate-1-ux02-replacement-v1-management-batch-v3-collective-general-1-connections-compact-1-agenda-review-1-content-edit-1-rich-1-direct-1-target-1-edit-optin-1-unified-1-consent-choice-1-media-1-composition-1-autonomous-1-groups-1-albums-1';
const ASSETS=['./','index.html','style.css','style.css?v=campanhas-finalizacao-014-3','style.css?v=campanhas-finalizacao-014-3-01441-ui2','style.css?v=campanhas-finalizacao-014-3-01441-ui2-nutrition-004','appearance.js','appearance.js?v=tema-escuro-azul-4','nutrition.js','core.js','cloud.js','cloud.js?v=account-security-1','app.js?v=account-security-1','cloud.js?v=biometric-pilot-3-device-bio-1','cloud.js?v=biometric-pilot-3-device-bio-1-stage02','cloud.js?v=biometric-pilot-3-device-bio-1-stage03','app.js?v=biometric-pilot-3-device-bio-1','admin/biometric-pilot.mjs','app.js?v=biometric-pilot-3-device-bio-1-profile-security-compact-1','profile-security.css?v=profile-security-compact-1','admin/profile-security.mjs?v=profile-security-compact-1','cloud.js?v=campanhas-finalizacao-014-3','cloud.js?v=campanhas-finalizacao-014-3-nutrition-004','captcha.js','captcha.js?v=biometric-pilot-3-device-bio-1','push.js','push.js?v=01441-renovacao-1','community-alerts.js','notification-center.js','shop-core.js','shop-promotions.js','vendor/qr/qrcode.js','vendor/qr/jsQR.js','shop-order-qr.js','shop.js?v=loja-responsiva-16-01442-notices','support.js','media-links.js','pdf-reader.js','library-video.js','library-files.js','library-shelf.js','vendor/pdfjs/pdf.mjs','vendor/pdfjs/pdf.worker.mjs','community.js','library.js','gestures.js','arrival.js','install.js?v=detalhe-loja-1','web-privacy.js','web-privacy.js?v=20261130-1','app.js?v=campanhas-finalizacao-014-3','app.js?v=01441-preparacao-ui2','app.js?v=01441-preparacao-ui2-nutrition-004','admin/agent.js','admin/campaign-editor.js','admin/campaign-editor.js?v=campanhas-finalizacao-014-4-01441-ui2','admin/campaign-central.js','admin/campaign-central.js?v=01441-preparacao','config.js','manifest.webmanifest','assets/background.svg','assets/background-blue.svg','assets/background-light.svg','assets/brands/mercadopago.svg','assets/photo-example-1.png','assets/photo-example-2.png','assets/logo-neopep.png','assets/favicon-32.png','assets/icon-maskable-512.png','assets/icon-192.png','assets/icon-512.png','assets/apple-touch-icon.png'];
const urls=new Set(ASSETS.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 const playerShellAssets=ASSETS.filter(asset=>asset==='./'||asset==='appearance.js'||asset==='appearance.js?v=tema-escuro-azul-4'||asset==='library-video.js'||asset==='library-files.js');
 async function preload(asset){
  const url=new URL(asset,self.registration.scope);
  const response=await fetch(new Request(url,{cache:'reload'}));
  if(!response.ok||response.redirected)throw Error('Shell asset unavailable: '+asset);
  await cache.put(url,response);
 }
 // Do not activate a shell with an incomplete player/reader pair.
 await Promise.all(playerShellAssets.map(preload));
 await Promise.allSettled(ASSETS.filter(asset=>!playerShellAssets.includes(asset)).map(preload));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('neopeptideos-shell-')&&key!==CACHE)await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('message',e=>{if(e.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||!urls.has(u.href))return;e.respondWith((async()=>{try{const response=await fetch(r);if(response.ok&&!response.redirected){const cache=await caches.open(CACHE);await cache.put(r,response.clone())}return response}catch{const cached=await (await caches.open(CACHE)).match(r);return cached||new Response('Sem conexão. Abra o app online primeiro.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})}})())});

const privatePushMessages={
 reminder:'Abra o aplicativo para consultar seus lembretes.',
 support:'Você tem uma nova mensagem privada.',
 community:'Há uma nova postagem na comunidade.',
 library:'Há um novo material disponível na Biblioteca.',
 campaign:'Confira as novidades no NeoPep.',
 campaign_admin:'Há um novo aviso operacional. Confira a Central de Campanhas no painel administrativo.',
 shop:'Seu pedido recebeu uma atualização.'
};
self.addEventListener('push',event=>{
 let tag='neo-reminder',kind='reminder',title='NeoPep',body,campaignId=null,campaignChannel=null;
 try{
  const data=event.data?.json();
  if(/^[a-f0-9-]{36}$/.test(data?.tag))tag=data.tag;
  if(['community','support','library','shop','campaign','campaign_admin'].includes(data?.kind))kind=data.kind;
  if(['campaign','campaign_admin'].includes(kind)&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data?.campaign_id)){
   campaignId=data.campaign_id;
   if(kind==='campaign_admin'&&['app','wa'].includes(data?.campaign_channel))campaignChannel=data.campaign_channel;
  }
  // Private conversation previews are shown only on devices that subscribed
  // to notifications. The server sends only messages authorized for this user.
  if(kind==='shop'&&data?.notice==='payment_confirmed'){title='Compra confirmada';body='Seu pagamento foi aprovado. Acompanhe seu pedido no NeoPep.';}
  else if(kind==='shop'&&data?.notice==='payment_pending'){title='Pagamento pendente';body='Confira o prazo e os detalhes da sua compra no NeoPep.';}
  // Campaign preview is composed server-side from the authorized campaign only.
  if(kind==='campaign'&&typeof data?.campaign_caption==='string'&&data.campaign_caption.trim())body=Array.from(data.campaign_caption.trim()).slice(0,160).join('');
  if(kind==='support'||(kind==='campaign_admin'&&campaignId&&campaignChannel)){
   if(typeof data?.title==='string'&&data.title.trim())title=data.title.trim().slice(0,100);
   if(typeof data?.body==='string'&&data.body.trim())body=data.body.trim().slice(0,kind==='campaign_admin'?280:160);
  }
 }catch{}
 event.waitUntil(self.registration.showNotification(title,{
  body:body||privatePushMessages[kind],tag,
  icon:new URL('assets/icon-192.png',self.registration.scope).href,
  badge:new URL('assets/icon-192.png',self.registration.scope).href,data:{target:kind,campaignId,campaignChannel}
 }));
});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const scope=new URL(self.registration.scope),target=event.notification.data?.target||'reminder',community=['community','support','library'].includes(target),shop=target==='shop';if(target==='campaign_admin'){const admin=new URL('/admin/?admin=campaigns&channel=whatsapp&campaignNotices=1',scope.origin);const {campaignId,campaignChannel}=event.notification.data||{};if(campaignId&&campaignChannel){admin.searchParams.set('channel',campaignChannel==='wa'?'whatsapp':'app');admin.searchParams.delete('campaignNotices');admin.searchParams.set('campaignNoticeId',campaignId);}for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){const url=new URL(client.url);if(url.href===admin.href){await client.focus();return}}await self.clients.openWindow(admin.href);return}for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){const url=new URL(client.url);if(url.origin===scope.origin&&url.pathname.startsWith(scope.pathname)){await client.focus();if(target==='campaign')client.postMessage({type:'NEO_OPEN_CAMPAIGNS',campaignId:event.notification.data?.campaignId||null});else if(shop)client.postMessage({type:'NEO_OPEN_SHOP_ORDERS'});else client.postMessage({type:community?'NEO_OPEN_COMMUNITY':'NEO_OPEN_REMINDERS',direct:target==='support',library:target==='library'});return}}await self.clients.openWindow(new URL(target==='campaign'?(event.notification.data?.campaignId?'?campanha='+encodeURIComponent(event.notification.data.campaignId)+'#inicio':'#inicio'):shop?'?meus_pedidos=1#loja':target==='support'?'?conversa=1#comunidade':community?'#comunidade':'#lembretes',scope).href)})())});
