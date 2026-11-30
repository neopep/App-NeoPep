create function neo_private.campaign_caption_attach_01432(p_blocks jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $fn$
declare
  out_blocks jsonb:='[]'::jsonb; bl jsonb; item jsonb; photo jsonb; previous_item jsonb;
  pos integer; slot integer; total integer; marker text; combined text; caption text; first_position boolean;
  last_was_attached boolean:=false;
begin
  if jsonb_typeof(p_blocks) is distinct from 'array' then return p_blocks;end if;
  if not exists(select 1 from jsonb_array_elements(p_blocks) b where b->>'type'='text' and left(b->>'id',9) in ('01432001-','01432002-')) then return p_blocks;end if;
  for bl in select value from jsonb_array_elements(p_blocks) loop
    marker:=left(bl->>'id',9);
    if bl->>'type' is distinct from 'text' or marker not in ('01432001-','01432002-') or marker is null then
      out_blocks:=out_blocks||jsonb_build_array(bl);last_was_attached:=false;continue;
    end if;
    caption:=btrim(coalesce(bl->>'text',''));
    pos:=jsonb_array_length(out_blocks)-1;
    if last_was_attached or pos<0 or jsonb_typeof(bl->'text') is distinct from 'string' or length(caption) not between 1 and 1000 then
      raise exception 'campaign_general_caption_invalid' using errcode='22023';
    end if;
    first_position:=marker='01432001-';
    item:=out_blocks->pos;
    if item->>'type'='product_draft' then
      if jsonb_typeof(item->'product_media') is distinct from 'array' then raise exception 'campaign_general_caption_missing_photo' using errcode='22023';end if;
      total:=jsonb_array_length(item->'product_media');
      if total<1 then raise exception 'campaign_general_caption_missing_photo' using errcode='22023';end if;
      slot:=case when first_position then 0 else total-1 end;
      photo:=item->'product_media'->slot;
      combined:=concat_ws(E'\n\n',nullif(btrim(coalesce(photo->>'caption','')),''),caption);
      if length(combined)>1000 or combined ~* 'https?://|www[.]|/storage/v1/|[?&](token|signature|apikey)=' then
        raise exception 'campaign_general_caption_limit_or_link' using errcode='22023';
      end if;
      out_blocks:=jsonb_set(out_blocks,array[pos::text,'product_media',slot::text,'caption'],to_jsonb(combined),true);
    elsif item->>'type'='image' then
      if first_position then
        while pos>0 loop
          previous_item:=out_blocks->(pos-1);
          exit when previous_item->>'type' is distinct from 'image' or previous_item->>'album_id' is distinct from item->>'album_id';
          pos:=pos-1;
        end loop;
      end if;
      item:=out_blocks->pos;
      combined:=concat_ws(E'\n\n',nullif(btrim(coalesce(item->>'text','')),''),caption);
      if length(combined)>1000 then raise exception 'campaign_general_caption_limit' using errcode='22023';end if;
      out_blocks:=jsonb_set(out_blocks,array[pos::text,'text'],to_jsonb(combined),true);
      out_blocks:=jsonb_set(out_blocks,array[pos::text,'layout'],'"caption"'::jsonb,true);
    else
      raise exception 'campaign_general_caption_missing_photo' using errcode='22023';
    end if;
    last_was_attached:=true;
  end loop;
  return out_blocks;
end
$fn$;
revoke all on function neo_private.campaign_caption_attach_01432(jsonb) from public,anon,authenticated,service_role;
do $patch$
declare def text; h text; target regprocedure;
  rich_from constant text:=$s$for bl in select value from jsonb_array_elements(v.draft->'blocks') loop$s$;
  rich_to constant text:=$s$for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) loop$s$;
  product_from constant text:=$s$for bl in select value from jsonb_array_elements(saved.draft->'blocks') loop$s$;
  product_to constant text:=$s$for bl in select value from jsonb_array_elements(neo_private.campaign_caption_attach_01432(saved.draft->'blocks')) loop$s$;
begin
 target:='public.neo_campaign_rich_admin_v1(text,jsonb)'::regprocedure;
 select pg_get_functiondef(oid),md5(prosrc) into def,h from pg_proc where oid=target;
 if h<>'a002cccbfa7b81f69696197c77759c51' or length(def)-length(replace(def,rich_from,''))<>length(rich_from) then raise exception 'rich caption contract changed';end if;
 def:=replace(def,rich_from,rich_to);
 if length(def)-length(replace(def,$s$from jsonb_array_elements(v.draft->'blocks') with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id'$s$, ''))<>length($s$from jsonb_array_elements(v.draft->'blocks') with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id'$s$) then raise exception 'album contract changed';end if;
 def:=replace(def,$s$from jsonb_array_elements(v.draft->'blocks') with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id'$s$,$s$from jsonb_array_elements(neo_private.campaign_caption_attach_01432(v.draft->'blocks')) with ordinality as b(x,ord) where x->>'album_id'=bl->>'album_id'$s$);
 execute def;
 target:='neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)'::regprocedure;
 select pg_get_functiondef(oid),md5(prosrc) into def,h from pg_proc where oid=target;
 if h<>'1894849bab44a7854fc183c33df4c0fd' or length(def)-length(replace(def,product_from,''))<>length(product_from) then raise exception 'product caption contract changed';end if;
 execute replace(def,product_from,product_to);
end $patch$;
