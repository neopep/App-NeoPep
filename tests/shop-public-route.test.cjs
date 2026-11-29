const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('legacy storefront forwards only a single valid product ID to the private shop',()=>{
 const source=fs.readFileSync('dist/vitrine/legacy-product-link.js','utf8');
 const id='11111111-0000-4000-8000-000000000001';
 for(const [query,wanted] of [
  ['?produto='+id+'&demo=1','/?produto='+id+'#loja'],
  ['?produto='+id+'&produto='+id,null],
  ['?produto=https://elsewhere.test',null],['',null]
 ]){
  let redirected=null;
  vm.runInNewContext(source,{URL,location:{href:'https://app.test/vitrine/'+query,replace:value=>{redirected=value;}}});
  assert.equal(redirected,wanted);
 }
});

test('retirement closes public RPC execution without deleting records',async()=>{
 const {PGlite}=require('@electric-sql/pglite');
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated;
   create function public.neo_public_educational_display_v1(uuid) returns integer language sql as $$select 1$$;
   grant execute on function public.neo_public_educational_display_v1(uuid) to anon,authenticated;`);
  const sql=fs.readFileSync('release/public-store/retire-public-catalogue.candidate.sql','utf8');
  await db.exec(sql);
  await db.exec(sql);
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(db.query('select public.neo_public_educational_display_v1(null)'),/permission denied/);
   await db.exec('reset role');
  }
  assert.equal((await db.query('select public.neo_public_educational_display_v1(null) value')).rows[0].value,1);
 }finally{await db.close();}
});
