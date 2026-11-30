'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('private designation: trusted server only, single reviewer, stale revision rejected, history preserved',async()=>{
 const db=new PGlite(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
   create schema auth;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
   create function public.neo_admin_access() returns boolean language sql stable as $$select false$$;
   create schema neo_private;create table neo_private.admin_members(user_id uuid primary key);
   create table neo_private.community_moderators(user_id uuid primary key);
   insert into auth.users values ('${a}'),('${b}'),('${c}');
   insert into neo_private.admin_members values ('${a}'),('${b}');`);
  for(const p of ['candidate.sql','designation.sql','designation-options.sql'])await db.exec(fs.readFileSync('release/private-human-review/'+p,'utf8'));
  const call=async(actor,action,target=null,rev=null)=>(await db.query('select public.neo_private_review_designation($1,$2,$3,$4) as result',[actor,action,target,rev])).rows[0].result;
  await db.exec('set role authenticated');
  await assert.rejects(call(a,'set',b,'0'),/permission denied/);
  await db.exec('reset role;set role anon');
  await assert.rejects(call(a,'status'),/permission denied/);
  await db.exec('reset role;set role service_role');
  await assert.rejects(call(c,'status'),/Administrador/);
  assert.deepEqual(await call(a,'status'),{reviewer_id:null,revision:'0'});
  assert.deepEqual(await call(a,'options'),{reviewer_id:null,revision:'0',candidates:[
   {id:a,label:'Minha conta'},{id:b,label:'Administrador '+b.slice(0,8)}
  ]});
  await assert.rejects(call(c,'options'),/Administrador/);
  await assert.rejects(call(a,'set',c,'0'),/administrador/);
  assert.deepEqual(await call(a,'set',b,'0'),{reviewer_id:b,revision:'1'});
  await assert.rejects(call(a,'set',a,'0'),/Consulte/);
  assert.deepEqual(await call(a,'set',b,'1'),{reviewer_id:b,revision:'1'});
  assert.deepEqual(await call(a,'set',a,'1'),{reviewer_id:a,revision:'2'});
  assert.deepEqual(await call(a,'set',null,'2'),{reviewer_id:null,revision:'3'});
  await assert.rejects(db.query('select * from neo_review_private.designations'),/permission denied/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from neo_review_private.designations')).rows[0].n,3);
  assert.equal((await db.query('select count(*)::int n from neo_review_private.responsible')).rows[0].n,0);
 }finally{await db.close();}
});
test('designation endpoint checks protected principal list before trusted call; no commercial operations',()=>{
 const endpoint=fs.readFileSync('supabase/functions/private-review-designation/index.ts','utf8');
 assert.match(endpoint,/auth\.getUser\(token\)/);
 assert.match(endpoint,/NEO_AUTH_ADMIN_IDS/);
 const authorization=endpoint.indexOf('!allowed.includes(identity.user.id)'), call=endpoint.indexOf("client.rpc('neo_private_review_designation_session'");
 assert.ok(authorization>=0&&call>authorization);
 assert.match(endpoint,/p_session:session/);
 assert.match(endpoint,/p_actor:identity.user.id/);
 assert.doesNotMatch(endpoint,/mercadopago|shopPayment|shop_products|checkout|public_enabled/);
 const sql=fs.readFileSync('release/private-human-review/designation.sql','utf8');
 assert.doesNotMatch(sql,/shop_products|public_enabled|checkout/);
});

test('production panel preserves designation and gates JSON while PDF remains absent',()=>{
 const a=fs.readFileSync('dist/admin/admin.js','utf8');const b=a.slice(a.indexOf('function privateReviewStatusCard()'),a.indexOf('function settingsView(p)'));
 assert.match(b,/data-private-designation-form hidden/);assert.match(b,/privateReviewDesignation/);assert.match(b,/privateAuditUUID/);assert.doesNotMatch(b,/data-private-pdf-archive|privateReviewArchivePDF|privateReviewReadPDF|privateReviewSubmitJSON/);assert.match(b,/if\(!caps\?\.submit_opinion\)throw/);
 assert.match(a,/innerHTML=settingsView\(platform\);[^\n]*const designation=\$\('\[data-private-designation-read\]'\);if\(designation\)void privateDesignationRequest\(designation,'status'\)/);
 const cloud=fs.readFileSync('src/cloud.js','utf8');assert.doesNotMatch(cloud,/privateReviewArchivePDF|privateReviewReadPDF/);
});

test('private review works in standalone Admin without cached profile authorization and rejects revoked or changed identities',async()=>{
 const vm=require('node:vm'),source=fs.readFileSync('src/cloud.js','utf8');
 const methods=source.split('\n').filter(line=>/^\s*async privateReview(?:Status|Designation)\(/.test(line)).join('\n');
 assert.equal(methods.split('\n').length,2);
 let permitted=true,changeDuringCheck=false,changeDuringRequest=false;
 const calls=[],context={identityVersion:1,user:{id:'admin'},isAdmin:false,need:()=>{},ok:r=>{if(r.error)throw r.error;return r.data;}};
 context.client={
  rpc:async name=>{calls.push(name);if(name==='neo_admin_access'){if(changeDuringCheck)context.identityVersion++;return {data:permitted};}if(changeDuringRequest)context.identityVersion++;return {data:{designated:false}};},
  functions:{invoke:async(name,options)=>{calls.push(name);if(changeDuringRequest)context.identityVersion++;return {data:{reviewer_id:null,revision:'0',candidates:[]}};}}
 };
 const api=vm.runInNewContext('({'+methods+'})',context);
 assert.equal((await api.privateReviewStatus()).designated,false);
 assert.equal((await api.privateReviewDesignation('options')).revision,'0');
 assert.deepEqual(calls,['neo_admin_access','neo_private_review_status','neo_admin_access','private-review-designation']);
 permitted=false;calls.length=0;
 await assert.rejects(api.privateReviewStatus(),/administrativo/);
 await assert.rejects(api.privateReviewDesignation('options'),/administrativo/);
 assert.deepEqual(calls,['neo_admin_access','neo_admin_access']);
 permitted=true;changeDuringCheck=true;calls.length=0;
 await assert.rejects(api.privateReviewDesignation('options'),/conta mudou/);
 assert.deepEqual(calls,['neo_admin_access']);
 changeDuringCheck=false;changeDuringRequest=true;
 await assert.rejects(api.privateReviewStatus(),/conta mudou/);
 await assert.rejects(api.privateReviewDesignation('options'),/conta mudou/);
});
