-- Narrow import of the inspected educational archive; no new publication or checkout capability.
create or replace function public.neo_import_educational_backup_v1(p_source text,p_record jsonb,p_price integer,p_path text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; pid uuid; expected text; actual text; result jsonb;
begin
 perform neo_review_private.assert_catalog_admin_session();
 actor:=auth.uid();
 if actor is null or public.neo_admin_access() is distinct from true then raise exception 'Acesso administrativo obrigatório' using errcode='42501';end if;
 if p_source is null or p_source !~ '^[a-f0-9]{64} or jsonb_typeof(p_record) is distinct from 'object'
 or (p_record-array['id','name','category','description','payment_name','featured'])<>'{}'::jsonb
 or coalesce(p_record->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or p_price is null or p_price not between 1 and 100000000 then raise exception 'Arquivo ou preço inválido' using errcode='22023';end if;
 pid:=(p_record->>'id')::uuid;
 select v.digest into expected from (values ('aaecf7d0-ba9a-45bd-bfe9-b1e661508dd3'::uuid,'820d0a96749f7e829df5a90aa331f3fbc172e7286a97a6a7ddd894826a92d0e1'),
('37f2ea8a-770b-4214-804f-b4a4dcad5396'::uuid,'9154a556901fa261973ee0bd4357259d687ec419ad1febe150b46295029e45ea'),
('442ee04c-7263-4338-970e-163c33a12885'::uuid,'1eaa6e51cc039ae72c9ed2af0d86be57ea978fbd60fc3bc7fa19e0baf1e6b6e7'),
('3039a05d-1f9d-4b0b-9618-c455b1a8808a'::uuid,'432c76844f05715f8eb2f0b7c2df4231159999c55cf5e01640898a5cddf41412'),
('f6fc7c29-7a5b-4939-9866-36c0a3064366'::uuid,'96f7a6e8ad926524a18cdc8eb77200e9ca7b5454d4f000ca0abbb78c53cb8f57'),
('923680ac-c9af-4f7b-9999-495996faf188'::uuid,'677bec6a510fda7f370417d9ef6d12045b2b0afef864cf30f597fe419ad2ce2f'),
('ccb0b1eb-7a57-4d32-95d6-24af50a055d4'::uuid,'375e602a3ce5e6098585ee2ab4e8812e1575590afbbda3caab62575c56422d89'),
('6d242267-d793-4014-bc6c-547d545b8a06'::uuid,'05c241ade99a9c732d2276d6203e1f904ac915145d279b19a53dea8c7c14236f'),
('8545a270-7ad8-4485-bbb4-5cc984952ba2'::uuid,'f7069f7a05a04e7961eb8531c33bc8d1d2032c815d985c04e410de234d8abb5c')) v(id,digest) where v.id=pid;
 actual:=encode(sha256(convert_to(jsonb_build_array(p_record->>'id',p_record->>'name',p_record->>'category',p_record->>'description',p_record->>'payment_name',p_record->'featured')::text,'UTF8')),'hex');
 if expected is null or actual is distinct from expected then raise exception 'Registro educacional não habilitado' using errcode='42501';end if;
 perform pg_advisory_xact_lock(642917200);
 if exists(select 1 from neo_private.shop_products where id=pid) then return jsonb_build_object('id',pid,'status','skipped');end if;
 if p_path is null or not exists(select 1 from neo_private.shop_photos f join storage.objects s on s.name=f.path and s.bucket_id='neo-shop-products' where f.path=p_path and f.user_id=actor) then raise exception 'Imagem não disponível' using errcode='22023';end if;
 result:=public.neo_shop('product',p_record||jsonb_build_object('price_cents',p_price,'stock',0,'active',false,'photo_path',p_path,'photo_paths',jsonb_build_array(p_path)));
 if result->>'id' is distinct from pid::text or not exists(select 1 from neo_private.shop_products where id=pid and not active and stock=0 and deleted_at is null and photo_path=p_path) then raise exception 'Importação não confirmada';end if;
 return jsonb_build_object('id',pid,'status','imported');
end $$;
revoke all on function public.neo_import_educational_backup_v1(text,jsonb,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.neo_import_educational_backup_v1(text,jsonb,integer,text) to authenticated;
notify pgrst,'reload schema';
 or jsonb_typeof(p_record) is distinct from 'object'
 or (p_record-array['id','name','category','description','payment_name','featured'])<>'{}'::jsonb
 or coalesce(p_record->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or p_price is null or p_price not between 1 and 100000000 then raise exception 'Arquivo ou preço inválido' using errcode='22023';end if;
 pid:=(p_record->>'id')::uuid;
 select v.digest into expected from (values ('aaecf7d0-ba9a-45bd-bfe9-b1e661508dd3'::uuid,'820d0a96749f7e829df5a90aa331f3fbc172e7286a97a6a7ddd894826a92d0e1'),
('37f2ea8a-770b-4214-804f-b4a4dcad5396'::uuid,'9154a556901fa261973ee0bd4357259d687ec419ad1febe150b46295029e45ea'),
('442ee04c-7263-4338-970e-163c33a12885'::uuid,'1eaa6e51cc039ae72c9ed2af0d86be57ea978fbd60fc3bc7fa19e0baf1e6b6e7'),
('3039a05d-1f9d-4b0b-9618-c455b1a8808a'::uuid,'432c76844f05715f8eb2f0b7c2df4231159999c55cf5e01640898a5cddf41412'),
('f6fc7c29-7a5b-4939-9866-36c0a3064366'::uuid,'96f7a6e8ad926524a18cdc8eb77200e9ca7b5454d4f000ca0abbb78c53cb8f57'),
('923680ac-c9af-4f7b-9999-495996faf188'::uuid,'677bec6a510fda7f370417d9ef6d12045b2b0afef864cf30f597fe419ad2ce2f'),
('ccb0b1eb-7a57-4d32-95d6-24af50a055d4'::uuid,'375e602a3ce5e6098585ee2ab4e8812e1575590afbbda3caab62575c56422d89'),
('6d242267-d793-4014-bc6c-547d545b8a06'::uuid,'05c241ade99a9c732d2276d6203e1f904ac915145d279b19a53dea8c7c14236f'),
('8545a270-7ad8-4485-bbb4-5cc984952ba2'::uuid,'f7069f7a05a04e7961eb8531c33bc8d1d2032c815d985c04e410de234d8abb5c')) v(id,digest) where v.id=pid;
 actual:=encode(sha256(convert_to(jsonb_build_array(p_record->>'id',p_record->>'name',p_record->>'category',p_record->>'description',p_record->>'payment_name',p_record->'featured')::text,'UTF8')),'hex');
 if expected is null or actual is distinct from expected then raise exception 'Registro fora do arquivo educacional autorizado' using errcode='42501';end if;
 perform pg_advisory_xact_lock(642917200);
 if exists(select 1 from neo_private.shop_products where id=pid) then return jsonb_build_object('id',pid,'status','skipped');end if;
 if p_path is null or not exists(select 1 from neo_private.shop_photos f join storage.objects s on s.name=f.path and s.bucket_id='neo-shop-products' where f.path=p_path and f.user_id=actor) then raise exception 'Imagem não disponível' using errcode='22023';end if;
 result:=public.neo_shop('product',p_record||jsonb_build_object('price_cents',p_price,'stock',0,'active',false,'photo_path',p_path,'photo_paths',jsonb_build_array(p_path)));
 if result->>'id' is distinct from pid::text or not exists(select 1 from neo_private.shop_products where id=pid and not active and stock=0 and deleted_at is null and photo_path=p_path) then raise exception 'Importação não confirmada';end if;
 return jsonb_build_object('id',pid,'status','imported');
end $$;
revoke all on function public.neo_import_educational_backup_v1(text,jsonb,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.neo_import_educational_backup_v1(text,jsonb,integer,text) to authenticated;
notify pgrst,'reload schema';
