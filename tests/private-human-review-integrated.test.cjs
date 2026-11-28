'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
test('integrated private audit: archive, version, sole reviewer, revocation and immutable history',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003';
 const pdf1=Buffer.from('%PDF-1.4\n% synthetic notebook v1\n%%EOF\n'),pdf2=Buffer.from('%PDF-1.4\n% synthetic notebook v2\n%%EOF\n');
 const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);
 create schema neo_private;create table neo_private.admin_members(user_id uuid primary key);
 create table neo_private.community_moderators(user_id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable security definer set search_path=pg_catalog as $$select exists(select 1 from neo_private.admin_members where user_id=auth.uid()) or exists(select 1 from neo_private.community_moderators where user_id=auth.uid())$$;
 insert into auth.users values ('${a}'),('${b}'),('${c}');insert into neo_private.admin_members values ('${a}'),('${b}');`);
 for(const p of ['candidate.sql','audit-status.sql','designation.sql','audit-register.sql','document-files.sql','opinion.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
 const rpc=async(name,args=[])=> (await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as data',args)).rows[0].data;
 const as=async(role,id)=>{await db.exec('reset role');await db.query("select set_config('fixture.actor',$1,false)",[id||'']);await db.exec('set role '+role);};
 const assign=(target,rev)=>rpc('neo_private_review_designation',[a,'set',target,rev]);
 const save=(id,version,bytes)=>rpc('neo_private_review_archive_pdf',[id,version,'Caderno educativo fictício',bytes.toString('base64')]);
 const read=(id,version)=>rpc('neo_private_review_read_pdf',[id,version]);
 const status=()=>rpc('neo_private_review_status');
 const list=()=>rpc('neo_private_review_register');
 const history=id=>rpc('neo_private_review_history',[id,null]);
 const opinion=(doc,last,finding='reviewed')=>rpc('neo_private_review_opinion',[doc.id,doc.version,doc.hash,finding,'Parecer documental fictício',last]);
 await as('service_role');const assigned=await assign(b,'0');assert.equal(assigned.reviewer_id,b);
 await as('authenticated',a);assert.equal((await status()).current_reviewer,false);
 const one=await save(null,'0',pdf1);assert.equal(one.hash,sha(pdf1));assert.equal((await status()).pending,1);
 await assert.rejects(opinion(one,'0'),/responsável/);
 await assert.rejects(assign(a,'1'),/permission denied/);
 await as('authenticated',b);assert.equal((await status()).current_reviewer,true);
 assert.deepEqual(Buffer.from((await read(one.id,'1')).base64,'base64'),pdf1);
 const first=await opinion(one,'0');assert.equal((await list()).rows[0].finding,'reviewed');assert.equal((await status()).pending,0);
 await assert.rejects(opinion(one,'0'),/Histórico/);
 await as('authenticated',a);const two=await save(one.id,'1',pdf2);
 assert.equal(two.version,'2');assert.equal(two.hash,sha(pdf2));assert.equal((await status()).pending,1);assert.equal((await list()).rows[0].finding,null);
 await as('authenticated',b);await assert.rejects(opinion(one,first.id),/Versão/);
 assert.deepEqual(Buffer.from((await read(one.id,'1')).base64,'base64'),pdf1);
 assert.deepEqual(Buffer.from((await read(one.id,'2')).base64,'base64'),pdf2);
 const second=await opinion(two,first.id,'needs_changes');assert.equal((await list()).rows[0].finding,'needs_changes');
 await as('service_role');const changed=await assign(a,assigned.revision);
 await as('authenticated',b);await assert.rejects(opinion(two,second.id),/responsável/);
 await as('authenticated',a);const third=await opinion(two,second.id,'withdrawn');assert.equal(third.finding,'withdrawn');
 const records=(await history(one.id)).rows;assert.deepEqual(records.map(x=>[x.version,x.finding,x.reviewer]),[['2','withdrawn',a],['2','needs_changes',b],['1','reviewed',b]]);
 await as('service_role');await assign(null,changed.revision);
 await as('authenticated',a);await assert.rejects(opinion(two,third.id),/responsável/);
 await as('authenticated',c);for(const fn of [status,list,()=>read(one.id,'1'),()=>history(one.id),()=>save(null,'0',pdf1),()=>opinion(two,third.id)])await assert.rejects(fn(),/administrativo/);
 await as('anon');for(const fn of [status,list,()=>read(one.id,'1'),()=>history(one.id),()=>save(null,'0',pdf1),()=>opinion(two,third.id)])await assert.rejects(fn(),/permission denied/);
 await db.exec('reset role');
 for(const role of ['anon','authenticated','service_role']){
 const r=(await db.query("select has_schema_privilege($1,'neo_review_private','USAGE') as schema_access,has_table_privilege($1,'neo_review_private.document_files','SELECT') as files,has_table_privilege($1,'neo_review_private.history','UPDATE') as edit_history",[role])).rows[0];assert.deepEqual(r,{schema_access:false,files:false,edit_history:false});}
 assert.equal((await db.query("select count(*)::int as n from neo_review_private.history")).rows[0].n,3);
 }finally{await db.close();}
});
