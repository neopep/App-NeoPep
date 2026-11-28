'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('dormant document session guard rejects missing, foreign, expired and revoked sessions; synthetic JSON and opinions remain private',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',sa='20000000-0000-4000-8000-000000000001',sb='20000000-0000-4000-8000-000000000002',missing='20000000-0000-4000-8000-000000000003',expired='20000000-0000-4000-8000-000000000004';
 const source='a'.repeat(64),rows=[{id:a,name:'Material educacional fictício',category:'Educação',description:'Exemplo de teste sem conteúdo comercial',state:'new',extra:'não arquivar'}];
 const code=async(p,args)=>{const placeholders=args.map((_,i)=>'$'+(i+1)).join(',');return (await db.query('select neo_review_private.'+p+'('+placeholders+') as result',args)).rows[0].result;};
 const claims=async(actor,sid)=>db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor,session_id:sid})]);
 try{
  await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;create schema neo_private;create table neo_private.admin_members(user_id uuid primary key);create table neo_private.community_moderators(user_id uuid primary key);create function public.neo_admin_access() returns boolean language sql stable security definer set search_path=pg_catalog as $$select exists(select 1 from neo_private.admin_members where user_id=auth.uid()) or exists(select 1 from neo_private.community_moderators where user_id=auth.uid())$$;");
  await db.query('insert into auth.users values ($1),($2)',[a,b]);
  await db.query("insert into auth.sessions values ($1,$2,null),($3,$4,null),($5,$2,now()-interval '1 minute')",[sa,a,sb,b,expired]);
  await db.query('insert into neo_private.admin_members values ($1),($2)',[a,b]);
  await db.exec(fs.readFileSync('release/private-human-review/candidate.sql','utf8'));
  await db.query('insert into neo_review_private.responsible(user_id) values ($1)',[a]);
  await db.exec("create table neo_review_private.document_files(document_id uuid references neo_review_private.documents(id),version bigint,content_sha256 text,pdf bytea,recorded_by uuid,recorded_at timestamptz default now(),primary key(document_id,version));create table neo_review_private.json_intakes(document_id uuid primary key references neo_review_private.documents(id),source_sha256 text,receipt jsonb,receipt_sha256 text,recorded_by uuid,recorded_at timestamptz default now(),unique(source_sha256,receipt_sha256));alter default privileges revoke execute on functions from public;");
  await db.exec(fs.readFileSync('release/private-human-review/document-session-guard-candidate.sql','utf8'));
  await db.exec("create function public.neo_private_review_submit_json(p_source text,p_rows jsonb) returns jsonb language sql security invoker set search_path=pg_catalog begin atomic select neo_review_private.submit_json(p_source,p_rows); end; create function public.neo_private_review_archive_pdf(p_id uuid,p_expected bigint,p_title text,p_base64 text) returns jsonb language sql security invoker set search_path=pg_catalog begin atomic select neo_review_private.archive_pdf(p_id,p_expected,p_title,p_base64); end; create function public.neo_private_review_opinion(p_id uuid,p_version bigint,p_hash text,p_finding text,p_opinion text,p_expected bigint) returns jsonb language sql security invoker set search_path=pg_catalog begin atomic select neo_review_private.submit_opinion(p_id,p_version,p_hash,p_finding,p_opinion,p_expected); end;");
  const blocked=async()=>{await assert.rejects(code('submit_json',[source,JSON.stringify(rows)]),/Sessão|administrativo/);await assert.rejects(code('read_json',[a]),/Sessão|administrativo/);await assert.rejects(code('archive_pdf',[null,'0','Teste','invalido']),/Sessão|administrativo/);await assert.rejects(code('read_pdf',[a,'1']),/Sessão|administrativo/);await assert.rejects(code('submit_opinion',[a,'1',source,'reviewed','Teste','0']),/Sessão|administrativo/);};
  for(const sid of [null,'invalid',missing,sb,expired]){await claims(a,sid);await blocked();}
  await claims(a,sa);
  const receipt=await code('submit_json',[source,JSON.stringify(rows)]);
  assert.equal((await code('submit_json',[source,JSON.stringify(rows)])).id,receipt.id);
  const read=await code('read_json',[receipt.id]);
  assert.equal(read.hash,receipt.hash);assert.equal(read.rows[0].extra,undefined);
  await assert.rejects(code('archive_pdf',[null,'0','Teste','invalido']),/Arquivo|PDF/);
  await assert.rejects(code('read_pdf',[receipt.id,'1']),/Arquivo não arquivado/);
  await claims(b,sb);
  await assert.rejects(code('submit_opinion',[receipt.id,'1',receipt.hash,'reviewed','Teste','0']),/responsável designado/);
  await claims(a,sa);
  const opinion=await code('submit_opinion',[receipt.id,'1',receipt.hash,'reviewed','Parecer fictício','0']);assert.equal(opinion.finding,'reviewed');
  await assert.rejects(code('submit_opinion',[receipt.id,'1',receipt.hash,'reviewed','Teste','0']),/Histórico alterado/);
  await db.query('delete from neo_private.admin_members where user_id=$1',[a]);await blocked();
  await claims(b,sb);
  await assert.rejects(code('submit_json',[source,JSON.stringify(rows)]),/administrativo/);
  await db.exec('set role authenticated');
  await assert.rejects(db.query('select public.neo_private_review_read_json($1)',[receipt.id]),/permission denied/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from neo_review_private.documents')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.history')).rows[0].n,1);
 }finally{await db.close();}
});
