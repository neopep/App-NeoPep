begin;
do $test$
declare a uuid; dest text; prod uuid:=gen_random_uuid(); ed uuid:=gen_random_uuid(); path1 text; path2 text; d jsonb; r jsonb; fp text;
begin
 select c.owner_id,c.connection_id::text||':'||g.group_jid into a,dest from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid) where c.enabled limit 1;
 if a is null then raise exception 'fixture_no_destination';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 path1:=a::text||'/'||gen_random_uuid()||'.jpg';path2:=a::text||'/'||gen_random_uuid()||'.jpg';
 -- Metadata-only fixtures; no physical object or upload.
 insert into neo_private.shop_photos(path,user_id) values(path1,a),(path2,a);
 insert into storage.objects(bucket_id,name,version,metadata) values
 ('neo-shop-products',path1,gen_random_uuid()::text,jsonb_build_object('mimetype','image/jpeg','size',1000,'eTag','fixture1')),
 ('neo-shop-products',path2,gen_random_uuid()::text,jsonb_build_object('mimetype','image/jpeg','size',1200,'eTag','fixture2'));
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active,photo_path,photo_paths)
 values(prod,'Guia fictício galeria mídia','','Fixture',1234,2,true,path1,array[path1,path2]);
 d:=jsonb_build_object('title','Fixture galeria mídia','groups',jsonb_build_array(dest),'blocks',jsonb_build_array(jsonb_build_object('type','product_draft','product_version',1,'ref',prod,'text','Legenda fictícia','product_media',jsonb_build_array(jsonb_build_object('source','gallery','path',path2),jsonb_build_object('source','gallery','path',path1)))));
 perform public.neo_campaign_product_revision_v1('save',jsonb_build_object('editor_id',ed,'request_id',gen_random_uuid(),'channel','whatsapp','revision',0,'draft',d));
 r:=public.neo_campaign_product_wa_preview_v1(ed,1,false);
 if r->'preview_valid' is distinct from 'true'::jsonb or r->'preview'->'messages'->0->>'media_path' is distinct from path2
 or r->'preview'->'messages'->1->>'media_path' is distinct from path1
 or r->'preview'->'messages'->1->>'body' is distinct from ''
 or r->'preview'->'messages'->0->>'body' not like '%Legenda fictícia%' then raise exception 'gallery_order_or_caption_failed: %',r->>'reason';end if;
 fp:=r->>'confirmation_fingerprint';
 update storage.objects set version=gen_random_uuid()::text where bucket_id='neo-shop-products' and name=path2;
 if public.neo_campaign_product_wa_preview_v1(ed,1,false)->>'confirmation_fingerprint' is not distinct from fp then raise exception 'media_version_change_not_detected';end if;
 update storage.objects set metadata=jsonb_build_object('mimetype','image/png','size',1200) where bucket_id='neo-shop-products' and name=path2;
 if public.neo_campaign_product_wa_preview_v1(ed,1,false)->>'reason' is distinct from 'media_revalidation_required' then raise exception 'invalid_mime_not_blocked';end if;
 update storage.objects set metadata=jsonb_build_object('mimetype','image/jpeg','size',1048577) where bucket_id='neo-shop-products' and name=path2;
 if public.neo_campaign_product_wa_preview_v1(ed,1,false)->>'reason' is distinct from 'media_revalidation_required' then raise exception 'oversize_not_blocked';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=ed) then raise exception 'unexpected_dispatch';end if;
end $test$;
rollback;
select true as metadata_gallery_fixture_passed;