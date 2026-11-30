const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

test('legenda de foto mantém o contrato de mídia protegida',async()=>{
 const db=new PGlite();
 try{
  const sql=fs.readFileSync('release/campanhas-finalizacao-014/product-photo-captions.production.candidate.sql','utf8');
  await db.exec('create schema neo_private; create role anon; create role authenticated;');
  await db.exec(sql.slice(sql.indexOf('create function neo_private.campaign_product_photo_caption_014'),sql.indexOf('CREATE OR REPLACE FUNCTION')));
  const caption=async value=>(await db.query('select neo_private.campaign_product_photo_caption_014($1::jsonb) caption',[JSON.stringify(value)])).rows[0].caption;
  assert.equal(await caption({caption:'  Legenda A  '}),'Legenda A');
  assert.equal(await caption({source:'gallery'}),'');
  for(const value of [42,'x'.repeat(1001),'https://example.test/storage/v1/private'])await assert.rejects(caption({caption:value}),{code:'22023'});
  assert.match(sql,/case when first_photo then caption\|\|case/);
  assert.match(sql,/else neo_private\.campaign_product_photo_caption_014\(photo\) end/);
  assert.match(sql,/jsonb_build_object\('caption',neo_private\.campaign_product_photo_caption_014\(x\.value\)\)/);
 }finally{await db.close();}
});
