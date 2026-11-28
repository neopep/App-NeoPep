'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('private audit status is read-only, refuses ordinary members and anonymous callers',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',d='20000000-0000-4000-8000-000000000001',h='a'.repeat(64);
 try{
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
   create function public.neo_admin_access() returns boolean language sql stable as $$select current_setting('fixture.admin',true)='yes'$$;
   insert into auth.users values ('${a}'),('${b}');`);
  for(const p of ['candidate.sql','audit-status.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
  await db.query('insert into neo_review_private.responsible(user_id) values ($1)',[a]);
  await db.query('insert into neo_review_private.documents(id,submitted_by,title,content_sha256) values ($1,$2,$3,$4)',[d,b,'Caderno fictício',h]);
  await db.exec("select set_config('fixture.admin','yes',false)");
  await db.exec("set role authenticated");
  await assert.rejects(db.query('select public.neo_private_review_status()'),/administrativo/);
  await db.query("select set_config('fixture.actor',$1,false)",[b]);
  await db.exec("select set_config('fixture.admin','no',false)");
  await assert.rejects(db.query('select public.neo_private_review_status()'),/administrativo/);
  await db.exec("select set_config('fixture.admin','yes',false)");
  const read=async()=> (await db.query('select public.neo_private_review_status() as result')).rows[0].result;
  assert.deepEqual(await read(),{designated:true,current_reviewer:false,documents:1,pending:1,findings:0});
  await db.query("select set_config('fixture.actor',$1,false)",[a]);
  assert.equal((await read()).current_reviewer,true);
  await assert.rejects(db.query('select * from neo_review_private.history'),/permission denied/);
  await db.exec('reset role');
  await db.query('select neo_review_private.record_finding($1,1,$2,$3,$4)',[d,h,'reviewed','Parecer fictício']);
  await db.exec('set role authenticated');
  assert.equal((await read()).pending,0);assert.equal((await read()).findings,1);
  await db.exec('reset role;set role anon');
  await assert.rejects(db.query('select public.neo_private_review_status()'),/permission denied/);
 }finally{await db.close();}
});
test('private status adapter has one read-only RPC and no shop or payment changes',()=>{
 const cloud=fs.readFileSync('src/cloud.js','utf8'),admin=fs.readFileSync('dist/admin/admin.js','utf8');
 const part=cloud.split('// BEGIN isolated private review status adapter')[1].split('// END isolated private review status adapter')[0];
 assert.match(part,/rpc\('neo_private_review_status'\)/);
 assert.match(part,/version!==identityVersion\|\|user\?\.id!==account\|\|!isAdmin/);
 assert.doesNotMatch(part,/shopPayment|\.insert\(|\.update\(|\.delete\(/);
 assert.match(admin,/gen===generation&&authorized&&tab==='settings'/);
 assert.match(admin,/button\.isConnected/);
 assert.match(admin,/Não altera a loja interna nem concede autorização comercial/);
});
