const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

test('commercial order validates final items transactionally and only returns the owner server state',async()=>{
 const db=new PGlite();
 const actor='00000000-0000-0000-0000-000000000001',request='00000000-0000-0000-0000-000000000002';
 const product='00000000-0000-0000-0000-000000000003',other='00000000-0000-0000-0000-000000000004';
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private;
   create function auth.uid() returns uuid language sql as $$ select current_setting('fixture.actor')::uuid $$;
   create function auth.jwt() returns jsonb language sql as $$ select '{"is_anonymous":false}'::jsonb $$;
   create table neo_private.shop_commercial_accounts(user_id uuid primary key);
   create table neo_private.shop_products(id uuid primary key,name text,description text,category text,payment_name text,
    price_cents integer,photo_path text,photo_paths text[],active boolean,deleted_at timestamptz,stock integer);
   create table neo_private.shop_orders(id uuid primary key default gen_random_uuid(),user_id uuid,request_key uuid,
    items jsonb,status text,environment text not null default 'test',unique(user_id,request_key));
   create table neo_private.shop_carts(user_id uuid primary key,items jsonb);
   create table neo_private.shop_product_visibility(product_id uuid primary key,mode text);
   create table neo_private.shop_product_visibility_members(product_id uuid,user_id uuid);
   create function public.neo_shop(p_action text,p_payload jsonb) returns jsonb
   language plpgsql security definer set search_path=pg_catalog as $$
   declare id uuid; begin
    if p_action='cart' then
     insert into neo_private.shop_carts values(auth.uid(),p_payload->'items')
      on conflict(user_id) do update set items=excluded.items;
     return p_payload->'items';
    end if;
    update neo_private.shop_products set stock=stock-1 where shop_products.id='${product}';
    insert into neo_private.shop_orders(user_id,request_key,items,status)
    values(auth.uid(),(p_payload->>'request_key')::uuid,'[{"product_id":"${product}"}]','awaiting_payment')
    returning shop_orders.id into id;
    return jsonb_build_object('id',id);
   end $$;
   insert into neo_private.shop_commercial_accounts values ('${actor}');
   insert into neo_private.shop_products values ('${product}','Caderno fictício','Pautado','Papelaria','Caderno',1000,null,'{}',true,null,10);
   insert into neo_private.shop_product_visibility values ('${product}','public');
   select set_config('fixture.actor','${actor}',false);
  `);
  for(const file of ['verified-information-candidate.sql','commercial-order-candidate.sql','commercial-payment-guard-candidate.sql','commercial-digital-delivery.candidate.sql'])
   await db.exec(fs.readFileSync('release/public-store/'+file,'utf8'));
  await db.exec(`insert into neo_private.shop_public_verified_items(product_id,approved_snapshot,evidence_reference,expires_at)
   select p.id,neo_private.shop_public_snapshot(p),gen_random_uuid(),now()+interval '1 day' from neo_private.shop_products p`);
  await db.exec(`create function public.neo_public_educational_display_v1(uuid) returns jsonb
   language sql as $$select jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id','${product}')))$$`);
  await db.exec(`
   create table neo_private.shop_settings(singleton boolean,discount_mode text);
   create table neo_private.shop_promotions(id uuid,name text,kind text,value int,product_ids uuid[],max_discount_cents int,
    stackable boolean,active boolean,code text,payment_method text,min_quantity int,min_subtotal_cents int,
    starts_at timestamptz,ends_at timestamptz,restricted_to_user boolean,restricted_user_id uuid,max_uses int,
    per_user_limit int,created_at timestamptz);
   insert into neo_private.shop_settings values(true,'best');
   insert into neo_private.shop_promotions values
    (gen_random_uuid(),'Oferta fictícia','percent',2000,'{}',null,false,true,null,'any',1,0,null,null,false,null,null,null,now()),
    (gen_random_uuid(),'Cupom privado','percent',9000,'{}',null,false,true,'PRIVATE','any',1,0,null,null,false,null,null,null,now());
  `);
  const discounts=fs.readFileSync('supabase/migrations/202611130023_shop_discounts.sql','utf8');
  await db.exec(discounts.slice(discounts.indexOf('create or replace function neo_private.shop_discount_plan'),
   discounts.indexOf('create or replace function neo_private.shop_promo_quote')));
  await db.exec(fs.readFileSync('release/public-store/commercial-catalogue-price.candidate.sql','utf8'));
  const catalogue=async()=>(await db.query('select public.neo_public_commercial_catalogue_v1() data')).rows[0].data.items;
  assert.deepEqual(await catalogue(),[]);
  await db.exec(fs.readFileSync('release/public-store/commercial-cart-handoff.candidate.sql','utf8'));
  const start=async()=>(await db.query('select public.neo_commercial_start_cart($1) as items',[product])).rows[0].items;
  await assert.rejects(start(),/indisponível para compra/);

  const run=async()=>(await db.query('select public.neo_commercial_order($1,$2::jsonb) as r',
   [actor,JSON.stringify({request_key:request,status:'paid'})])).rows[0].r;
  await db.exec('set role authenticated');
  await assert.rejects(run(),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_commercial_order(uuid,jsonb),public.neo_commercial_order_status(uuid) to authenticated; set role authenticated');
  await assert.rejects(run(),/sem autorização/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from neo_private.shop_orders')).rows[0].n,0);
  assert.equal((await db.query('select stock from neo_private.shop_products')).rows[0].stock,10);
  await db.exec(`insert into neo_private.shop_public_sale_authorizations
   select p.id,neo_private.shop_public_snapshot(p),gen_random_uuid(),now()+interval '1 day' from neo_private.shop_products p;
   set role authenticated`);
  await assert.rejects(start(),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_commercial_start_cart(uuid) to authenticated; set role authenticated');
  assert.deepEqual(await start(),[{product_id:product,quantity:1}]);
  assert.deepEqual(await start(),[{product_id:product,quantity:1}]);
  await db.exec("reset role; update neo_private.shop_carts set items=jsonb_set(items,'{0,quantity}','2'); set role authenticated");
  await assert.rejects(start(),/outro carrinho/);
  const order=await run();
  assert.equal(order.status,'awaiting_payment');
  assert.deepEqual(await run(),order);
  const read=async()=>(await db.query('select public.neo_commercial_order_status($1) as r',[order.id])).rows[0].r;
  assert.deepEqual(await read(),order);
  const delivery=async()=>(await db.query('select public.neo_commercial_digital_delivery($1,$2) as r',[order.id,product])).rows[0].r;
  await assert.rejects(delivery(),/permission denied/);
  await db.exec(`reset role;
   insert into neo_private.shop_commercial_digital_materials
   select id,neo_private.shop_public_snapshot(p),'Aula fictícia',true from neo_private.shop_products p;
   grant execute on function public.neo_commercial_digital_delivery(uuid,uuid) to authenticated;
   set role authenticated`);
  assert.equal(await delivery(),null);
  await db.exec("reset role; update neo_private.shop_orders set status='test_paid'; set role authenticated");
  assert.equal(await delivery(),'Aula fictícia');
  await db.query("select set_config('fixture.actor',$1,false)",[other]);
  assert.equal(await delivery(),null);
  await db.query("select set_config('fixture.actor',$1,false)",[actor]);
  await db.exec("reset role; update neo_private.shop_orders set status='awaiting_payment'; set role authenticated");
  const route=async user=>(await db.query(
   'select public.neo_shop_commercial_payment_route($1,$2) result',[order.id,user])).rows[0].result;
  await assert.rejects(route(actor),/permission denied/);
  await db.exec('reset role');
  assert.equal(await route(actor),'commercial');
  assert.deepEqual(await catalogue(),[{id:product,price_cents:1000,available:true,offer:{original_price_cents:1000,price_cents:800,valid_until:null}}]);
  assert.equal(await route(other),null);
  await db.exec('set role authenticated');
  await db.exec(`reset role; update neo_private.shop_public_sale_authorizations
   set expires_at=now()-interval '1 second'; set role authenticated`);
  await assert.rejects(run(),/sem autorização/);
  assert.deepEqual(await read(),order);
  await db.query("select set_config('fixture.actor',$1,false)",[other]);
  assert.equal(await read(),null);
  await assert.rejects(run(),/Cadastro comercial/);
  await db.exec('reset role');
  assert.equal(await route(actor),'blocked');
  assert.deepEqual(await catalogue(),[]);
 }finally{await db.close();}
});
