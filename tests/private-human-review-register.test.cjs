'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('private review register is paginated, version-bound and accessible only to administrators',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',d='20000000-0000-4000-8000-000000000001',h='a'.repeat(64),h2='b'.repeat(64);
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable as $$select current_setting('fixture.admin',true)='yes'$$;
 insert into auth.users values ('${a}');`);
 for(const p of ['candidate.sql','audit-register.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
 await db.query("select set_config('fixture.actor',$1,false)",[a]);await db.exec("select set_config('fixture.admin','yes',false)");
 await db.query('insert into neo_review_private.responsible(user_id) values($1)',[a]);
 await db.query('insert into neo_review_private.documents(id,submitted_by,title,content_sha256) values($1,$2,$3,$4)',[d,a,'Caderno fictício',h]);
 await db.query('select neo_review_private.record_finding($1,1,$2,$3,$4)',[d,h,'reviewed','Parecer fictício']);
 await db.query('update neo_review_private.documents set version=2,content_sha256=$1 where id=$2',[h2,d]);
 await db.query("insert into neo_review_private.documents(submitted_by,title,content_sha256) select $1,'Exemplo '||n,$2 from generate_series(1,51) n",[a,h]);
 await db.exec('set role authenticated');
 const list=async(before=null)=>(await db.query('select public.neo_private_review_register($1) as data',[before])).rows[0].data;
 const history=async()=>(await db.query('select public.neo_private_review_history($1,null) as data',[d])).rows[0].data;
 const first=await list(),second=await list(first.next_cursor),rows=[...first.rows,...second.rows];
 assert.equal(first.rows.length,50);assert.equal(rows.length,52);assert.equal(new Set(rows.map(x=>x.id)).size,52);assert.equal(second.next_cursor,null);
 assert.equal(rows.find(x=>x.id===d).finding,null);
 assert.equal((await history()).rows[0].version,'1');
 assert.equal((await history()).rows[0].opinion,'Parecer fictício');
 await db.exec("select set_config('fixture.admin','no',false)");
 await assert.rejects(list(),/administrativo/);await assert.rejects(history(),/administrativo/);
 await db.exec('reset role;set role anon');await assert.rejects(list(),/permission denied/);
 }finally{await db.close();}
});
test('register is private read-only and contains no links to products',()=>{
 const sql=fs.readFileSync('release/private-human-review/audit-register.sql','utf8');
 assert.doesNotMatch(sql,/shop_products|public_enabled|checkout|\binsert into\b|\bupdate neo_|\bdelete from\b/i);
 const admin=fs.readFileSync('dist/admin/admin.js','utf8');
 assert.match(admin,/state.seq===seq&&gen===generation/);assert.match(admin,/el.textContent=String\(value\)/);
 assert.match(admin,/sem vínculo com produtos ou autorização comercial/);
});
