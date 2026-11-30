const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const root='release/campanhas-finalizacao-014/wa-expired-partial-retry';
const migration=fs.readFileSync(root+'.candidate.sql','utf8');
const fixture=fs.readFileSync(root+'.fixture.sql','utf8');
const a=migration.match(/a text:='([^']+)';/)[1];
const b=migration.match(/b text:=\$old\$([\s\S]*?)\$old\$/)[1];
const c=migration.match(/c text:=\$old\$([\s\S]*?)\$old\$/)[1];
const replacement=migration.match(/replacement text:=\$new\$([\s\S]*?)\$new\$/)[1];
for(const env of ['production','teste'])test('014.30 integrated partial recovery '+env,async()=>{
 const db=new PGlite();
 try{
  const base=JSON.parse(fs.readFileSync(root+'.'+env+'.baseline.json','utf8'));
  const original=base.definitions.neo_campaign_wa_retry_preview_v1;
  for(const anchor of [a,b,c])assert.equal(original.split(anchor).length,2);
  const patched=original.replace(a,a+' expired_tail boolean:=false;').replace(b,replacement).replace(c,c.replace('or (m.sequence>failed.sequence','or (not expired_tail and m.sequence>failed.sequence'));
  const local=x=>x.replaceAll('neo_private.','neo_01430_fixture.').replaceAll('public.','neo_01430_fixture.').replaceAll('auth.uid()','neo_01430_fixture.auth_uid()').replaceAll('auth.jwt()','neo_01430_fixture.auth_jwt()').replaceAll('neo-campaign-group-pause-v1','fixture-01430-pause').replaceAll('campaign-rich-owner:','fixture-01430-owner:');
  const sql=fixture.replace('__ISSUER__',base.issuer).replace('-- __FUNCTIONS__',()=>[patched,base.definitions.campaign_wa_group_retry_action,base.definitions.campaign_product_wa_recheck_v1].map(local).join(';\n')+';');
  await db.exec(sql);
 }finally{await db.close();}
});
