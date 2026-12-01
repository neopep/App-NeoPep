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
  create schema storage; grant usage on schema storage to authenticated;
  create table storage.objects (bucket_id text,name text,created_at timestamptz default now());
  alter table storage.objects enable row level security;
  grant select,delete on storage.objects to authenticated;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create policy own_object on storage.objects to authenticated using (split_part(name,'/',1)=auth.uid()::text);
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
 const orphan = B;
 const filename = id => `${A}/nutrition-${id}.jpg`;
 await db.exec(`insert into storage.objects values
  ('neo-private','${filename(A)}',now()-interval '25 hours'),
  ('neo-private','${filename(orphan)}',now()-interval '25 hours'),
  ('neo-private','${B}/nutrition-${B}.jpg',now()-interval '25 hours');`);
 const meal = photo => JSON.stringify([{id:A,kind:'meal',day:'2026-12-01',title:'Almoço',photo}]);
 await setAccount(A);
 await assert.rejects(db.exec(`update neo_nutrition set revision=3,records='${meal(A)}'`),/Photo consent required/);
 await db.exec(`reset role; insert into public.neo_consents values ('${A}','photos','2026-11-v1',true)`);
 await setAccount(A);
 await db.exec(`update neo_nutrition set revision=3,records='${meal(A)}'`);
 assert.deepEqual((await db.query('select * from public.neo_nutrition_claim_orphans()')).rows,
  [{neo_nutrition_claim_orphans:filename(orphan)}]);
 await assert.rejects(db.exec(`update neo_nutrition set revision=4,records='${meal(orphan)}'`),/Invalid nutrition photograph/);
 assert.deepEqual((await db.query('delete from storage.objects returning name')).rows,[{name:filename(orphan)}]);
 await assert.rejects(db.exec(`update neo_nutrition set revision=4,
  records='[{"id":"${A}","kind":"shop","title":"Maçã","day":"2026-12-01","listId":"${B}"}]'`),/Invalid nutrition records/);
 await db.exec('reset role');
 await db.exec(readFileSync('release/nutrition/004.rollback.sql','utf8'));
 await setAccount(A);
 assert.equal((await db.query("select * from neo_nutrition")).rows.length,1);
 await assert.rejects(db.exec("update neo_nutrition set revision=4"),/permission denied/);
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
 const config = {supabaseUrl:'https://cpslafpzjtbpmoxxysaa.supabase.co'};
 const cloud = {
  hasConsent:()=>true,
  nutrition:async action => action === 'read'
   ? {records:[],revision:0}
   : new Promise(resolve=>{resolveWrite=resolve;})
 };
 const window = {NeoCore:{today:()=>'2026-12-01',escape:String},NeoCloud:cloud,NEO_CONFIG:config,location:{origin:'https://app.neopep.com.br'}};
 const tick = () => new Promise(resolve=>setImmediate(resolve));
 vm.runInNewContext(readFileSync('src/nutrition.js','utf8'),{window,document,crypto:{randomUUID},navigator:{onLine:true}});
 const app = window.NeoNutrition;
 assert.equal(app.enabled,false);
 config.nutritionProductionEnabled=true;
 window.location.origin='https://teste.app.neopep.com.br';
 assert.equal(app.enabled,false);
 window.location.origin='https://app.neopep.com.br';
 config.supabaseUrl='https://qnuluspqfazdppciermw.supabase.co';
 assert.equal(app.enabled,false);
 config.supabaseUrl='https://cpslafpzjtbpmoxxysaa.supabase.co';
 assert.equal(app.enabled,true);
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
 const home = parseHTML(app.home()).document;
 assert.equal(home.querySelector('.sub').textContent,'Seu diário de refeições e hidratação.');
 assert.deepEqual(Array.from(home.querySelectorAll('dt'),node=>node.textContent),['Refeições','Hidratação']);
 assert.deepEqual(Array.from(home.querySelectorAll('dd'),node=>node.textContent),['0','250 mL']);
 assert.equal(home.querySelectorAll('.nutrition-home-art svg').length,2);
 assert.equal(home.querySelector('.nutrition-home-cta').dataset.go,'alimentacao');

 app.session(B);
 app.mount();
 await tick();
 assert.doesNotMatch(app.home(),/250 mL/);
});

test('listas são isoladas na interface, duplicadas com novos IDs e receitas escalam a quantidade inicial',async () => {
 const {parseHTML} = require('linkedom');
 const vm = require('node:vm');
 const {randomUUID} = require('node:crypto');
 const {document} = parseHTML('<div id="nutrition"></div>');
 const list = {kind:'list',id:A,title:'Feira',day:'2026-12-01'};
 let records = [
  list,
  {kind:'shop',id:B,title:'Banana',listId:A,day:list.day},
  {kind:'shop',id:randomUUID(),title:'Feijão',day:list.day},
  {kind:'recipe',id:randomUUID(),title:'Frutas',day:list.day,servings:2,ingredients:'1 1/2 xícara de fruta\n1/2 mamão\nCanela a gosto'}
 ];
 let revision = 1;
 const cloud = {
  hasConsent:()=>true,
  nutrition:async (action,next)=>{
   if (action === 'save') {
    records = next;
    revision++;
   }
   return {records,revision,generation:A};
  }
 };
 const window = {NeoCore:{today:()=>'2026-12-01',escape:String},NeoCloud:cloud,NEO_CONFIG:{nutritionProductionEnabled:true,supabaseUrl:'https://cpslafpzjtbpmoxxysaa.supabase.co'},location:{origin:'https://app.neopep.com.br'}};
 vm.runInNewContext(readFileSync('src/nutrition.js','utf8'),{window,document,crypto:{randomUUID},navigator:{onLine:true}});
 const root = document.querySelector('#nutrition');
 const click = selector => root.onclick({target:root.querySelector(selector)});
 const tick = () => new Promise(resolve=>setImmediate(resolve));
 window.NeoNutrition.session(A);
 window.NeoNutrition.mount();
 await tick();
 click('[data-n-tab=shop]');
 assert.match(root.querySelector('[data-n-list]').textContent,/Feijão/);
 const select = root.querySelector('[data-n-lists]');
 select.querySelector('option[value="'+A+'"]').selected=true;
 root.onchange({target:select});
 assert.match(root.querySelector('[data-n-list]').textContent,/Banana/);
 assert.doesNotMatch(root.querySelector('[data-n-list]').textContent,/Feijão/);
 click('[data-n-action=list-copy]');
 await tick();
 const copy = records.find(row=>row.title==='Cópia de Feira');
 assert.ok(copy.id !== A);
 assert.ok(records.some(row=>row.title==='Banana' && row.listId===copy.id && row.id!==B));
 click('[data-n-action=list-archive]');
 await tick();
 assert.equal(records.find(row=>row.id===A).flag,true);
 assert.equal(root.querySelector('[data-n-action=add]'),null);
 click('[data-n-tab=recipe]');
 const input = root.querySelector('[data-n-portions]');
 input.value='4';
 Object.defineProperty(input,'validity',{value:{valid:true}});
 root.onchange({target:input});
 assert.equal(root.querySelector('[data-n-ingredients]').textContent,'3 xícara de fruta\n1 mamão\nCanela a gosto');
 assert.equal(records.find(row=>row.kind==='recipe').servings,2);
});
