'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('private opinion: designated reviewer only, current document and history required',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',d='20000000-0000-4000-8000-000000000001',pdf=Buffer.from('%PDF-1.4\n% fixture\n%%EOF\n'),h=require('node:crypto').createHash('sha256').update(pdf).digest('hex');
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable as $$select current_setting('fixture.admin',true)='yes'$$;
 insert into auth.users values ('${a}'),('${b}');`);
 for(const p of ['candidate.sql','document-files.sql','opinion.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
 await db.query('insert into neo_review_private.responsible(user_id) values($1)',[a]);
 await db.query('insert into neo_review_private.documents(id,submitted_by,title,content_sha256) values($1,$2,$3,$4)',[d,b,'Caderno fictício',h]);
 const actor=async id=>db.query("select set_config('fixture.actor',$1,false)",[id]);
 const call=async(expected='0',finding='reviewed',opinion='Parecer fictício',version='1',hash=h)=>(await db.query('select public.neo_private_review_opinion($1,$2,$3,$4,$5,$6) as result',[d,version,hash,finding,opinion,expected])).rows[0].result;
 await actor(a);await db.exec("select set_config('fixture.admin','yes',false);set role anon");
 await assert.rejects(call(),/permission denied/);
 await db.exec('reset role;set role authenticated');await actor(b);
 await assert.rejects(call(),/responsável/);
 await actor(a);await db.exec("select set_config('fixture.admin','no',false)");
 await assert.rejects(call(),/administrativo/);
 await db.exec("select set_config('fixture.admin','yes',false)");
 await assert.rejects(call(),/Arquivo da versão/);
 await db.exec('reset role');
 await db.query('insert into neo_review_private.document_files(document_id,version,content_sha256,pdf,recorded_by) values($1,1,$2,$3,$4)',[d,h,pdf,b]);
 await db.exec('set role authenticated');
 await assert.rejects(call('0','approved'),/inválido/);await assert.rejects(call('0','reviewed',' '),/inválido/);
 await assert.rejects(call('0','reviewed','Parecer','2'),/Versão/);
 const first=await call();assert.equal(first.finding,'reviewed');
 await assert.rejects(call(),/Histórico/);
 const second=await call(first.id,'needs_changes');assert.equal(second.finding,'needs_changes');
 await db.exec('reset role');await db.query('update neo_review_private.responsible set user_id=$1 where singleton',[b]);await db.exec('set role authenticated');
 await assert.rejects(call(second.id),/responsável/);
 await actor(b);const third=await call(second.id,'withdrawn');assert.equal(third.finding,'withdrawn');
 await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from neo_review_private.history')).rows[0].n,3);
 }finally{await db.close();}
});
test('private opinion never releases products and guards stale client sessions',()=>{
 const sql=fs.readFileSync('release/private-human-review/opinion.sql','utf8');
 assert.doesNotMatch(sql.replace(/^\s*--[^\n]*$/gm,''),/shop_products|public_enabled|checkout|mercadopago/i);
 const admin=fs.readFileSync('dist/admin/admin.js','utf8');assert.match(admin,/Registro documental sem efeito comercial/);
 assert.match(admin,/form\.isConnected/);assert.match(admin,/draft\.expected/);
});
