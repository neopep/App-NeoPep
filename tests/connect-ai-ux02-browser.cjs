const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const modules = ['assisted','autonomous','management','connections','tools','knowledge','history','install'];
const host = 'http://127.0.0.1';
const files = {
 '/admin-connect-ai.js':'dist/admin/admin-connect-ai.js',
 '/connect-ai-knowledge.js':'dist/admin/connect-ai-knowledge.js',
 '/connect-ui.css':'dist/admin/connect-ui.css',
 '/style.css':'dist/style.css',
 '/autonomous-schedule-admin.mjs':'dist/admin/autonomous-schedule-admin.mjs'
};
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/connect-ui.css"><main id="fixture"><div class="neo-campaign-toolbar"></div></main><script src="/connect-ai-knowledge.js"></script><script src="/admin-connect-ai.js"></script>';

async function main(){
 const server=http.createServer(async(req,res)=>{
  const file=files[new URL(req.url,host).pathname];
  if(!file){res.setHeader('content-type','text/html');res.end(html);return;}
  res.setHeader('content-type',file.endsWith('.css')?'text/css':'application/javascript');
  res.end(await fs.readFile(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const engine=process.env.UX02_ENGINE||'chromium';
 let browser;
 try{
  browser=engine==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  const output=process.env.UX02_SHOTS||'/tmp/neo-ux02-shots';
  await fs.mkdir(output,{recursive:true});
  const page=await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const widths=process.env.UX02_FAST?[390]:[320,375,390,430,768,1280];
  for(const width of widths){
   await page.setViewportSize({width,height:850});
   await page.goto(host+':'+server.address().port);
   await page.evaluate(()=>window.NeoAdminConnectAI.mount(document.querySelector('#fixture')));
   await page.locator('[data-connect-ai-open]').click();
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    for(const module of modules){
     await page.locator('[data-ai-module-card='+module+']').click();
     const dialog=page.locator('dialog');
     assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false,module+' '+width+' '+theme);
     if(width===390||width===1280)await dialog.screenshot({path:path.join(output,engine+'-'+module+'-'+width+'-'+theme+'.png'),animations:'disabled'});
     await page.locator('[data-ai-back]').click();
     assert.equal(await page.locator('[data-ai-module-card='+module+']').evaluate(el=>el===document.activeElement),true);
    }
   }
  }
  await page.setViewportSize({width:390,height:850});
  await page.locator('[data-ai-module-card=autonomous]').click();
  await page.evaluate(async()=>{
   const {mountAutonomousScheduleAdmin}=await import('/autonomous-schedule-admin.mjs');
   const panel=document.querySelector('[data-connect-ai-autonomous]');
   panel.ontoggle=null;
   window.phases=[];
   const id='00000000-0000-4000-8000-000000000001';
   mountAutonomousScheduleAdmin(document.querySelector('[data-connect-ai-autonomous] [data-schedule-controls]'),{
    enabled:true,connectionId:id,biometric:{cancel(){},async ready(){throw Error('isolated, no biometric verification');}},
    listOptions:async ch=>({campaigns:[{campaign_id:id,title:'Campanha fictícia '+ch}],targets:[{id,name:'Destino fictício '+ch}]}),
    rpc:async(_,x)=>{window.phases.push(x.p_phase);return {data:[]};}
   });
  });
  const panel=page.locator('[data-connect-ai-autonomous]');
  await panel.getByRole('button',{name:'Nova autorização'}).click();
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).check();
  const channels=panel.getByRole('group',{name:'Canal',exact:true});
  await channels.getByRole('button',{name:'App',exact:true}).click();await panel.getByRole('checkbox',{name:'Campanha fictícia app'}).waitFor();
  await channels.getByRole('button',{name:'WhatsApp',exact:true}).click();
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).isChecked(),true);
  await panel.getByRole('searchbox',{name:'Buscar campanhas'}).fill('ausente');
  assert.equal(await panel.getByText('Nenhum resultado.').count(),1);
  await panel.getByRole('searchbox',{name:'Buscar campanhas'}).fill('');
  await panel.getByRole('checkbox',{name:'Destino fictício whatsapp'}).check();
  const shot=async stage=>page.locator('dialog').screenshot({path:path.join(output,engine+'-autonomia-'+stage+'.png'),animations:'disabled'});
  await shot('1-escopo');await panel.getByRole('button',{name:'Continuar'}).click();
  const local=minutes=>new Date(Date.now()+(minutes-180)*60000).toISOString().slice(0,16);
  await panel.getByLabel('Início em Brasília').fill(local(10));
  await panel.getByLabel('Fim em Brasília').fill(local(60));
  await shot('2-periodo');await panel.getByRole('button',{name:'Continuar'}).click();
  await panel.getByText('Campanha fictícia whatsapp',{exact:true}).last().waitFor();
  await shot('3-revisao');await panel.getByRole('button',{name:'Continuar'}).click();
  await shot('4-confirmacao');
  assert.deepEqual(await page.evaluate(()=>window.phases),['list']);
  assert.deepEqual(errors,[]);
  console.log(engine+': '+(widths.length*16)+' combinações de subtela, tema e largura; foco, seleção e revisão sem mutações.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
