const assert = require('node:assert/strict');
const {chromium} = require(process.env.NEO_PLAYWRIGHT || 'playwright');

(async () => {
 const browser = await chromium.launch({executablePath:process.env.NEO_CHROMIUM || undefined,args:['--no-sandbox']});
 try {
  for (const theme of ['light','dark']) for (const [channel,width] of [['app',360],['whatsapp',1280]]) {
   const page=await browser.newPage({viewport:{width,height:800},colorScheme:theme});
   await page.setContent('<html data-theme="'+theme+'"><meta name="viewport" content="width=device-width"><main id="central"></main></html>');
   await page.addStyleTag({path:process.argv[3] || 'dist/style.css'});
   await page.addScriptTag({path:process.argv[2] || 'dist/admin/campaign-central.js'});
   await page.evaluate(channel=>{
    const campaign={campaign_id:'c1',title:'Campanha IA',creation_origin:'connect_ai',created_at:'2026-12-03T19:00:00Z',paused_at:null};
    window.calls=[];
    const cloud={user:{id:'fixture'},async campaignCentral(action,data){
     if(action==='list')return [campaign,{...campaign,campaign_id:'c2',title:'Manual',creation_origin:'manual'}];
     if(action==='schedule_batch_capabilities')return {enabled:true};
     if(action==='schedule_batch_preview'){
      window.calls.push(data);
      return {id:'p1',action:'schedule_global',publications:[{publication_id:'a1',campaign_title:campaign.title,publication_title:'Publicação',local_time:'2026-12-25T14:00',destination_labels:['<Grupo autorizado>']}]};
     }
     return [];
    },async campaignOperationBrowser(phase,id,selected){
     if(selected!==channel)throw Error('review changed');
     if(phase==='status'){
      window.calls.push(phase);
      return {id,state:'pending'};
     }
     if(phase!=='review')throw Error('review changed');
     window.calls.push(phase);
     return {id};
    },async confirmCampaignOperation(id,selected,stillCurrent){
     if(!stillCurrent()||selected!==channel)throw Error('review changed');
     if(!window.calls.includes('uncertain')){
      window.calls.push('uncertain');
      throw Error('synthetic response loss');
     }
     window.calls.push(id);
     return {id,action:'schedule_global',state:'registered',publications:[{publication_id:'a1',batch_id:'r1'}]};
    }};
    window.NeoCampaignCentral.mount({root:document.querySelector('main'),cloud,legacy:()=>[],channel}).load();
   },channel);
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.getByRole('checkbox',{name:'Selecionar campanha'}).first().check();
   assert.equal(await page.getByLabel('Criado com IA').count(),1);
   await page.getByRole('searchbox').fill('Manual');
   await page.getByRole('searchbox').press('Tab');
   assert.equal(await page.getByRole('checkbox',{name:'Selecionar campanha'}).count(),1);
   await page.getByRole('button',{name:'Revisar agendamento das campanhas selecionadas'}).click();
   await page.getByText('<Grupo autorizado>',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Confirmar com autenticador'}).click();
   await page.getByText('Confirmação indisponível',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Confirmar com autenticador'}).click();
   await page.getByText('Consulte os recibos antes',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Consultar recibos'}).click();
   await page.getByText('Agendamento pendente',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Confirmar com autenticador'}).click();
   await page.getByText('Recibo r1',{exact:false}).waitFor();
   const [request,phase,uncertain,status,id]=await page.evaluate(()=>window.calls);
   assert.equal(request.scope,'global');
   assert.equal(request.channel,channel);
   assert.deepEqual(request.campaign_ids,['c1']);
   assert.equal(phase,'review');
   assert.equal(uncertain,'uncertain');
   assert.equal(status,'status');
   assert.equal(id,'p1');
   assert.deepEqual(errors,[]);
   await page.close();
  }
 } finally { await browser.close(); }
})().catch(error=>{ console.error(error);process.exitCode=1; });
