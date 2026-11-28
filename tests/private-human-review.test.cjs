'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',d='20000000-0000-4000-8000-000000000001',h='a'.repeat(64),h2='b'.repeat(64);
test('private review candidate: sole reviewer, no anonymous/client grants, version-bound append-only findings',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create role service_role;
   create schema auth; create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
   create function public.neo_admin_access() returns boolean language sql stable as $$select current_setting('fixture.admin',true)='yes'$$;
   insert into auth.users values ('${a}'),('${b}');`);
  await db.exec(fs.readFileSync('release/private-human-review/candidate.sql','utf8'));
  await db.query('insert into neo_review_private.responsible(user_id) values ($1)',[a]);
  await db.query('insert into neo_review_private.documents(id,submitted_by,title,content_sha256) values ($1,$2,$3,$4)',[d,b,'Caderno educativo fictício',h]);
  await assert.rejects(db.query('insert into neo_review_private.responsible(user_id) values ($1)',[b]));
  const call=(v,hash,finding='reviewed')=>db.query('select neo_review_private.record_finding($1,$2,$3,$4,$5)',[d,v,hash,finding,'Parecer sobre material sintético']);
  await db.exec("select set_config('fixture.admin','yes',false)");
  await assert.rejects(call(1,h),/administrativo/);
  await db.query("select set_config('fixture.actor',$1,false)",[b]);
  await assert.rejects(call(1,h),/responsável/);
  await db.query("select set_config('fixture.actor',$1,false)",[a]);
  await db.exec("select set_config('fixture.admin','no',false)");
  await assert.rejects(call(1,h),/administrativo/);
  await db.exec("select set_config('fixture.admin','yes',false)");
  await call(1,h);
  await db.query('update neo_review_private.documents set version=2,content_sha256=$1 where id=$2',[h2,d]);
  await assert.rejects(call(1,h),/versão/);
  await call(2,h2,'needs_changes');
  await db.query('update neo_review_private.responsible set user_id=$1 where singleton',[b]);
  await assert.rejects(call(2,h2),/responsável/);
  await db.query("select set_config('fixture.actor',$1,false)",[b]);
  await call(2,h2,'withdrawn');
  const rows=(await db.query('select document_version,finding,reviewer from neo_review_private.history order by id')).rows;
  assert.deepEqual(rows.map(r=>[Number(r.document_version),r.finding,r.reviewer]),[[1,'reviewed',a],[2,'needs_changes',a],[2,'withdrawn',b]]);
  for(const role of ['anon','authenticated','service_role']){
   const x=(await db.query("select has_schema_privilege($1,'neo_review_private','USAGE') as usage,has_table_privilege($1,'neo_review_private.history','INSERT') as write,has_function_privilege($1,'neo_review_private.record_finding(uuid,bigint,text,text,text)','EXECUTE') as execute",[role])).rows[0];
   assert.deepEqual(x,{usage:false,write:false,execute:false});
  }
 }finally{await db.close();}
});
