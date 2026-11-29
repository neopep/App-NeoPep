const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

test('reviewed backup imports only independently authorized private drafts', async () => {
 const db = new PGlite();
 try {
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private;
   create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql as
    $$ select nullif(current_setting('fixture.actor',true),'')::uuid $$;
   create function auth.jwt() returns jsonb language sql as
    $$ select jsonb_build_object('session_id',current_setting('fixture.session',true)) $$;
   create function public.neo_admin_access() returns boolean language sql as
    $$ select current_setting('fixture.admin',true)='true' $$;
   create table neo_private.shop_products(id uuid primary key,name text,category text,description text);
  `);
  await db.exec(readFileSync('release/private-human-review/candidate.sql','utf8'));
  const guard = readFileSync('release/private-human-review/document-session-guard-candidate.sql','utf8');
  await db.exec(`
   create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
   create table neo_private.admin_members(user_id uuid);
   create table neo_private.community_moderators(user_id uuid);
   create table neo_review_private.json_intakes(document_id uuid,source_sha256 text,receipt_sha256 text,receipt jsonb);
  `);
  await db.exec(guard.slice(guard.indexOf('create function neo_review_private.assert_review_member'),guard.indexOf('CREATE OR REPLACE FUNCTION')));
  await db.exec(readFileSync('release/private-human-review/catalog-import-candidate.sql','utf8'));
  const actor='00000000-0000-0000-0000-000000000001';
  const sid='00000000-0000-0000-0000-000000000002';
  const document='00000000-0000-0000-0000-000000000003';
  const first='00000000-0000-0000-0000-000000000004';
  const existing='00000000-0000-0000-0000-000000000005';
  const blocked='00000000-0000-0000-0000-000000000006';
  const hash='a'.repeat(64);
  const rows=[first,existing,blocked].map((id,i)=>({id,name:'Aula fictícia '+i,category:'Cursos',description:'Material educacional de ensaio'}));
  const receipt=rows.map(row=>({...row,state:'new'}));
  await db.exec(`
   select set_config('fixture.actor','${actor}',false),set_config('fixture.session','${sid}',false),set_config('fixture.admin','true',false);
   insert into auth.users values ('${actor}');
   insert into auth.sessions values ('${sid}','${actor}',null);
   insert into neo_private.admin_members values ('${actor}');
   insert into neo_private.shop_products values ('${existing}','Preservado','Cursos','Original');
  `);
  await db.query(`insert into neo_review_private.documents(id,title,content_sha256)
   values($1,'Ensaio',encode(sha256(convert_to($2::jsonb::text,'UTF8')),'hex'))`,[document,JSON.stringify(receipt)]);
  await db.query(`insert into neo_review_private.json_intakes
   select id,$2,content_sha256,$3::jsonb from neo_review_private.documents where id=$1`,[document,hash,JSON.stringify(receipt)]);
  await db.exec(`insert into neo_review_private.history(document_id,document_version,content_sha256,reviewer,finding,opinion)
   select id,version,content_sha256,'${actor}','reviewed','Ensaio' from neo_review_private.documents;
   insert into neo_review_private.catalog_import_authorizations values ('${document}',1,'${first}','${document}',now()+interval '1 day');`);
  const signature='public.neo_private_catalog_import(uuid,text,jsonb,uuid[],bigint,text)';
  const run=async ({source=hash,projection=rows,selection=null,opinion=null,session=null,account=actor}={})=>
   (await db.query('select public.neo_private_catalog_import($1,$2,$3::jsonb,$4::uuid[],$5,$6) value',
    [account,source,JSON.stringify(projection),selection,opinion,session])).rows[0].value;
  await db.exec('set role anon');
  await assert.rejects(run(),/permission denied/);
  await db.exec('reset role; grant execute on function '+signature+',public.neo_private_catalog_drafts(uuid) to authenticated; set role authenticated');
  await assert.rejects(db.query('select * from neo_review_private.catalog_import_drafts'),/permission denied/);
  await db.exec("select set_config('fixture.admin','false',false)");
  await assert.rejects(run(),/Acesso administrativo/);
  await db.exec("select set_config('fixture.admin','true',false)");
  await assert.rejects(run({account:existing}),/Acesso administrativo/);
  await assert.rejects(run({source:'b'.repeat(64)}),/não correspondem/);
  await assert.rejects(run({projection:[...rows,rows[0]]}),/duplicada/);
  await assert.rejects(run({projection:rows.map(row=>({...row,name:'Modificado'}))}),/não correspondem/);
  const preview=await run();
  assert.deepEqual(preview.rows.map(row=>row.state),['new','changed','blocked']);
  await assert.rejects(run({selection:[first],opinion:preview.opinion,session:existing}),/Seleção inválida/);
  const selection={selection:[first,existing,blocked],opinion:preview.opinion,session:preview.session};
  assert.deepEqual((await run(selection)).rows.map(row=>row.state),['imported','changed','blocked']);
  assert.deepEqual((await run(selection)).rows.map(row=>row.state),['draft','changed','blocked']);
  await db.exec('reset role');
  await db.exec(readFileSync('release/private-human-review/catalog-complements-candidate.sql','utf8'));
  const recover=async (payload,source=hash)=>(await db.query(
   'select public.neo_private_recover_catalog_complement($1,$2,$3,$4::jsonb) saved',
   [actor,first,source,JSON.stringify(payload)])).rows[0].saved;
  const values={price_cents:1200,stock:3,payment_name:'Aula fictícia',images:['/9j/AA==']};
  await db.exec('set role authenticated');
  await assert.rejects(recover(values),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_private_recover_catalog_complement(uuid,uuid,text,jsonb) to authenticated; set role authenticated');
  await assert.rejects(recover(values),/sem autorização/);
  await db.exec('reset role');
  await db.query(`insert into neo_review_private.catalog_verified_evidence
   values($3,$1,1,encode(sha256(convert_to($2::jsonb::text,'UTF8')),'hex'),now()+interval '1 day')`,
   [first,JSON.stringify(values),document]);
  await db.exec('set role authenticated');
  await db.exec('reset role; grant execute on function public.neo_private_manage_catalog_complement(uuid,uuid,uuid,boolean) to authenticated; set role authenticated');
  const manage=async(enable,id=document)=>(await db.query(
   'select public.neo_private_manage_catalog_complement($1,$2,$3,$4) updated',[actor,first,id,enable])).rows[0].updated;
  await assert.rejects(manage(true),/designado/);
  await db.query('reset role');
  await db.query('insert into neo_review_private.responsible(user_id) values($1)',[actor]);
  await db.exec('set role authenticated');
  await assert.rejects(manage(true,existing),/Evidência verificada/);
  assert.equal(await manage(true),true);
  assert.equal(await manage(true),false);
  assert.equal(await manage(false),true);
  await assert.rejects(recover(values),/sem autorização/);
  assert.equal(await manage(true),true);
  await assert.rejects(recover(values,'c'.repeat(64)),/Backup ou rascunho/);
  await assert.rejects(recover({...values,stock:99}),/sem autorização/);
  await assert.rejects(recover({...values,active:true}),/inválidos/);
  assert.equal(await recover(values),true);
  assert.equal(await recover(values),false);
  await db.exec(`reset role;
   alter table neo_private.shop_products add column active boolean, add column stock integer, add column deleted_at timestamptz, add column photo_paths text[];
   create schema storage;
   create table storage.objects(bucket_id text,name text);
   create table neo_private.shop_photos(path text,user_id uuid,created_at timestamptz);
   insert into storage.objects values('neo-shop-products','fixture.jpg');
   insert into neo_private.shop_photos values('fixture.jpg','${actor}',now());
   create function public.neo_shop(text,jsonb) returns jsonb language plpgsql as $$
   begin
    insert into neo_private.shop_products(id,name,category,description,active,stock,photo_paths)
    values(($2->>'id')::uuid,$2->>'name',$2->>'category',$2->>'description',($2->>'active')::boolean,($2->>'stock')::int,array(select jsonb_array_elements_text($2->'photo_paths')));
    return jsonb_build_object('id',$2->>'id');
   end $$;`);
  await db.exec(readFileSync('release/private-human-review/catalog-promote-draft.candidate.sql','utf8'));
  await db.exec(readFileSync('release/private-human-review/catalog-import-selection.candidate.sql','utf8'));
  await db.exec(readFileSync('release/private-human-review/catalog-import-image-preview.candidate.sql','utf8'));
  await db.exec('grant execute on function public.neo_private_catalog_import_image_preview(uuid) to authenticated');
  await db.exec('grant execute on function public.neo_private_catalog_import_selection() to authenticated');
  await db.exec('grant execute on function public.neo_private_promote_catalog_draft(uuid,text[]) to authenticated; set role authenticated');
  const promote=async(photos=['fixture.jpg'])=>(await db.query('select public.neo_private_promote_catalog_draft($1,$2) as result',[first,photos])).rows[0].result;
  const selectImports=async()=>(await db.query('select public.neo_private_catalog_import_selection() as items')).rows[0].items;
  assert.equal((await selectImports())[0].product_id,first);
  assert.equal((await selectImports())[0].price_cents,values.price_cents);
  const previewImages=async id=>(await db.query('select public.neo_private_catalog_import_image_preview($1) images',[id])).rows[0].images;
  assert.deepEqual(await previewImages(first),values.images);
  await assert.rejects(previewImages(existing),/indisponível/);
  await assert.rejects(promote([]),/Imagens autorizadas indisponíveis/);
  await assert.rejects(promote(['other.jpg']),/Imagens autorizadas indisponíveis/);
  assert.equal((await promote()).status,'imported');
  assert.equal((await promote()).status,'skipped');
  assert.deepEqual(await selectImports(),[]);
  await db.exec(`reset role; insert into neo_review_private.history(document_id,document_version,content_sha256,reviewer,finding,opinion)
   select id,version,content_sha256,'${actor}','withdrawn','Revogado' from neo_review_private.documents; set role authenticated`);
  await assert.rejects(run(selection),/não correspondem/);
  await assert.rejects(recover(values),/Parecer vigente/);
  await assert.rejects(promote(),/Parecer vigente/);
  const drafts=(await db.query('select public.neo_private_catalog_drafts($1) as drafts',[actor])).rows[0].drafts;
  assert.equal(drafts[0].product_id,first);
  assert.deepEqual(Object.keys(drafts[0]).sort(),['category','imported_at','name','product_id']);
  await db.exec('reset role');
  assert.equal((await db.query('select name from neo_private.shop_products where id=$1',[existing])).rows[0].name,'Preservado');
  assert.equal((await db.query('select count(*)::int from neo_review_private.catalog_import_drafts')).rows[0].count,1);
 } finally {
  await db.close();
 }
});
