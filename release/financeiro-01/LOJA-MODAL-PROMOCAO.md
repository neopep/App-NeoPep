# Loja: compra segura e desconto fixo

O diálogo nativo de compra segura usa centralização própria, evitando a regra móvel de posicionamento no rodapé usada pelos demais diálogos. O limite de altura considera as áreas seguras e permite rolagem quando a tela é baixa.

A Loja continua usando o desconto, a economia e o total autorizados pelo servidor. A cotação de parcelas usa o total descontado para consultar a tabela existente. A migração acrescenta o valor unitário para apresentação e inclui o tipo na vitrine onde ainda estiver ausente. Promoções fixas existentes conservam a modalidade por pedido. A alteração de apresentação não modifica o token da cotação nem os descontos gravados em pedidos.

## Aplicação e reversão

As bases ativas verificadas antes do ajuste foram Produção `a3b1482` e Teste `9f6d63c`. O planejador de descontos já aceita `fixed_unit` nos dois bancos. Em Teste, a vitrine ainda excluía esse tipo.

Antes da aplicação, guardar os resultados de `pg_get_functiondef` para `public.neo_shop(text,jsonb)` e `neo_private.shop_catalog_offer_v1(uuid,jsonb)`. Aplicar somente `20261129200000_shop_unit_promotion_display.sql`; a migração valida os pontos de alteração e roda em transação. Em caso de reversão, restaurar essas definições dentro de uma transação e regressar à revisão web anterior. Nenhuma alteração de dados é necessária.

O ensaio remoto foi executado em transação revertida no Supabase de Teste. Para reproduzir, concatenar a migração sem o `NOTIFY` e o `COMMIT` finais, `tests/shop-unit-promotion-disposable.sql` e `ROLLBACK;` em uma única execução. A fixture usa dados sintéticos e exige um ambiente de Teste.
