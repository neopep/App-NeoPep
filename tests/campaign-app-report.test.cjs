const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

const owner='00000000-0000-4000-8000-000000000001';
const member='00000000-0000-4000-8000-000000000002';
const reader='00000000-0000-4000-8000-000000000003';
const parent='00000000-0000-4000-8000-000000000004';
const other='00000000-0000-4000-8000-000000000005';
const publication='00000000-0000-4000-8000-000000000006';
const second='00000000-0000-4000-8000-000000000007';
const batch='00000000-0000-4000-8000-000000000008';
const later='00000000-0000-4000-8000-000000000009';
for(const [environment,project] of [['production','cpslafpzjtbpmoxxysaa'],['teste','qnuluspqfazdppciermw']]){
 test('resultados App privados e deduplicados em '+environment,async()=>{
  const db=new PGlite();
  try{
   await db.exec(`
    create schema auth; create schema neo_private;
    create role anon; create role authenticated;
    create function auth.uid() returns uuid language sql as $$select current_setting('fixture.actor',true)::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('iss',current_setting('fixture.issuer',true))$$;
    create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select auth.uid() in ('${owner}','${other}')$$;
    create table auth.users(id uuid,email text);
    create table neo_private.campaign_test_accounts(user_id uuid,enabled bool);
    create table neo_private.campaign_app_groups(campaign_id uuid,owner_id uuid);
    create table neo_private.campaign_app_publications(id uuid,campaign_id uuid);
    create table neo_private.campaign_app_official_batches(id uuid,editor_id uuid,owner_id uuid,publication_campaign_id uuid);
    create table neo_private.campaign_test_batches(id uuid,editor_id uuid,owner_id uuid);
    create table neo_private.campaign_test_recipients(batch_id uuid,user_id uuid,displayed_at timestamptz);
    create table neo_private.campaign_push_delivery(campaign_id uuid,device_id uuid,outcome text,attempts int,expires_at timestamptz,lease_until timestamptz);
    create table neo_private.push_devices(id uuid,user_id uuid);
    create table neo_private.campaign_impressions(campaign_id uuid,user_id uuid,displayed_at timestamptz,clicked_at timestamptz);
    create table neo_private.campaign_plans(user_id uuid,plan text);
    create table neo_private.campaigns(id uuid,push_requested bool default false);
    create table neo_private.campaign_push_opt_in(user_id uuid);
    create table public.neo_profiles(user_id uuid,data jsonb);
    create table public.neo_consents(user_id uuid,purpose text,version text,granted boolean);
    create function neo_private.campaign_matches(c neo_private.campaigns,u uuid,t timestamptz) returns boolean language sql as $$select true$$;
    insert into neo_private.campaign_app_groups values ('${parent}','${owner}');
    insert into neo_private.campaign_app_publications values ('${publication}','${parent}'),('${second}','${parent}');
    insert into neo_private.campaign_app_official_batches values ('${batch}','${publication}','${owner}','${batch}'),('${later}','${second}','${owner}','${later}');
    insert into neo_private.campaign_test_batches values ('${batch}','${publication}','${owner}'),('${later}','${second}','${owner}');
    insert into neo_private.campaigns values ('${batch}'),('${later}');
    insert into neo_private.campaign_test_recipients values ('${batch}','${member}',now()),('${later}','${member}',now()),('${later}','${reader}',null);
    insert into neo_private.campaign_impressions values ('${batch}','${member}',now(),now()),('${later}','${member}',now(),null),('${later}','${reader}',null,null);
    insert into public.neo_profiles values ('${member}','{"profile":{"name":"Fixture A"}}'),('${reader}','{"profile":{"name":"Fixture B"}}');
    insert into public.neo_consents values ('${member}','terms','2026-11-v1',true),('${reader}','terms','2026-11-v1',true);
    insert into auth.users values ('${member}','fixture-a@example.invalid'),('${reader}','fixture-b@example.invalid');
    insert into neo_private.campaign_test_accounts values ('${member}',true),('${reader}',false);
    insert into neo_private.campaign_plans values ('${member}','premium'),('${reader}','free');
    set fixture.actor='${owner}'; set fixture.issuer='https://${project}.supabase.co/auth/v1';
   `);
   await db.exec(fs.readFileSync('release/campanhas-finalizacao-014/app-reports.'+environment+'.candidate.sql','utf8'));
   const call=async(action,data={})=>(await db.query('select public.neo_campaign_app_report_014($1,$2::jsonb) as result',[action,JSON.stringify(data)])).rows[0].result;
   assert.deepEqual(await call('plans'),['free','premium']);
   assert.equal(await call('selected_users_ready'),false);
   const policy=fs.readFileSync('release/campanhas-finalizacao-014/app-selected-users.'+environment+'.candidate.sql','utf8');
   const validatorStart=policy.indexOf('CREATE OR REPLACE FUNCTION neo_private.campaign_app_settings_valid');
   const validatorEnd=policy.indexOf('CREATE OR REPLACE FUNCTION',validatorStart+1);
   await db.exec(policy.slice(validatorStart,validatorEnd));
   await db.exec('create function neo_private.campaign_selected_users_ready_014() returns boolean language sql as $$select true$$;');
   assert.equal(await call('selected_users_ready'),true);
   const settings={audience:'users',targets:[member],popup_enabled:true,push_requested:false,frequency_hours:24,max_views:1,
    priority:0,weekdays:[0,1,2,3,4,5,6],opens_at:'00:00',closes_at:'24:00',ends_local:''};
   const valid=async targets=>(await db.query('select neo_private.campaign_app_settings_valid($1::jsonb) as valid',[JSON.stringify({...settings,targets})])).rows[0].valid;
   assert.equal(await valid([member]),true);
   assert.equal(await valid([member,member]),false);
   assert.equal(await valid(['fixture-a@example.invalid']),false);
   assert.equal((await call('users',{search:'fixture-'})).length,environment==='teste'?1:2);
   assert.equal((await call('users',{selected:[reader]})).length,environment==='teste'?0:1);

   const summary=await call('results',{campaign_id:parent});
   assert.equal(summary.views,2);
   assert.equal(summary.viewers,1);
   assert.equal(summary.eligible,2);
   assert.equal(summary.not_viewed,1);
   assert.equal(summary.rows[0].name,'Fixture A');
   assert.equal(summary.rows[0].user_id,member);
   assert.equal((await call('results',{campaign_id:parent,history_user_id:member})).timeline.length,2);
   assert.equal((await call('results',{campaign_id:parent,publication_id:publication})).views,1);
   assert.equal((await call('results',{campaign_id:parent,filter:'not_viewed'})).rows[0].views,0);
   await db.exec(`set fixture.actor='${other}'`);
   await assert.rejects(call('results',{campaign_id:parent}),{code:'42501'});
   await db.exec(`set fixture.actor='${member}'`);
   await assert.rejects(call('plans'),{code:'42501'});
   await db.exec(`set fixture.actor='${owner}';set fixture.issuer='https://wrong.supabase.co/auth/v1'`);
   await assert.rejects(call('plans'),{code:'42501'});
   await db.exec(fs.readFileSync('release/campanhas-finalizacao-014/app-reports.rollback.sql','utf8'));
   await assert.rejects(call('plans'),{code:'42883'});
  }finally{await db.close();}
 });
}
