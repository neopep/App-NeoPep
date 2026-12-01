import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const candidate=name=>readFileSync(new URL('../../../release/connect-ai/central-20261201/'+name+'.sql',import.meta.url),'utf8');

test('aggregate Teste SQL isolates campaign owners, publication IDs and JWT issuers',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role authenticated; create role anon;
   create schema auth; create schema neo_private;
   create function auth.uid() returns uuid language sql as $$
    select nullif(current_setting('claim.sub',true),'')::uuid $$;
   create function auth.jwt() returns jsonb language sql as $$
    select jsonb_build_object('iss',current_setting('claim.iss',true)) $$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$
    select current_setting('claim.admin',true)='yes' $$;
   create table neo_private.campaign_app_groups(campaign_id uuid,owner_id uuid);
   create table neo_private.campaign_app_publications(id uuid,campaign_id uuid);
   create table neo_private.campaign_test_batches(id uuid,editor_id uuid,owner_id uuid);
   create table neo_private.campaign_test_recipients(batch_id uuid,user_id uuid,displayed_at timestamptz);
  `);
  const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
  const [owner,other,campaign,publication,otherPublication,batch]=[1,2,3,4,5,6].map(id);
  await db.query('insert into neo_private.campaign_app_groups values ($1,$2)',[campaign,owner]);
  await db.query('insert into neo_private.campaign_app_publications values ($1,$2),($3,$4)',[publication,campaign,otherPublication,id(7)]);
  await db.query('insert into neo_private.campaign_test_batches values ($1,$2,$3)',[batch,publication,owner]);
  await db.query('insert into neo_private.campaign_test_recipients values ($1,$2,now()),($1,$3,null)',[batch,id(8),id(9)]);
  await db.exec(candidate('app-summary.teste.candidate'));
  await db.exec("set role authenticated; set claim.admin='yes'; set claim.iss='https://qnuluspqfazdppciermw.supabase.co/auth/v1'");
  const report=(publicationId=publication)=>db.query('select public.neo_campaign_app_summary_mcp_v1($1) as result',
   [JSON.stringify({campaign_id:campaign,publication_id:publicationId})]);
  await db.query("select set_config('claim.sub',$1,false)",[owner]);
  const {rows:[{result}]}=await report();
  assert.equal(result.eligible,2);assert.equal(result.views,1);assert.equal(result.not_viewed,1);
  assert.equal(JSON.stringify(result).includes(id(8)),false);
  await assert.rejects(report(otherPublication),{code:'42501'});
  await db.query("select set_config('claim.sub',$1,false)",[other]);
  await assert.rejects(report(),{code:'42501'});
  await db.query("select set_config('claim.sub',$1,false)",[owner]);
  await db.exec("set claim.iss='https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'");
  await assert.rejects(report(),{code:'42501'});
  await db.exec('reset role');
  await db.exec(candidate('app-summary.rollback'));
  await assert.rejects(report(),{code:'42883'});
 }finally{await db.close();}
});
