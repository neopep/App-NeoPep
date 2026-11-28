'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
test('private PDF archive hashes bytes server-side, preserves versions and refuses unauthorized access',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001';
 const pdf=Buffer.from('%PDF-1.4\n% synthetic A\n%%EOF\n'),pdf2=Buffer.from('%PDF-1.4\n% synthetic B\n%%EOF\n');
 const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable as $$select current_setting('fixture.admin',true)='yes'$$;
 insert into auth.users values ('${a}');`);
 for(const p of ['candidate.sql','document-files.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
 await db.query("select set_config('fixture.actor',$1,false)",[a]);await db.exec("select set_config('fixture.admin','yes',false);set role authenticated");
 const save=async(id,version,bytes)=>(await db.query('select public.neo_private_review_archive_pdf($1,$2,$3,$4) as data',[id,version,'PDF fictício',bytes.toString('base64')])).rows[0].data;
 const read=async(id,version)=>(await db.query('select public.neo_private_review_read_pdf($1,$2) as data',[id,version])).rows[0].data;
 await assert.rejects(save(null,'0',Buffer.from('not a pdf')),/inválido/);
 const one=await save(null,'0',pdf);assert.equal(one.hash,sha(pdf));assert.equal(one.version,'1');
 const again=await save(one.id,'1',pdf);assert.equal(again.version,'1');
 const two=await save(one.id,'1',pdf2);assert.equal(two.version,'2');assert.equal(two.hash,sha(pdf2));
 await assert.rejects(save(one.id,'1',pdf),/Versão alterada/);
 assert.deepEqual(Buffer.from((await read(one.id,'1')).base64,'base64'),pdf);
 assert.deepEqual(Buffer.from((await read(one.id,'2')).base64,'base64'),pdf2);
 await assert.rejects(db.query('select * from neo_review_private.document_files'),/permission denied/);
 await db.exec("select set_config('fixture.admin','no',false)");
 await assert.rejects(read(one.id,'1'),/administrativo/);await assert.rejects(save(null,'0',pdf),/administrativo/);
 await db.exec('reset role;set role anon');await assert.rejects(read(one.id,'1'),/permission denied/);
 }finally{await db.close();}
});
test('PDF audit remains independent of commerce',()=>{
 const sql=fs.readFileSync('release/private-human-review/document-files.sql','utf8');
 assert.doesNotMatch(sql,/shop_products|public_enabled|checkout|mercadopago|storage\.objects/i);
 assert.match(sql,/encode\(sha256\(pdf\),'hex'\)/);
 const admin=fs.readFileSync('dist/admin/admin.js','utf8');assert.match(admin,/privatePdfDigest\(bytes\)/);assert.match(admin,/a\.download='documento-privado/);
});
