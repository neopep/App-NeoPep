-- Keep the catalog offer and authoritative cart discount on the same promotion kinds.
do $migration$
declare d text:=pg_get_functiondef('neo_private.shop_catalog_offer_v1(uuid,jsonb)'::regprocedure);
old text:=$old$kind in ('percent','fixed')$old$;
new text:=$new$kind in ('percent','fixed','fixed_unit')$new$;
begin
 if cardinality(string_to_array(d,old))<>2 then raise exception 'catalog_offer_definition_changed';end if;
 execute replace(d,old,new);
end $migration$;
notify pgrst,'reload schema';
