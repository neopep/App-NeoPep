-- Candidate shared validation for the App rich draft and cross-channel copy.
begin;
create function neo_private.connect_ai_validate_rich_blocks(actor uuid,blocks jsonb)
returns void language plpgsql security invoker set search_path=pg_catalog as $fn$
declare b jsonb; material jsonb; product jsonb; path text;
begin
 if actor is null or actor is distinct from auth.uid() or jsonb_typeof(blocks) is distinct from 'array'
  or jsonb_array_length(blocks) not between 1 and 32 then
  raise exception 'rich_blocks_invalid' using errcode='22023';end if;
 for b in select value from jsonb_array_elements(blocks) loop
  if jsonb_typeof(b) is distinct from 'object' or jsonb_typeof(b->'text') is distinct from 'string'
   or coalesce(b->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
   raise exception 'rich_blocks_invalid' using errcode='22023';end if;
  case b->>'type'
  when 'text' then
   if length(btrim(b->>'text')) not between 1 and 2000 then raise exception 'rich_blocks_invalid' using errcode='22023';end if;
  when 'link' then
   if coalesce(b->>'url','') !~ '^https://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$'
    or b->>'url' ~* '/storage/v1/|[?&](token|signature|apikey|x-amz-[^=]*)=' or length(b->>'text')>160
   then raise exception 'rich_blocks_invalid' using errcode='22023';end if;
  when 'document' then
   material:=public.neo_library('get',jsonb_build_object('id',(b->>'ref')::uuid));
   if b->>'ref' is null or material#>>'{material,id}' is distinct from b->>'ref' or length(b->>'text')>1000
   then raise exception 'rich_reference_unavailable' using errcode='55000';end if;
  when 'product' then
   product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',(b->>'ref')::uuid));
   if b->>'ref' is null or product->>'id' is distinct from b->>'ref' or length(b->>'text')>1000
   then raise exception 'rich_reference_unavailable' using errcode='55000';end if;
  else
   if coalesce(b->>'type','') not in ('image','file') or length(b->>'text')>1000 then
    raise exception 'rich_blocks_invalid' using errcode='22023';end if;
   path:=b->>'media_path';
   -- Reuse only an authorized, same-owner object tied to a validated receipt.
   perform 1 from neo_private.connect_ai_media_tickets t join storage.objects o
    on o.name=path and o.version::text=t.storage_version and o.metadata->>'mimetype'=t.mime
    and o.metadata->>'size'=t.size_bytes::text
    join storage.buckets bucket on bucket.id=o.bucket_id and not bucket.public
   where t.owner_id=actor and t.state='stored' and t.sha256~'^[a-f0-9]{64}$'
    and path=actor::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
    and o.bucket_id=case when t.mime='image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end
    and (t.mime='image/jpeg')=(b->>'type'='image') for share of t,o,bucket;
   if not found then raise exception 'rich_media_unverified' using errcode='55000';end if;
   if b->>'type'='file' then
    if to_regprocedure('neo_private.campaign_original_valid(uuid,jsonb)') is null then
     raise exception 'rich_media_unverified' using errcode='55000';end if;
    if not coalesce(neo_private.campaign_original_valid(actor,b),false) then
     raise exception 'rich_media_unverified' using errcode='55000';end if;
   end if;
  end case;
 end loop;
end $fn$;
revoke all on function neo_private.connect_ai_validate_rich_blocks(uuid,jsonb) from public,anon,authenticated;
commit;
