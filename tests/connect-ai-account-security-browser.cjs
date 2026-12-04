const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const moduleSource=fs.readFileSync(path.join(__dirname,'../dist/admin/assisted-schedule-admin.mjs'),'utf8');

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const profile of [{viewport:{width:1280,height:800}},devices['iPhone 13'],devices['Pixel 7']]){
   const page=await browser.newPage(profile);
   await page.route('https://fixture.invalid/**',route=>route.fulfill(route.request().url().endsWith('.mjs')
    ?{contentType:'application/javascript',body:moduleSource}:{contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><main></main>'}));
   await page.goto('https://fixture.invalid/');
   await page.evaluate(async()=>{
    const {mountAuthenticator,mountSchedulingDevices}=await import('/security.mjs');
    let recent=false;
    mountAuthenticator(document.querySelector('main'),{
     status:async()=>false,
     begin:async()=>{
      if(!recent){recent=true;throw Error('browser_reauth_required');}
      return {qr:'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E',manual:'FIXTUREBASE32KEY'};
     },
     confirm:async code=>{if(code!=='123456')throw Error('browser_totp_invalid');},
     cancel:async()=>{}
    });
    const region=document.createElement('section');document.body.append(region);
    await mountSchedulingDevices(region,{connectionId:'fixture',deviceBiometric:()=>({cancel(){},prepare(){throw Error('unexpected preparation');}}),rpc:async()=>({error:{code:'PGRST202'}})});
   });
   await page.getByText('Autenticador',{exact:true}).click();
   const begin=page.getByRole('button',{name:'Cadastrar autenticador'});
   await begin.click();await page.getByText('Entre novamente na conta para cadastrar o autenticador.').waitFor();
   await begin.click();
   await page.getByText('Configurar manualmente neste aparelho').click();
   await page.getByText('FIXTUREBASE32KEY').waitFor();
   const input=page.getByRole('textbox',{name:'Código de 6 dígitos'});
   await input.fill('000000');
   await page.getByRole('button',{name:'Verificar cadastro'}).click();
   await page.getByText('Código inválido ou vencido. Use o código atual.').waitFor();
   await input.fill('123456');
   await page.getByRole('button',{name:'Verificar cadastro'}).click();
   await page.getByText(/Autenticador verificado/).waitFor();
   assert.equal(await page.getByText('FIXTUREBASE32KEY').count(),0);
   assert.equal(await page.locator('img[src]').count(),0);
   assert.equal(await page.getByRole('button',{name:'Vincular este aparelho'}).count(),0);
   await page.close();
  }
  console.log('Chromium: desktop, iPhone 13 e Pixel 7 com SDK/RPC simulados.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
