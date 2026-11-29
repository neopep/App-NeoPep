'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('verified information is fail-closed, excludes restricted and changed goods, and never grants anonymous access',async()=>{
 const db=new PGlite();
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003',d='10000000-0000-4000-8000-000000000004';
 try{
  await db.exec("create role anon; create role authenticated; create role service_role; create schema neo_private; create table neo_private.shop_products(id uuid primary key,name text,description text,category text,payment_name text,price_cents integer,photo_path text,photo_paths text[],active boolean,deleted_at timestamptz); create table neo_private.shop_product_visibility(product_id uuid primary key,mode text);create table neo_private.shop_product_visibility_members(product_id uuid,user_id uuid);");
  await db.exec(fs.readFileSync('release/public-store/verified-information-candidate.sql','utf8'));
  await db.exec(fs.readFileSync('release/public-store/verified-information-route.sql','utf8'));
  await db.exec(fs.readFileSync('release/public-store/verified-gallery-candidate.sql','utf8'));
  for(const [id,name] of [[a,'Caderno fictício'],[b,'Caneca fictícia'],[c,'Estojo fictício'],[d,'Agenda fictícia']]){
   await db.query("insert into neo_private.shop_products values($1,$2,'Descrição sintética','Papelaria',$2,1000,'private/path',array['private/path'],true,null)",[id,name]);
   await db.query("insert into neo_private.shop_product_visibility values($1,'public')",[id]);
  }
  const read=async(id=null)=>(await db.query('select neo_private.shop_public_information($1) as r',[id])).rows[0].r.items;
  assert.deepEqual(await read(),[]);
  for(const id of [a,b,c]){
   await db.query("insert into neo_private.shop_public_verified_items(product_id,approved_snapshot,evidence_reference,expires_at) select p.id,neo_private.shop_public_snapshot(p),'20000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 day' from neo_private.shop_products p where p.id=$1",[id]);
  }
  await db.query("update neo_private.shop_product_visibility set mode='allowlist' where product_id=$1",[b]);
  await db.query("insert into neo_private.shop_product_visibility_members values($1,'30000000-0000-4000-8000-000000000001')",[c]);
  const rows=await read();
  assert.deepEqual(rows,[{id:a,name:'Caderno fictício',description:'Descrição sintética',category:'Papelaria'}]);
  assert.deepEqual(await read(b),[]);assert.deepEqual(await read(c),[]);assert.deepEqual(await read(d),[]);
  const gallery=async id=>(await db.query('select public.neo_public_shop_gallery($1) as images',[id])).rows[0].images;
  for(const id of [a,b])await db.query(`insert into neo_private.shop_public_verified_images
   select p.id,1,neo_private.shop_public_snapshot(p),'20000000-0000-4000-8000-000000000002',
   clock_timestamp()+interval '1 day',decode('ffd8ffff','hex') from neo_private.shop_products p where p.id=$1`,[id]);
  await db.exec('set role anon');
  await assert.rejects(gallery(a),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_public_shop_gallery(uuid) to anon; set role anon');
  assert.deepEqual(await gallery(a),['/9j//w==']);
  assert.deepEqual(await gallery(b),[]);
  assert.deepEqual(await gallery(null),[]);
  await db.exec('reset role');
  await db.exec('set role anon');
  await assert.rejects(db.query('select public.neo_public_shop_information()'),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_public_shop_information(uuid) to anon; set role anon;');
  const projection=(await db.query('select public.neo_public_shop_information() as info')).rows[0].info;
  assert.deepEqual(projection.items,rows);
  await assert.rejects(db.query('select * from neo_private.shop_products'),/permission denied/);
  await db.exec('reset role; revoke execute on function public.neo_public_shop_information(uuid) from anon;');

  await db.query("update neo_private.shop_products set description='Alteração sem autorização' where id=$1",[a]);
  assert.deepEqual(await read(a),[]);
  assert.deepEqual(await gallery(a),[]);
  const access=await db.query("select has_function_privilege('anon','neo_private.shop_public_information(uuid)','execute') as anon,has_function_privilege('authenticated','neo_private.shop_public_information(uuid)','execute') as authenticated,has_function_privilege('service_role','neo_private.shop_public_information(uuid)','execute') as service_role,has_table_privilege('authenticated','neo_private.shop_public_verified_items','insert') as writes");
  assert.deepEqual(access.rows[0],{anon:false,authenticated:false,service_role:false,writes:false});
 }finally{await db.close();}
});
