const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {PGlite}=require('@electric-sql/pglite');

const sql=fs.readFileSync('release/campanhas-bloco-produto/catalogo.candidate.sql','utf8');
const editor=fs.readFileSync('dist/admin/campaign-editor.js','utf8');
const ids=Array.from({length:6},(_,i)=>'00000000-0000-4000-8000-00000000000'+(i+1));

test('administrative campaign product search is private and includes unavailable inventory',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private;
   create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000099'::uuid$$;
   create function public.neo_admin_access() returns boolean language sql as $$select current_setting('test.admin',true) in ('yes','moderator')$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select current_setting('test.admin',true)='yes'$$;
   create function public.neo_shop_photo(text,boolean) returns boolean language sql as $$select $1<>'forbidden'$$;
   create table neo_private.shop_products(id uuid primary key,name text,price_cents int,active bool,stock int,photo_path text,photo_paths text[],deleted_at timestamptz);
   create table neo_private.shop_product_visibility(product_id uuid,mode text);
   create table neo_private.shop_product_visibility_members(product_id uuid,list text);
   create function neo_private.campaign_public_offer_v1(uuid,jsonb) returns jsonb language sql as $$
    select $2||'{"offer":{"original_price_cents":20000,"price_cents":18000}}'::jsonb
   $$;
   create function neo_private.shop_catalog_offer_v1(uuid,jsonb) returns jsonb language sql as $$
    select $2||jsonb_build_object('offer',jsonb_build_object('original_price_cents',20000,'price_cents',
      case when current_setting('test.price',true)='different' then 17000 else 18000 end))
   $$;
   set test.admin='yes';
  `);
  for(const [index,id] of ids.entries())await db.query(`insert into neo_private.shop_products values
   ($1,$2,20000,$3,$4,'primary',array['secondary','primary','forbidden'],$5)`,
  [id,'Produto '+index,index!==3,index===4?0:2,index===5?'2026-11-30T00:00:00Z':null]);
  await db.query("insert into neo_private.shop_product_visibility values ($1,'allowlist'),($2,'allowlist')",ids.slice(1,3));
  await db.query("insert into neo_private.shop_product_visibility_members values ($1,'allowlist')",[ids[2]]);
  await db.exec(sql);
  await db.exec('set role authenticated');
  const invoke=async(action,payload)=>(await db.query('select public.neo_campaign_product_draft_v1($1,$2) as data',[action,payload])).rows[0].data;
  const rows=await invoke('list',{search:'produto'});
  assert.deepEqual(rows.map(row=>row.id),ids.slice(0,5));
  assert.equal(rows[1].hidden,true);
  assert.equal(rows[2].visibility,'allowlist');
  assert.equal(rows[2].hidden,false);
  assert.equal(rows[3].active,false);
  assert.equal(rows[4].stock,0);
  assert.ok(rows.every(row=>!row.dispatch_allowed&&!Object.hasOwn(row,'gallery')));
  const detail=await invoke('get',{id:ids[0]});
  assert.deepEqual(detail.gallery,['primary','secondary']);
  assert.equal(detail.offer.price_cents,18000);
  await db.exec("set test.price='different'");
  assert.equal((await invoke('get',{id:ids[0]})).offer,undefined);
  assert.equal((await invoke('get',{id:ids[2]})).offer,undefined);
  assert.equal(await invoke('get',{id:ids[5]}),null);
  await db.exec("set test.admin='moderator'");
  assert.equal((await db.query('select public.neo_admin_access() as allowed')).rows[0].allowed,true);
  await assert.rejects(invoke('list',{}),{code:'42501'});
  await assert.rejects(invoke('get',{id:ids[0]}),{code:'42501'});
  await db.exec("set test.admin='no'");
  await assert.rejects(invoke('list',{}),{code:'42501'});
  await db.exec('reset role; set role anon');
  await assert.rejects(invoke('list',{}),{code:'42501'});
 }finally{await db.close();}
});

test('offers are projections of server values and a product draft cannot reach legacy dispatch',()=>{
 const start=editor.indexOf(' const productDraft='),end=editor.indexOf(' function hasNativeAlbum',start);
 const ctx=vm.createContext({Date});
 vm.runInContext(editor.slice(start,end)+'\nthis.read=productOffer;this.hold=hasProductDraft;',ctx);
 const row={visibility:'public',active:true,stock:2,price_cents:20000,
  offer:{price_cents:18000,original_price_cents:20000,valid_until:'2026-12-01T00:00:00Z'}};
 const time=Date.parse('2026-11-30T00:00:00Z');
 assert.equal(ctx.read(row,time).percentage,10);
 assert.equal(ctx.read(row,time).sale,18000);
 assert.equal(ctx.read({...row,visibility:'allowlist'},time),null);
 assert.equal(ctx.read({...row,stock:0},time),null);
 assert.equal(ctx.read({...row,price_cents:20001},time),null);
 assert.equal(ctx.read(row,Date.parse(row.offer.valid_until)),null);
 assert.equal(ctx.hold([{type:'product_draft'}]),true);
 assert.equal(ctx.hold([{type:'product',ref:ids[0]}]),false);
 assert.match(editor,/if\(hasProductDraft\(draft.blocks\)\)\{if\(saveLocal\(\)\)tell\(productHold\);return;\}/);
 assert.match(editor,/if\(hasProductDraft\(draft.blocks\)\)\{tell\(productHold\);return;\}/);
});
