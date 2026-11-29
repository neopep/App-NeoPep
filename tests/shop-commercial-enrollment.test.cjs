const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

test('commercial enrollment uses the same confirmed account and creates no app profile',async()=>{
 const db=new PGlite();
 try{
  const actor='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private;
   create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
   create table public.neo_profiles(user_id uuid primary key);
   create function auth.uid() returns uuid language sql as $$ select current_setting('fixture.actor')::uuid $$;
   create function auth.jwt() returns jsonb language sql as
    $$ select jsonb_build_object('is_anonymous',current_setting('fixture.anonymous')) $$;
   create function public.neo_admin_access() returns boolean language sql as $$ select false $$;
   insert into auth.users values ('${actor}',null),('${other}',now());
   select set_config('fixture.actor','${actor}',false),set_config('fixture.anonymous','false',false);
  `);
  await db.exec(fs.readFileSync('release/public-store/commercial-account-candidate.sql','utf8'));
  const run=async(id=actor)=>(await db.query('select public.neo_enroll_commercial_account($1) as result',[id])).rows[0].result;
  await db.exec('set role authenticated');
  await assert.rejects(run(),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_enroll_commercial_account(uuid) to authenticated; set role authenticated');
  await assert.rejects(run(),/Confirme seu e-mail/);
  await assert.rejects(run(other),/Confirme seu e-mail/);
  await db.exec(`reset role; update auth.users set email_confirmed_at=now() where id='${actor}'; set role authenticated`);
  assert.deepEqual(await run(),{id:actor,commercialComplete:true,onboardingComplete:false});
  assert.deepEqual(await run(),{id:actor,commercialComplete:true,onboardingComplete:false});
  await db.exec("select set_config('fixture.anonymous','true',false)");
  await assert.rejects(run(),/Confirme seu e-mail/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from public.neo_profiles')).rows[0].n,0);
  await db.exec(`insert into public.neo_profiles values ('${actor}'); select set_config('fixture.anonymous','false',false); set role authenticated`);
  assert.deepEqual(await run(),{id:actor,commercialComplete:false,onboardingComplete:true});
 }finally{await db.close();}
});

test('commercial context preserves the product link and offers the existing onboarding action',async()=>{
 const vm=require('node:vm');
 const app=fs.readFileSync('src/app.js','utf8');
 const helpers=app.slice(app.indexOf('async function enrollCommercial('),app.indexOf('function arrivalWelcome()'));
 const product='00000000-0000-0000-0000-000000000004';
 const user={id:'fixture'};
 const Cloud={user,onboardingComplete:false,enrollCommercialAccount:async()=>({id:user.id,commercialComplete:true})};
 const status={textContent:''},button={parentElement:{querySelector:()=>status},isConnected:true};
 const context=vm.createContext({Cloud,window:{NeoInstall:{commercialVisit:true}},page:'preparar',button,
  icon:()=>'',pendingShopProduct:()=>product});
 const markup=vm.runInContext(helpers+'commercialWelcome()',context);
 assert.match(markup,new RegExp('/vitrine/\\?produto='+product));
 assert.doesNotMatch(markup,/data-start-profile|ganhou acesso/);
 await vm.runInContext('enrollCommercial(button)',context);
 assert.match(status.textContent,/Cadastro comercial confirmado/);
 context.Cloud.onboardingComplete=true;
 assert.equal(vm.runInContext('commercialWelcome()',context),'');
});

test('onboarding invitation requires a persisted paid commercial order for the same account',async()=>{
 const vm=require('node:vm');
 const app=fs.readFileSync('src/app.js','utf8');
 const helpers=app.slice(app.indexOf('let paidCommercialWelcomeAccount='),app.indexOf('function arrivalWelcome()'));
 const user={id:'buyer'};
 let status='awaiting_payment';
 const Cloud={user,onboardingComplete:false,commercialOrderStatus:async()=>({id:'order',status})};
 const context=vm.createContext({Cloud,user,window:{},URL,location:{href:'https://example.test/'},history:{replaceState(){}},go:async()=>{},pendingCommercialReturn:()=> 'order'});
 vm.runInContext(helpers,context);
 await vm.runInContext('confirmCommercialWelcome(user)',context);
 assert.equal(vm.runInContext('commercialWelcome()',context),'');
 status='paid';
 await vm.runInContext('confirmCommercialWelcome(user)',context);
 assert.match(vm.runInContext('commercialWelcome()',context),/ganhou acesso.*data-start-profile/);
 Cloud.user={id:'another'};
 assert.equal(vm.runInContext('commercialWelcome()',context),'');
});
