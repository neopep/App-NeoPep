const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try {
  for(const [width,enabled] of [[1440,true],[375,true],[375,false]]){
   const page=await browser.newPage({viewport:{width,height:812}});
   page.setDefaultTimeout(4000);
   try {
    const origin='https://app.neopep.com.br';
    await page.route('**/*',route=>route.request().url()===origin+'/'
     ? route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">'})
     : route.abort());
    await page.goto(origin+'/');
    await page.addScriptTag({path:path.join(__dirname,'../dist/admin/campaign-editor.js')});
    await page.addStyleTag({path:path.join(__dirname,'../dist/style.css')});
    await page.evaluate(enabled=>{
     window.NEO_CONFIG={campaignProductionAppOperationConfirmation:enabled};
     window.appReviewCalls=[];
     const uuid='00000000-0000-4000-8000-000000000001';
     const campaignId='00000000-0000-4000-8000-000000000002';
     const settings={audience:'all',targets:[],popup_enabled:true,push_requested:false,frequency_hours:24,
      max_views:2,priority:50,weekdays:[0,1],opens_at:'08:00',closes_at:'18:00'};
     const blocks=[{id:uuid,type:'text',text:'Publicação App de teste'}];
     NeoCampaignEditor.open({channel:'app',publication:{id:uuid,campaignId,title:'Campanha'},cloud:{
      user:{id:uuid},
      campaignOperationBrowser:async(phase,input,channel)=>{
       appReviewCalls.push([phase,input.id,channel]);
       return {id:uuid,campaign_id:campaignId,publication_id:uuid,revision:1,action:'app_schedule',
        title:'Publicação',planned_local:'2027-01-11T10:00',settings,blocks};
      },
      confirmCampaignOperation:async(id,channel)=>{
       appReviewCalls.push(['confirm',id,channel]);
       return {state:'registered',batch_id:id};
      }
     },remote:{editor_id:uuid,campaign_id:campaignId,revision:1,draft:{
      title:'Publicação',groups:[],timezone:'America/Sao_Paulo',planned_local:'2027-01-11T10:00',
      audience:'all',app_settings:settings,blocks
     }}});
    },enabled);
    const editor=page.locator('dialog[open]');
    await editor.getByRole('button',{name:'Publicação e agendamento',exact:true}).click();
    const code=editor.getByRole('button',{name:'Revisar código',exact:true});
    if(!enabled){
     assert.equal(await code.count(),0);
     continue;
    }
    page.once('dialog',prompt=>prompt.accept('00000000-0000-4000-8000-000000000001'));
    await code.click();
    await editor.getByText('Confirmar o agendamento App?',{exact:true}).waitFor();
    assert.match(await editor.locator('[data-confirm-content]').textContent(),/Publicação App de teste/);
    assert.match(await editor.locator('[data-confirm-content]').textContent(),/Sem push/);
    assert.deepEqual((await page.evaluate(()=>appReviewCalls)).map(item=>item[0]),['review']);
    await editor.getByRole('button',{name:'Confirmar',exact:true}).click();
    assert.deepEqual((await page.evaluate(()=>appReviewCalls)).map(item=>[item[0],item[2]]),
     [['review','app'],['confirm','app']]);
   } finally { await page.close(); }
  }
  console.log('App: revisão e confirmação simuladas em desktop e celular, com gate fechado por padrão.');
 } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
