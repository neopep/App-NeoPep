begin;
-- Insert isolated production candidate here.
do $test$
declare a uuid; dest text; prod uuid:=gen_random_uuid(); ed uuid:=gen_random_uuid(); parent uuid; req uuid:=gen_random_uuid(); art uuid:=gen_random_uuid(); jpg text; file_path text; img text; d jsonb; r jsonb; args jsonb; fp text;
begin
 select c.owner_id,c.connection_id::text||':'||g.group_jid into a,dest from neo_private.campaign_wa_official_config c
 join neo_private.connect_wa_selected_groups g on g.connection_id=c.connection_id and (c.group_jid is null or c.group_jid=g.group_jid) where c.enabled limit 1;
 if a is null then raise exception 'fixture_no_destination';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','iss','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1')::text,true);
 jpg:=a::text||'/'||art||'.jpg'; img:=a::text||'/'||gen_random_uuid()||'.jpg';file_path:=a::text||'/'||gen_random_uuid()||'.mp4';
 insert into storage.objects(bucket_id,name,version,metadata) values
 ('neo-campaign-draft-art',jpg,gen_random_uuid()::text,jsonb_build_object('mimetype','image/jpeg','size',1000,'eTag','art-fixture')),
 ('neo-campaign-images',jpg,gen_random_uuid()::text,jsonb_build_object('mimetype','image/jpeg','size',1000,'eTag','art-fixture')),
 ('neo-campaign-images',img,gen_random_uuid()::text,jsonb_build_object('mimetype','image/jpeg','size',1200,'eTag','image-fixture')),
 ('neo-campaign-originals',file_path,gen_random_uuid()::text,jsonb_build_object('mimetype','video/mp4','size',2000,'eTag','video-fixture'));
 insert into neo_private.shop_products(id,name,description,category,price_cents,stock,active) values(prod,'Guia fictício misto WA','','Fixture',1234,2,true);
 parent:=(public.neo_campaign_central_v1('create',jsonb_build_object('title','Fixture misto WA','request_id',gen_random_uuid(),'destination',dest))->>'campaign_id')::uuid;
 d:=jsonb_build_object('title','Fixture misto WA','planned_local',to_char((now()+interval '1 day') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'),'groups',jsonb_build_array(dest),'blocks',jsonb_build_array(
 jsonb_build_object('type','text','text','Texto fictício'),
 jsonb_build_object('type','product_draft','product_version',1,'ref',prod,'text','Legenda fictícia','product_media',jsonb_build_array(jsonb_build_object('source','custom','id',art,'path',jpg))),
 jsonb_build_object('type','link','url','https://example.org/fixture','text','Link fictício'),
 jsonb_build_object('type','image','media_path',img,'text','Imagem fictícia'),
 jsonb_build_object('type','file','media_path',file_path,'name','fixture.mp4','text','Vídeo fictício')));
 args:=jsonb_build_object('campaign_id',parent,'publication_id',ed);
 perform public.neo_campaign_central_v1('product_save',args||jsonb_build_object('request_id',gen_random_uuid(),'revision',0,'draft',d));
 update neo_private.campaign_wa_rich_control set originals_enabled=true;
 r:=public.neo_campaign_central_v1('product_preview',args||jsonb_build_object('revision',1,'scheduled',true));
 if r->'preview_valid' is distinct from 'true'::jsonb or r->>'message_count_per_group' is distinct from '5' then raise exception 'mixed_preview_failed: %',r->>'reason';end if;
 if r->'preview'->'messages'->1->>'media_bucket' is distinct from 'neo-campaign-images'
 or r->'preview'->'messages'->4->>'original_mime' is distinct from 'video/mp4' then raise exception 'mixed_preview_mapping_failed';end if;
 fp:=r->>'confirmation_fingerprint';
 update storage.objects set metadata=jsonb_set(metadata,'{eTag}','"different"') where bucket_id='neo-campaign-images' and name=jpg;
 if public.neo_campaign_product_wa_preview_v1(ed,1,true)->>'reason' is distinct from 'custom_art_copy_required' then raise exception 'custom_art_mismatch_not_blocked';end if;
 update storage.objects set metadata=jsonb_set(metadata,'{eTag}','"art-fixture"') where bucket_id='neo-campaign-images' and name=jpg;
 r:=public.neo_campaign_central_v1('product_preview',args||jsonb_build_object('revision',1,'scheduled',true));fp:=r->>'confirmation_fingerprint';
 if fp is null then raise exception 'missing_fingerprint';end if;
 begin
  perform public.neo_campaign_central_v1('product_publish',args||jsonb_build_object('revision',1,'scheduled',true,'request_id',req,'confirmed',true,'fingerprint',fp));
  raise exception 'disabled_gallery_published';
 exception when insufficient_privilege then null;end;
 if exists(select 1 from neo_private.campaign_wa_rich_batches where editor_id=ed) then raise exception 'unexpected_batch';end if;
 if exists(select 1 from neo_private.campaign_wa_rich_messages m where m.state in ('waiting','leased','started') and not neo_private.campaign_product_wa_recheck_v1(m.batch_id)) then raise exception 'legacy_recheck_regression';end if;
end $test$;
rollback;
select true as isolated_fixture_passed;
