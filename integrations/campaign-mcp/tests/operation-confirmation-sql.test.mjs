import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('private operation confirmation binds identity, action and state, and consumes once',async()=>{
 const db=new PGlite();
 const sql=name=>readFileSync(new URL('../../../release/connect-ai/central-20261201/operation-confirmation.'+name+'.sql',import.meta.url),'utf8');
 try{
  await db.exec('create role anon; create role authenticated; create schema neo_private; grant usage on schema neo_private to authenticated;');
  await db.exec(sql('candidate'));
  const ids=Array.from({length:5},(_,i)=>'00000000-0000-0000-0000-00000000000'+i);
  const [id,owner,campaign,pub,other]=ids;
  const values=[id,owner,'test',campaign,pub,3,'schedule','a'.repeat(64)];
  await db.query(`insert into neo_private.connect_campaign_operation_confirmations
   (id,owner_id,environment,campaign_id,publication_id,revision,action,fingerprint,expires_at)
   values ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()+interval '1 minute')`,values);
  const consume=async (...args)=>(await db.query(
   'select neo_private.connect_campaign_consume_confirmation($1,$2,$3,$4,$5,$6,$7,$8) as consumed',args
  )).rows[0].consumed;
  for(const [index,value] of [[1,other],[2,'production'],[3,other],[5,4],[6,'cancel'],[7,'b'.repeat(64)]]){
   const invalid=[...values];invalid[index]=value;
   assert.equal(await consume(...invalid),false);
  }
  await db.exec('set role authenticated');
  await assert.rejects(consume(...values),{code:'42501'});
  await db.exec('reset role');
  assert.deepEqual(await Promise.all([consume(...values),consume(...values)]),[true,false]);
  await db.query(`insert into neo_private.connect_campaign_operation_confirmations
   (id,owner_id,environment,campaign_id,publication_id,revision,action,fingerprint,expires_at)
   values ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()+interval '1 minute')`,[other,...values.slice(1)]);
  await assert.rejects(consume(other,...values.slice(1)),{code:'23505'});
  await db.exec(`update neo_private.connect_campaign_operation_confirmations
   set consumed_at=null,confirmed_at=clock_timestamp()-interval '2 minutes',expires_at=clock_timestamp()-interval '1 minute'`);
  assert.equal(await consume(...values),false);
  await db.exec(sql('rollback'));
  await assert.rejects(consume(...values),{code:'42883'});
 }finally{await db.close();}
});
