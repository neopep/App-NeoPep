'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('retention is dormant by default, respects holds, latest activity and version, and leaves minimal audit only',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003',d='10000000-0000-4000-8000-000000000004',approval='20000000-0000-4000-8000-000000000001',ledger='20000000-0000-4000-8000-000000000002',hash='a'.repeat(64);
 try{
  await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create function public.neo_admin_access() returns boolean language sql stable as $$select false$$;");
  await db.exec(fs.readFileSync('release/private-human-review/candidate.sql','utf8'));
  await db.exec("create table neo_review_private.document_files(document_id uuid references neo_review_private.documents(id),version bigint,content_sha256 text,pdf bytea,recorded_at timestamptz default now(),primary key(document_id,version));create table neo_review_private.json_intakes(document_id uuid primary key references neo_review_private.documents(id),receipt jsonb,recorded_at timestamptz default now());");
  await db.exec(fs.readFileSync('release/private-human-review/retention-candidate.sql','utf8'));
  await db.query("insert into neo_review_private.documents(id,title,content_sha256,created_at) values ($1,'Pending old',$5,now()-interval '100 days'),($2,'Closed old',$5,now()-interval '400 days'),($3,'Closed recent',$5,now()-interval '400 days'),($4,'Held',$5,now()-interval '100 days')",[a,b,c,d,hash]);
  await db.query("insert into neo_review_private.history(document_id,document_version,content_sha256,finding,opinion,recorded_at) values ($1,1,$3,'reviewed','Synthetic',now()-interval '370 days'),($2,1,$3,'reviewed','Synthetic',now()-interval '2 days')",[b,c,hash]);
  await db.query("insert into neo_review_private.document_files values ($1,1,$2,decode('255044462d','hex'),now()-interval '370 days')",[b,hash]);
  await db.query("insert into neo_review_private.json_intakes values ($1,'[]',now()-interval '100 days')",[a]);
  await db.query("insert into neo_review_private.retention_holds(document_id,reference) values($1,$2)",[d,approval]);
  const purge=(id,version='1',digest=hash,ref=ledger)=>db.query('select neo_review_private.retention_purge($1,$2,$3,$4,$5)',[id,version,digest,approval,ref]);
  const inventory=async()=>(await db.query('select document_id,eligible,held,review_state from neo_review_private.retention_inventory() order by document_id')).rows;
  assert.ok((await inventory()).every(r=>r.eligible===false));
  await assert.rejects(purge(a),/Retenção não ativada/);
  await assert.rejects(db.exec('update neo_review_private.retention_policy set enabled=true'),/check constraint/);
  await db.query('update neo_review_private.retention_policy set enabled=true,approval_reference=$1,backup_procedure_reference=$2',[approval,ledger]);
  const r=await inventory();assert.deepEqual(r.map(x=>x.eligible),[true,true,false,false]);assert.equal(r[3].held,true);
  await assert.rejects(purge(a,'2'),/versão alterada/);
  await assert.rejects(purge(a,'1','b'.repeat(64)),/versão alterada/);
  await assert.rejects(purge(c),/prazo/);await assert.rejects(purge(d),/protegido/);
  for(const role of ['anon','authenticated','service_role']){
   await db.exec('set role '+role);
   await assert.rejects(purge(a),/permission denied/);
   await assert.rejects(db.query('select * from neo_review_private.retention_inventory()'),/permission denied/);
   await db.exec('reset role');
  }
  await purge(a);
  // Duplicate external restore ledger reference must roll back the entire deletion.
  await assert.rejects(purge(b),/duplicate key/);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.document_files')).rows[0].n,1);
  await purge(b,'1',hash,'20000000-0000-4000-8000-000000000003');
  const events=(await db.query('select pdf_versions,json_receipts,findings from neo_review_private.retention_events order by document_id')).rows;
  assert.deepEqual(events,[{pdf_versions:0,json_receipts:1,findings:0},{pdf_versions:1,json_receipts:0,findings:1}]);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.documents')).rows[0].n,2);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.history')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.retention_holds')).rows[0].n,1);
 }finally{await db.close();}
});
