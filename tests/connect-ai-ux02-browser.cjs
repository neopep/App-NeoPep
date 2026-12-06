const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const modules = ['assisted','autonomous','management','connections','tools','knowledge','history','install'];
const host = 'http://127.0.0.1';
const files = {
 '/connect-ai-indicators.mjs':'dist/admin/connect-ai-indicators.mjs',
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
  if(!file){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
  res.setHeader('content-type',file.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8');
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
     assert.equal(await dialog.locator('h2').innerText(),await page.locator('[data-ai-module-card='+module+']').innerText());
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
   window.phases=[];window.bio=[];window.deferApp=false;
   const id='00000000-0000-4000-8000-000000000001';
   const second='00000000-0000-4000-8000-000000000002';
   const fixture=ch=>({
    campaigns:[{campaign_id:id,title:'Campanha fictícia '+ch},...(window.dropCampaign?[]:[{campaign_id:second,title:'Alternativa '+ch}])],
    targets:[{id,name:'Destino fictício '+ch},{id:second,name:'Outro destino '+ch}]
   });
   window.controller=mountAutonomousScheduleAdmin(panel.querySelector('[data-schedule-controls]'),{
    enabled:true,connectionId:id,biometric:{
     cancel(){window.bio.push('cancel');},
     async ready(){window.bio.push('ready');return true;},
     async prepare(){window.bio.push('prepare');},
     complete(){
      window.bio.push('gesture');
      return new Promise(resolve=>{window.resolveProof=()=>resolve(id);});
     }
    },
    listOptions:ch=>window.deferApp&&ch==='app'
     ?new Promise(resolve=>{window.resolveApp=()=>resolve(fixture(ch));}):Promise.resolve(fixture(ch)),
    rpc:async(_,x)=>{
     window.phases.push(x.p_phase);
     if(x.p_phase==='grant_arm'){window.testTerms=x.p_data.terms;return {data:{state:'armed',id}};}
     if(x.p_phase!=='list')throw Error('Unexpected mutation');
     return {data:[{connection_id:id,id,remaining:2,activated_at:new Date().toISOString(),
      expires_at:new Date(Date.now()+86400000).toISOString(),
      terms:{whatsapp:[id],targets:{whatsapp:[id]},max:3}}]};
    }
   });
  });
  const panel=page.locator('[data-connect-ai-autonomous]');
  await panel.getByRole('button',{name:'Nova autorização'}).click();
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).check();
  await panel.getByRole('checkbox',{name:'Alternativa whatsapp'}).check();
  const channels=panel.getByRole('group',{name:'Canal',exact:true});
  await channels.getByRole('button',{name:'App',exact:true}).click();await panel.getByRole('checkbox',{name:'Campanha fictícia app'}).waitFor();
  await channels.getByRole('button',{name:'WhatsApp',exact:true}).click();
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).isChecked(),true);
  await page.evaluate(()=>{window.deferApp=true;});
  await channels.getByRole('button',{name:'App',exact:true}).click();
  await page.waitForFunction(()=>typeof window.resolveApp==='function');
  await channels.getByRole('button',{name:'WhatsApp',exact:true}).click();
  await page.evaluate(()=>window.resolveApp());
  assert.equal(await panel.getByRole('checkbox',{name:'Alternativa whatsapp'}).isChecked(),true);
  assert.equal(await panel.getByRole('checkbox',{name:'Alternativa app'}).count(),0);
  await page.evaluate(()=>window.controller.refresh());
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:'Alternativa whatsapp'}).isChecked(),true);
  await panel.getByRole('searchbox',{name:'Buscar campanhas'}).fill('ausente');
  assert.match(await panel.getByRole('list',{name:'Campanhas selecionadas'}).innerText(),/Campanha fictícia whatsapp[\s\S]*Alternativa whatsapp/);
  assert.equal(await panel.getByText('Nenhum resultado.').count(),1);
  await panel.getByRole('searchbox',{name:'Buscar campanhas'}).fill('');
  await panel.getByRole('checkbox',{name:'Destino fictício whatsapp'}).check();
  await panel.getByRole('checkbox',{name:'Outro destino whatsapp'}).check();
  await panel.getByRole('searchbox',{name:'Buscar destinos'}).fill('ausente');
  assert.match(await panel.getByRole('list',{name:'Destinos selecionados'}).innerText(),/Destino fictício whatsapp[\s\S]*Outro destino whatsapp/);
  const shot=async stage=>{
   const dialog=page.locator('dialog');
   await dialog.evaluate(element=>{element.scrollTop=0;});
   await dialog.screenshot({path:path.join(output,engine+'-autonomia-'+stage+'.png'),animations:'disabled'});
  };
  await shot('1-escopo');await panel.getByRole('button',{name:'Continuar'}).click();
  const local=minutes=>new Date(Date.now()+(minutes-180)*60000).toISOString().slice(0,16);
  await panel.getByLabel('Início em Brasília').fill(local(10));
  await panel.getByLabel('Fim em Brasília').fill(local(60));
  await shot('2-periodo');await panel.getByRole('button',{name:'Continuar'}).click();
  await panel.getByText('Campanha fictícia whatsapp, Alternativa whatsapp',{exact:true}).waitFor();
  await shot('3-revisao');await panel.getByRole('button',{name:'Continuar'}).click();
  await shot('4-confirmacao');
  assert.equal(await page.evaluate(()=>window.phases.every(x=>x==='list')),true);
  await panel.getByRole('button',{name:'Preparar Face ID / biometria',exact:true}).click();
  await panel.getByRole('button',{name:'Confirmar com Face ID / biometria',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.bio.filter(x=>x!=='cancel')),['ready','prepare']);
  assert.equal(await page.evaluate(()=>window.testTerms.whatsapp.length),2);
  assert.equal(await page.evaluate(()=>window.testTerms.targets.whatsapp.length),2);
  assert.equal(await page.evaluate(()=>Object.hasOwn(window.testTerms,'app')),false);
  await panel.getByRole('button',{name:'Confirmar com Face ID / biometria',exact:true}).click();
  await page.waitForFunction(()=>typeof window.resolveProof==='function');
  await page.evaluate(()=>{window.dropCampaign=true;window.controller.refresh();window.resolveProof();});
  await panel.getByRole('heading',{name:'Escopo',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.bio.filter(x=>x!=='cancel')),['ready','prepare','gesture']);
  assert.equal(await page.evaluate(()=>window.phases.includes('grant_confirm')),false);
  await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).waitFor();
  assert.equal(await panel.getByRole('checkbox',{name:'Campanha fictícia whatsapp'}).isChecked(),true);
  assert.equal(await panel.getByRole('checkbox',{name:'Alternativa whatsapp'}).count(),0);
  await panel.getByRole('button',{name:'Cancelar',exact:true}).click();
  await panel.getByText('2 de 3 ocorrências restantes',{exact:true}).waitFor();
  await panel.getByText('Validade em Brasília',{exact:true}).waitFor();
  if(files['/connect-ai-indicators.mjs']&&process.env.UX02_INDICATORS==='1'){
   await page.goto(host+':'+server.address().port);
   await page.evaluate(()=>{
    const id='00000000-0000-4000-8000-000000000001';
    const other='00000000-0000-4000-8000-000000000002';
    const link={id,label:'Conexão sintética',expires_at:'2099-01-01T00:00:00Z',scopes:['campaigns:manage']};
    window.NeoCloud={
     user:{id},campaignManagementV82Available:true,connectAIAvailable:true,
     connectAIConnections:async()=>[link,{...link,id:other,label:'Segunda conexão sintética',revoked_at:'2026-12-06T10:00:00Z'}],
     connectAdmin:async()=>{window.globalWindowsRead=true;throw Error('Leitura global proibida');},
     campaignManagementV82Browser:async()=>({
      listOptions:async({connection_id,after})=>{
       if(connection_id===other)return {state:'disabled',next:null,items:[]};
       if(after)return {state:'ok',next:null,items:[
        {id:other,request_id:other,channel:'whatsapp',action:'pause',expires_at:'2026-12-06T10:00:00Z',state:'expired'}
       ]};
       return {state:'ok',next:other,items:[
        {id,request_id:id,channel:'app',action:'app_pause',expires_at:'2026-12-06T10:00:00Z',state:'recorded'}
       ]};
      },
      rpc:async(_,args)=>{if(args.p_phase!=='status')throw Error('Mutação inesperada');return {data:{state:'completed',connection_id:id,request_id:id}};}
     }),
     readConnectAIToolCatalog:async()=>({state:'ok',connectionId:id,observedAt:'2026-12-06T10:00:00Z',items:[
      {id:'read',title:'Consulta sintética',category:'Leitura',description:'Exemplo de teste',availability:'available'},
      {id:'write',title:'Operação sintética',category:'Campanhas',description:'Exemplo de teste',availability:'restricted'}
     ]})
    };
    window.NeoAdminConnectAI.mount(document.querySelector('#fixture'));
   });
   await page.locator('[data-connect-ai-open]').click();
   await page.locator('[data-ai-module-card=history]').click();
   await page.getByText('App · Registrada · Validade da proposta:',{exact:false}).waitFor();
   const history=page.locator('[data-connect-ai-history]');
   assert.equal(await history.getByLabel('Desde (Brasília)').isDisabled(),true);
   assert.equal(await history.getByLabel('Até (Brasília)').isDisabled(),true);
   await page.getByRole('button',{name:'Consultar recibo',exact:true}).click();
   await page.getByText('Concluída',{exact:true}).waitFor();
   await history.locator('select').nth(1).selectOption('whatsapp');
   await page.getByText('Nenhum registro nas páginas lidas para estes filtros.').waitFor();
   await history.getByRole('button',{name:'Carregar mais'}).click();
   await page.getByText('WhatsApp · Expirada · Validade da proposta:',{exact:false}).waitFor();
   await history.locator('select').first().selectOption({label:'Segunda conexão sintética'});
   await page.getByText('Histórico indisponível para esta conexão.').waitFor();
   assert.equal(await page.getByText('WhatsApp · Expirada · Validade da proposta:',{exact:false}).count(),0);
   await page.locator('[data-ai-back]').click();
   await page.locator('[data-ai-module-card=connections]').click();
   await page.getByText('Diagnóstico por titular indisponível nesta sessão.').waitFor();
   assert.equal(await page.evaluate(()=>Boolean(window.globalWindowsRead)),false);
   await page.locator('[data-ai-back]').click();
   await page.locator('[data-ai-module-card=tools]').click();
   await page.getByText('1 disponíveis de 2 listadas',{exact:false}).waitFor();
   await page.getByRole('searchbox',{name:'Buscar ferramenta'}).fill('consulta');
   assert.equal(await page.getByText('Operação sintética').count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log(engine+': '+(widths.length*16)+' combinações de subtela, tema e largura; foco, seleção e revisão sem mutações.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
