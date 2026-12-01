do $test$
declare p jsonb;a jsonb;k text:='product:11111111-1111-4111-8111-111111111111';
begin
 p:='[{"kind":"image","body":"A","media_path":"a"},{"kind":"text","body":"separado"}]';
 if neo_private.campaign_album_pack_01438(p) is distinct from p then raise exception 'legacy plan changed';end if;
 for n in 2..12 loop
  select jsonb_agg(jsonb_build_object('kind','image','body','Foto '||i,'media_path','path'||i,'album_key',k,'price_cents',100) order by i) into p from generate_series(1,n) i;
  a:=neo_private.campaign_album_pack_01438(p);
  if exists(select 1 from jsonb_array_elements(a) e where jsonb_array_length(e->'album_items') not between 2 and 4) or (select sum(jsonb_array_length(e->'album_items')) from jsonb_array_elements(a) e)<>n then raise exception 'album pack count';end if;
  if a->0->'album_items'->0->>'text'<>'Foto 1' or a->0->'album_items'->0->'approval'->>'price_cents'<>'100' then raise exception 'caption/approval lost';end if;
 end loop;
 begin perform neo_private.campaign_album_pack_01438(jsonb_build_array(jsonb_build_object('kind','image','body','A','media_path','x','album_key',k)));raise exception 'single photo allowed';exception when sqlstate '22023' then null;end;
end $test$;
select '01438 gallery fixture passed' as result;
