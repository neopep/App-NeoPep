const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const path=require('node:path');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const fakeAdmin='11111111-0000-4000-8000-000000000010';
const sqlRoot=path.resolve(__dirname,'../release/private-human-review');

async function initialize(db){
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);
 create schema neo_private;create table neo_private.admin_members(user_id uuid primary key);
 create table neo_private.community_moderators(user_id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from neo_private.admin_members where user_id=auth.uid())$$;
 insert into auth.users values ('${fakeAdmin}');insert into neo_private.admin_members values ('${fakeAdmin}');`);
 for(const file of ['candidate.sql','audit-register.sql','document-files.sql','opinion.sql','json-intake.sql','json-intake-activate.sql'])
  await db.exec(fs.readFileSync(path.join(sqlRoot,file),'utf8'));
 await db.query('insert into neo_review_private.responsible(user_id) values ($1)',[fakeAdmin]);
 await db.query("select set_config('fixture.actor',$1,false)",[fakeAdmin]);
 await db.exec('set role authenticated');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote']});
 const db=new PGlite();
 try{
  await initialize(db);
  for(const [label,options] of [['desktop',{viewport:{width:1280,height:800}}],['celular emulado',devices['iPhone 13']]]){
   const page=await browser.newPage(options);
   await page.route('**/*',r=>r.request().url()==='https://shop.test/'?r.fulfill({body:'<!doctype html><meta name="viewport" content="width=device-width"><main></main>',contentType:'text/html'}):r.abort());
   await page.goto('https://shop.test/');
   await page.exposeFunction('fixtureSubmit',async(hash,rows)=>(await db.query(
    'select neo_private_review_submit_json($1,$2) as value',[hash,JSON.stringify(rows)])).rows[0].value);
   for(const name of ['shop-core.js','shop.js'])await page.addScriptTag({path:path.resolve(__dirname,'../dist',name)});
   await page.evaluate(async()=>{
    const user={id:'admin-ficticio'};
    window.fixtureCalls=[];
    window.NeoCloud={user,admin:true,shop:async action=>{fixtureCalls.push(action);if(action==='manage_orders')return [];return {products:[],cart:[],settings:{},can_manage:true};},
     shopCatalogBackup:async()=>({records:[],visibility_rules:[],visibility_members:[],promotions:[],acquisitions:[],costs:[],fx_rates:[],files:[]}),
     privateReviewStatus:async()=>({designated:true,current_reviewer:false}),
     privateReviewSubmitJSON:async(hash,rows)=>{const stored=await window.fixtureSubmit(hash,rows);window.fixtureReceipt={hash,rows,stored};return stored;}};
    const ctx={cloud:true,user};
    document.querySelector('main').innerHTML=NeoShop.view(ctx);
    await NeoShop.load(true);
   });
   await page.getByRole('button',{name:'Gerenciar',exact:true}).click();
   const choosing=page.waitForEvent('filechooser');
   await page.getByRole('button',{name:'Importar produtos (JSON)'}).click();
   const chooser=await choosing;
   const id='11111111-0000-4000-8000-000000000001';
   const archive={format:'neopep.private-catalog.v2',images:[],metadata:{records:[
    {id,name:'Guia fictício',description:'Exercícios fictícios',category:'Material educativo',price_cents:1000,stock:1,active:false,featured:false,payment_name:'Guia fictício',photo_paths:[]}
   ],visibility_rules:[{product_id:id,mode:'allowlist'}],visibility_members:[],promotions:[],acquisitions:[],costs:[],fx_rates:[],files:[]}};
   await chooser.setFiles({name:'sintetico.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(archive))});
   await page.getByText('Novo · Guia fictício',{exact:true}).waitFor();
   assert.match(await page.locator('[data-inventory-backup-status]').textContent(),/1 novos.*1 pendentes/);
   assert.equal(await page.evaluate(()=>window.fixtureReceipt),undefined);
   await page.getByRole('button',{name:'Encaminhar à revisão privada'}).click();
   await page.getByText(/Comprovante registrado na central privada/).waitFor();
   const receipt=await page.evaluate(()=>window.fixtureReceipt);
   assert.match(receipt.hash,/^[a-f0-9]{64}$/);
   assert.deepEqual(receipt.rows,[{id,name:'Guia fictício',description:'Exercícios fictícios',category:'Material educativo',state:'new'}]);
   const saved=(await db.query('select neo_private_review_read_json($1) as value',[receipt.stored.id])).rows[0].value;
   assert.equal(saved.source_hash,receipt.hash);
   assert.equal(saved.hash,receipt.stored.hash);
   assert.deepEqual(saved.rows,receipt.rows);
   assert.ok((await page.evaluate(()=>fixtureCalls)).every(action=>['catalog','manage_orders'].includes(action)));
   await page.close();
   console.log(label+' aprovado');
  }
 }finally{await db.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
