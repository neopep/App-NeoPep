const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

test('private revisions preserve art order, isolate owners and reject stale writes',async()=>{
 const db=new PGlite();
 const id=n=>'00000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
 const owner=id(1),other=id(2),editor=id(3),art=id(4);
 const path=owner+'/'+art+'.jpg';
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private; create schema storage;
   create table auth.users(id uuid primary key);
   insert into auth.users values ('${owner}'),('${other}');
   create table storage.buckets(id text,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create function public.neo_campaign_image_allowed(text,boolean) returns boolean language sql as $$select true$$;
   create table storage.objects(bucket_id text,name text);
   alter table storage.objects enable row level security;
   grant usage on schema storage,auth to authenticated;
   grant select,insert on storage.objects to authenticated;
   insert into storage.objects values ('neo-campaign-draft-art','${path}');
   create function auth.uid() returns uuid language sql as $$select current_setting('fixture.actor')::uuid$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select current_setting('fixture.allowed')='yes'$$;
   create function public.neo_campaign_product_draft_v1(text,jsonb) returns jsonb language sql as $$select '{"gallery":["original.jpg"]}'::jsonb$$;
   select set_config('fixture.actor','${owner}',false),set_config('fixture.allowed','yes',false);
  `);
  await db.exec(fs.readFileSync('release/campanhas-bloco-produto/rascunhos.candidate.sql','utf8'));
  await db.exec('set role authenticated');
  const rpc=async(action,payload={})=>(await db.query('select public.neo_campaign_product_revision_v1($1,$2) v',[action,payload])).rows[0].v;
  const block={type:'product_draft',product_version:1,ref:id(5),text:'Legenda fictícia',
   product_media:[{source:'custom',id:art,path},{source:'gallery',path:'original.jpg'}]};
  const first={editor_id:editor,request_id:id(6),revision:0,channel:'whatsapp',
   draft:{title:'Campanha fictícia',groups:['fixture'],planned_local:'2026-12-01T12:00',blocks:[block]}};
  assert.equal((await db.query('select name from storage.objects')).rows[0].name,path);
  const saved=await rpc('save',first);
  assert.equal(saved.revision,1);
  assert.deepEqual(await rpc('save',first),saved);
  assert.deepEqual((await rpc('load',{editor_id:editor})).draft,first.draft);
  assert.equal((await rpc('list'))[0].destinations,1);
  await assert.rejects(rpc('save',{...first,request_id:id(7)}),{code:'40001'});
  await assert.rejects(rpc('save',{...first,request_id:id(7),revision:1,draft:{...first.draft,
   blocks:[{...block,product_media:[{source:'custom',id:art,path:other+'/'+art+'.jpg'}]}]}}),{code:'22023'});
  await db.query("select set_config('fixture.actor',$1,false)",[other]);
  assert.equal(await rpc('load',{editor_id:editor}),null);
  assert.equal((await db.query('select name from storage.objects')).rows.length,0);
  await assert.rejects(db.query("insert into storage.objects values ('neo-campaign-draft-art',$1)",[path]),{code:'42501'});
  await assert.rejects(rpc('save',{...first,request_id:id(7),revision:1}),{code:'42501'});
  await db.exec("select set_config('fixture.allowed','no',false)");
  await assert.rejects(rpc('list'),{code:'42501'});
  await assert.rejects(db.query('select * from neo_private.campaign_product_revisions'),{code:'42501'});
 }finally{await db.close();}
});
