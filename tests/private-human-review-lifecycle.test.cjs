'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('private audit capacity and account deletion do not break existing account lifecycle',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',pdf=Buffer.from('%PDF-1.4\n% synthetic\n%%EOF\n').toString('base64');
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create schema neo_private;create table neo_private.admin_members(user_id uuid primary key);create table neo_private.community_moderators(user_id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create function public.neo_admin_access() returns boolean language sql stable as $$select auth.uid() is not null$$;
 insert into auth.users values ('${a}'),('${b}');insert into neo_private.admin_members values ('${a}'),('${b}');`);
 for(const p of ['candidate.sql','designation.sql','document-files.sql','opinion.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
 await db.query("select set_config('fixture.actor',$1,false)",[a]);
 await db.query("select public.neo_private_review_designation($1,'set',$1,0)",[a]);
 const save=async()=> (await db.query("select public.neo_private_review_archive_pdf(null,0,'Documento fictício',$1) as d",[pdf])).rows[0].d;
 const doc=await save();
 await db.query("select public.neo_private_review_opinion($1,1,$2,'reviewed','Parecer sintético',0)",[doc.id,doc.hash]);
 await db.query("insert into neo_review_private.documents(submitted_by,title,content_sha256) select $1,'Exemplo '||n,$2 from generate_series(1,99)n",[b,doc.hash]);
 await assert.rejects(save(),/Limite de 100/);
 await db.query('delete from auth.users where id=$1',[a]);
 const r=(await db.query('select (select count(*)::int from neo_review_private.responsible) as reviewers,(select reviewer from neo_review_private.history limit 1) as reviewer,(select recorded_by from neo_review_private.document_files limit 1) as recorder,(select actor from neo_review_private.designations limit 1) as actor,(select count(*)::int from neo_review_private.history) as history')).rows[0];
 assert.deepEqual(r,{reviewers:0,reviewer:null,recorder:null,actor:null,history:1});
 }finally{await db.close();}
});
