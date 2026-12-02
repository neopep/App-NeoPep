import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const sql=name=>readFileSync(new URL('../../../release/connect-ai/central-20261201/critical-oauth.production.'+name+'.sql',import.meta.url),'utf8');
const owner='00000000-0000-4000-8000-000000000001';
test('Production critical registration stays closed, preserves legacy scopes and retains history on rollback',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
 create role anon; create role authenticated; create role neo_connect_ai_broker;
 create schema auth; create schema neo_private;
 create function auth.uid() returns uuid language sql as $$ select '${owner}'::uuid $$;
 create function auth.jwt() returns jsonb language sql as $$ select current_setting('fixture.claims')::jsonb $$;
 create function neo_private.campaign_admin_allowed() returns boolean language sql as $$ select true $$;
 create table neo_private.connect_ai_environment(project_ref text, drafts_enabled bool, media_enabled bool, app_read_enabled bool, app_drafts_enabled bool);
 insert into neo_private.connect_ai_environment values ('cpslafpzjtbpmoxxysaa',true,true,true,true);
 create table neo_private.connect_ai_connections(id uuid default gen_random_uuid(), owner_id uuid, client_id text, label text,
 scopes text[] constraint connect_ai_connections_scopes_check check(scopes=array['campaigns:read']));
 insert into neo_private.connect_ai_connections(owner_id,client_id,label,scopes) values ('${owner}','old','old',array['campaigns:read']);
 create function public.neo_connect_ai_connections(text,uuid,text,text) returns text language sql as $$ select 'register_app_media' $$;
 `);
 await db.exec(sql('candidate'));
 const register=async scopes=>(await db.query("select public.neo_connect_ai_register_critical_v1('new','verified',$1) receipt",[scopes])).rows[0].receipt;
 const claims=iss=>db.query("select set_config('fixture.claims',$1,false)",[JSON.stringify({iss})]);
 const requested=['campaigns:read','campaigns:drafts','campaigns:app-drafts','campaigns:publish'];
 await claims('https://qnuluspqfazdppciermw.supabase.co/auth/v1');
 await assert.rejects(register(requested),{code:'42501'});
 await claims('https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1');
 await assert.rejects(register(requested),{code:'42501'});
 await assert.rejects(register(['campaigns:read campaigns:drafts','campaigns:publish']),{code:'22023'});
 await assert.rejects(register(['campaigns:read','campaigns:publish','campaigns:publish']),{code:'22023'});
 await db.exec('update neo_private.connect_ai_environment set critical_publish_enabled=true');
 assert.deepEqual((await register(requested)).scopes,requested);
 await assert.rejects(register(['campaigns:read','connect:control']),{code:'42501'});
 await db.exec(sql('rollback'));
 const {rows}=await db.query('select client_id,to_json(scopes) scopes from neo_private.connect_ai_connections order by client_id');
 assert.deepEqual(rows,[{client_id:'new',scopes:requested},{client_id:'old',scopes:['campaigns:read']}]);
});
