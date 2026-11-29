do $qa$ declare v jsonb; rejected boolean:=false;begin
 v:=neo_private.shop_installment_proposal_v3('[{"mode":"seller","max":12,"free":6},{"mode":"seller","max":10,"free":3}]');
 if v->>'max'<>'10' or v->>'free'<>'3' or v->>'enabled'<>'false' then raise exception 'seller caps';end if;
 v:=neo_private.shop_installment_proposal_v3('[{"mode":"seller","max":12,"free":6},{"mode":"buyer","max":8,"free":1}]');
 if v->>'mode'<>'mixed' or v->>'status'<>'requires_explicit_resolution' or v->>'enabled'<>'false' then raise exception 'mixed';end if;
 v:=neo_private.shop_installment_proposal_v3('[{"mode":"buyer","max":12,"free":1},{"mode":"buyer","max":8,"free":1}]');
 if v->>'mode'<>'buyer' or v->>'max'<>'8' then raise exception 'buyer caps';end if;
 v:=neo_private.shop_installment_proposal_v3('[{"mode":"default","max":null,"free":1}]');
 if v->>'mode'<>'default' or v->>'status'<>'provider_default' then raise exception 'default';end if;
 begin perform neo_private.shop_installment_proposal_v3('[{"mode":"seller","max":2,"free":6}]');exception when others then if sqlerrm='Regra inválida.' then rejected:=true;else raise;end if;end;
 if not rejected or has_function_privilege('authenticated','neo_private.shop_installment_proposal_v3(jsonb)','execute') then raise exception 'invalid or grants';end if;
 end $qa$;