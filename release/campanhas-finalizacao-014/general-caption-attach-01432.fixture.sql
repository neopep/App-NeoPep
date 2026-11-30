do $test$
declare a jsonb; b jsonb; c jsonb; legacy jsonb; marker jsonb; first_marker jsonb; last_marker jsonb; product jsonb; result jsonb;
begin
 a:='{"type":"image","id":"a","text":"Individual A","media_path":"a.jpg"}';
 b:='{"type":"image","id":"b","text":"Individual B","media_path":"b.jpg"}';
 c:='{"type":"text","id":"ordinary","text":"Texto separado"}';
 legacy:='{"type":"text","id":"01421000-aaaa","text":"Legado"}';
 first_marker:='{"type":"text","id":"01432001-aaaa","text":"Geral"}';
 last_marker:='{"type":"text","id":"01432002-bbbb","text":"Geral"}';
 if neo_private.campaign_caption_attach_01432(jsonb_build_array(a,b,legacy,c)) is distinct from jsonb_build_array(a,b,legacy,c) then raise exception 'legacy altered';end if;
 result:=neo_private.campaign_caption_attach_01432(jsonb_build_array(a,b,last_marker,c));
 if jsonb_array_length(result)<>3 or result->0 is distinct from a or result->1->>'text'<>E'Individual B\n\nGeral' or result->2 is distinct from c then raise exception 'last incorrect';end if;
 result:=neo_private.campaign_caption_attach_01432(jsonb_build_array(a,b,first_marker,c));
 if jsonb_array_length(result)<>3 or result->0->>'text'<>E'Individual A\n\nGeral' or result->1 is distinct from b or result->2 is distinct from c then raise exception 'first incorrect';end if;
 product:='{"type":"product_draft","id":"p","product_media":[{"source":"gallery","path":"a","caption":"A"},{"source":"custom","path":"b","caption":"B"}]}';
 result:=neo_private.campaign_caption_attach_01432(jsonb_build_array(a,product,last_marker,c));
 if result->1->'product_media'->0->>'caption'<>'A' or result->1->'product_media'->1->>'caption'<>E'B\n\nGeral' or result->2 is distinct from c then raise exception 'product incorrect';end if;
 result:=neo_private.campaign_caption_attach_01432(jsonb_build_array(a,product,first_marker));
 if result->1->'product_media'->0->>'caption'<>E'A\n\nGeral' or result->1->'product_media'->1->>'caption'<>'B' then raise exception 'product first incorrect';end if;
 begin perform neo_private.campaign_caption_attach_01432(jsonb_build_array(c,last_marker));raise exception 'orphan permitted';exception when sqlstate '22023' then null;end;
 begin perform neo_private.campaign_caption_attach_01432(jsonb_build_array(a,last_marker,first_marker));raise exception 'double permitted';exception when sqlstate '22023' then null;end;
 begin perform neo_private.campaign_caption_attach_01432(jsonb_build_array(b,jsonb_set(last_marker,'{text}',to_jsonb(repeat('x',1000)))));raise exception 'over limit permitted';exception when sqlstate '22023' then null;end;
 begin perform neo_private.campaign_caption_attach_01432(jsonb_build_array(product,jsonb_set(last_marker,'{text}','"https://example.com"'::jsonb)));raise exception 'invalid product link permitted';exception when sqlstate '22023' then null;end;
end $test$;
select 'caption tests passed' as result;
