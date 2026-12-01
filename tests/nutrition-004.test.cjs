const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');

const A = '10000000-0000-4000-8000-000000000001';
const B = '10000000-0000-4000-8000-000000000002';

test('isolamento alimentar, consentimento, revisão e reversão preservando dados',async t => {
 const db = new PGlite();
 t.after(() => db.close());
 await db.exec(`
  create role anon; create role authenticated;
  create schema auth; grant usage on schema auth to authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create table public.neo_consents (user_id uuid,purpose text,version text,granted bool,primary key(user_id,purpose,version));
  alter table public.neo_consents enable row level security;
  create policy own_consent on public.neo_consents for select to authenticated using (user_id=auth.uid());
  grant select on public.neo_consents to authenticated;
  insert into auth.users values ('${A}'),('${B}');
  insert into public.neo_consents values ('${A}','terms','2026-11-v1',true),('${A}','health','2026-11-v1',true);
 `);
 await db.exec(readFileSync('release/nutrition/004.candidate.sql','utf8'));
 const setAccount = async id => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}';`);
 await setAccount(A);
 await db.exec(`insert into public.neo_nutrition (records) values ('[{"id":"${A}","kind":"water","day":"2026-12-01","volume":250}]');`);
 await assert.rejects(db.exec("update neo_nutrition set revision=4"),/Invalid revision/);
 await assert.rejects(db.exec("update neo_nutrition set revision=2,records='[{}]'"),/Invalid nutrition records/);
 assert.equal((await db.query("update neo_nutrition set revision=2 where revision=1 returning revision")).rows[0].revision,2);
 assert.equal((await db.query("update neo_nutrition set revision=2 where revision=1 returning revision")).rows.length,0);
 await setAccount(B);
 assert.equal((await db.query("select * from neo_nutrition")).rows.length,0);
 assert.equal((await db.query("delete from neo_nutrition returning revision")).rows.length,0);
 await assert.rejects(db.exec("insert into neo_nutrition (records) values ('[]')"),/row-level security/);
 await db.exec("set role anon");
 await assert.rejects(db.exec("select * from neo_nutrition"),/permission denied/);
 await db.exec("reset role");
 await db.exec(readFileSync('release/nutrition/004.rollback.sql','utf8'));
 await setAccount(A);
 assert.equal((await db.query("select * from neo_nutrition")).rows.length,1);
 await assert.rejects(db.exec("update neo_nutrition set revision=3"),/permission denied/);
 await db.exec("reset role");
 await db.exec(`delete from auth.users where id='${A}'`);
 assert.equal((await db.query("select * from neo_nutrition")).rows.length,0);
});

test('hidratação usa apenas registros confirmados e limpa o estado na troca de conta',async () => {
 const {parseHTML} = require('linkedom');
 const vm = require('node:vm');
 const {randomUUID} = require('node:crypto');
 const {document} = parseHTML('<div id="nutrition"></div>');
 let resolveWrite;
 const config = {};
 const cloud = {
  hasConsent:()=>true,
  nutrition:async action => action === 'read'
   ? {records:[],revision:0}
   : new Promise(resolve=>{resolveWrite=resolve;})
 };
 const window = {NeoCore:{today:()=>'2026-12-01',escape:String},NeoCloud:cloud,NEO_CONFIG:config};
 const tick = () => new Promise(resolve=>setImmediate(resolve));
 vm.runInNewContext(readFileSync('src/nutrition.js','utf8'),{window,document,crypto:{randomUUID},navigator:{onLine:true}});
 const app = window.NeoNutrition;
 assert.equal(app.enabled,false);
 config.nutritionEnabled=true;
 app.session(A);
 app.mount();
 await tick();
 const root = document.querySelector('#nutrition');
 const click = selector => root.onclick({target:root.querySelector(selector)});
 click('[data-n-tab=water]');
 assert.equal(root.querySelectorAll('.nutrition-glass-small').length,0);
 assert.equal(root.querySelector('.nutrition-liquid'),null);
 click('button.primary[data-n-action=glass]');
 assert.equal(root.querySelectorAll('.nutrition-glass-small').length,0);
 resolveWrite({revision:1});
 await tick();
 assert.equal(root.querySelectorAll('.nutrition-glass-small').length,1);
 assert.equal(root.querySelector('.nutrition-water-total strong').textContent,'250 mL');
 assert.ok(root.querySelector('.nutrition-liquid-rise'));
 assert.ok(root.querySelector('clipPath'));
 app.session(B);
 app.mount();
 await tick();
 assert.doesNotMatch(app.home(),/250 mL/);
});
