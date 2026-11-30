const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const dist = path.resolve(__dirname, '../dist');
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR8sAAAAASUVORK5CYII=', 'base64');

async function visit(browser, settings, theme, channel, remoteMode=false) {
  const page = await browser.newPage(settings);
  try {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'campaign.test') {
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body><button id="open">Abrir editor</button></body>' });
      }
      if (url.hostname === 'fixture.supabase.co') {
        return route.fulfill({ contentType: 'image/png', body: image });
      }
      return route.abort();
    });
    await page.goto('https://campaign.test/');
    await page.addStyleTag({ path: path.join(dist, 'style.css') });
    await page.addScriptTag({ path: path.join(dist, 'admin/campaign-editor.js') });
    await page.evaluate(({ theme, channel, remoteMode }) => {
      document.documentElement.dataset.theme = theme;
      window.NEO_CONFIG = { supabaseUrl: 'https://fixture.supabase.co' };
      const product = {
        id:'00000000-0000-4000-8000-000000000001', label:'Produto sintético',
        visibility:'allowlist', active:true, stock:4, price_cents:20000,
        gallery:['a.jpg','b.jpg'], thumbnail_path:'a.jpg', dispatch_allowed:false
      };
      window.remoteCalls = [];
      const signed = (bucket, value) => 'https://fixture.supabase.co/storage/v1/object/sign/'+bucket+'/'+value;
      const cloud = {
        user:{id:'fixture-admin'},
        campaignProductDraft:async action => action==='list'?[product]:product,
        campaignThumbnailReady:async()=>true,
        campaignThumbnailURL:async (_,value)=>signed('neo-campaign-thumbnails',value),
        shopPhotoURL:async value=>{window.remoteCalls.push('original');return signed('neo-shop-products',value);},
        campaignWhatsAppSync:async()=>[],
        campaignDispatch:async action=>{window.remoteCalls.push(action);return {};},
        campaignEditor:async action=>{window.remoteCalls.push(action);throw Error('Não deve persistir o bloco no contrato antigo.');}
      };
      if(remoteMode)Object.assign(cloud,{
       campaignMediaUpload:async path=>path,
       campaignImageURL:async path=>signed('neo-campaign-images',path),
       campaignProductRevision:async (action,data)=>{
        if(action!=='save')throw Error('Ação inesperada');
        window.savedRevision={...data,revision:data.revision+1,productRemote:true};
        return window.savedRevision;
       }
      });
      document.querySelector('#open').onclick=()=>NeoCampaignEditor.open({cloud,channel,row:{title:'Rascunho sintético'}});
    }, { theme, channel, remoteMode });
    await page.locator('#open').click();
    await page.getByRole('button', {name:'Adicionar conteúdo'}).click();
    await page.locator('[data-pane-open=product]').click();
    const menu = page.locator('[data-editor-catalog]');
    await menu.getByText('Produto sintético').click();
    const bubble = page.locator('[data-block-id]');
    await bubble.waitFor();
    assert.equal(await bubble.count(), 1);
    assert.equal(await bubble.locator('[data-product-photo]').count(), 2);
    assert.match(await bubble.textContent(), /Restrito/);
    assert.ok(!(await page.evaluate(()=>window.remoteCalls)).includes('original'));
    await bubble.locator('[data-editor=product_photo_down]').first().click();
    const firstThumb=bubble.locator('[data-product-photo]').first();
    await firstThumb.waitFor({state:'visible'});
    assert.match(await firstThumb.getAttribute('src'), /b\.jpg/);
    await bubble.locator('[data-editor=product_photo_remove]').first().click();
    assert.equal(await bubble.locator('[data-product-photo]').count(), 1);
    await bubble.locator('[data-editor=product_clear]').click();
    assert.equal(await bubble.locator('[data-product-photo]').count(), 0);
    await bubble.locator('[data-product-upload]').setInputFiles({name:'inválida.png',mimeType:'image/png',buffer:Buffer.from('inválida')});
    await page.locator('[data-editor-status]').getByText(/Falha ao guardar/).waitFor();
    assert.equal(await bubble.locator('[data-product-photo]').count(), 0);
    const art={name:'arte.png',mimeType:'image/png',buffer:image};
    await bubble.locator('[data-product-upload]').setInputFiles(Array.from({length:13},()=>art));
    await page.locator('[data-editor-status]').getByText(/até 12 imagens/).waitFor();
    assert.equal(await bubble.locator('[data-product-photo]').count(),0);
    await bubble.locator('[data-product-upload]').setInputFiles([art,{...art,name:'arte-2.png'}]);
    await bubble.locator('[data-product-photo]').last().waitFor();
    assert.equal(await bubble.locator('[data-product-photo]').count(),2);
    await page.locator('[data-editor=close]').click();
    await page.locator('#open').click();
    await bubble.locator('[data-product-photo]').last().waitFor();
    assert.equal(await bubble.locator('[data-product-photo]').count(),2);
    if(!remoteMode){
     await bubble.locator('[data-editor=product_restore]').click();
     await page.waitForFunction(()=>document.querySelectorAll('[data-product-photo]').length===2);
    }
    await page.locator('[data-editor=save]').click();
    await page.locator('[data-editor-status]').getByText(remoteMode?/Rascunho privado registrado/:/aguardam a validação/).waitFor();
    if(remoteMode){
     const saved=await page.evaluate(()=>window.savedRevision);
     assert.equal(saved.revision,1);
     assert.equal(saved.draft.blocks[0].product_media.length,2);
     assert.ok(saved.draft.blocks[0].product_media.every(photo=>photo.path?.startsWith('fixture-admin/')));
    }
    assert.ok(!(await page.evaluate(()=>window.remoteCalls)).includes('save'));
    assert.ok(!(await page.evaluate(()=>window.remoteCalls)).includes('publish'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  } finally {
    await page.close();
  }
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try {
    await visit(browser,devices['iPhone X'],'light','whatsapp');
    await visit(browser,devices['iPhone 13'],'dark','app');
    await visit(browser,{...devices['Pixel 7'],viewport:{width:850,height:398}},'dark','whatsapp');
    await visit(browser,{viewport:{width:820,height:1180},isMobile:true,hasTouch:true},'light','app');
    await visit(browser,{viewport:{width:1440,height:900}},'dark','whatsapp',true);
    console.log('5 cenários em Chromium: iPhone X/13, Android paisagem, tablet e desktop.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
