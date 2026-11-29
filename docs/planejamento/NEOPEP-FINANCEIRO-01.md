# NeoPep Financeiro 01

As bases são os deployments READY efetivamente servidos em 29/11/2026. Produção: `1bca77e2be10725c0eb174238e106ae4c7d98054`. Teste: `b297f7e7795cfb52ac49f8f4aa89d14cc66d696c`. Trabalho separado nas branches `desenvolvimento/financeiro-01-producao` e `desenvolvimento/financeiro-01-teste`. Foram reaproveitados módulos financeiros da candidata `b6dcc7e`, com revisão do planejamento anterior. Nenhuma branch anterior foi mesclada.

| Frente | Estado local | Falta |
|---|---|---|
| P01 · Parcelamento | Consulta exata autenticada no backend, opta pelo cache válido, debounce, fila e trava existentes, cotação por total do servidor, retorno indicativo e fallback sem números fabricados. | Validar a cotação hospedada, throughput e resposta por bandeira no ambiente Teste. |
| P02 · Promoções | Modalidades percentual, reais por unidade e reais por pedido. A migração mantém todas as regras fixas existentes por pedido e altera o cálculo único do servidor. | Instalar incrementalmente e testar exemplos sintéticos de carrinho e checkout em Teste. |
| P03 · Compra segura | Aviso informativo descartável na Loja autenticada, uma vez por conta e navegador. O link de produto e o retorno não abrem o modal. | Revisar temas e tela física. |
| P04 · Tarifas | Reutilizados normalizadores e worker de tarifas da candidata, com agenda existente e separação por projeto/ambiente. | Aplicar somente a estrutura ausente em Produção após conciliação e validar relatórios de liberação ponta a ponta. |
| P05 · Painel | Status, dados observados, bruto, custo, líquido e atualização sob demanda para admin financeiro. | Confirmar cobertura real e navegação administrativa em Teste. |
| P06 · Regras | SQL geral v2 reaproveitado e campo de máximo total separado do limite sem juros no editor individual. Gate oficial mantido. | Completar e homologar edição geral, política de carrinho misto e resolução por pedido antes de ativar. |
| P07 · Orders | Serializador e verificador da candidata aceitam máximo total independente. O máximo legado permanece quando não há valor novo. Checkout oficial não recebeu a alteração. | Provar a regra real com cartão, emissor, valor, política e conta sandbox autorizados. |
| P08 · Simulador | Sugestão com tarifas observadas da modalidade, origem explícita, referência manual, preço anunciado, custo, líquido, lucro e margem. | Comparar preço descontado e taxas com casos reais homologados. |
| P09 · Em revisão | Leitura agregada de Produção encontrou 3 pedidos: 2 têm registro de mediação e 1 tem registro aprovado. Nenhum dado individual foi exportado. | Um registro aprovado não prova o motivo da revisão. Consultar o evento financeiro correspondente por operador autorizado antes de qualquer correção. |
| P10 · Notificações | Estrutura e testes já existentes reaproveitados. RPC instalada em Teste e ausente em Produção. | Homologar entrega no dispositivo e estados pendente/expirado; reconciliar patch de Produção. |
| P11 · Renovação | Estrutura e testes já existentes reaproveitados. RPC instalada em Teste e ausente em Produção. | Homologar expiração, fechamento da preferência anterior e retomada com estoque em Teste. |
| P12 · Release | Builds e testes direcionados executados nas duas candidatas. | Gates reais impedem promoção. |

## Migrações e implantação

- `20261129190000_shop_promotion_per_unit.sql`: checa constraints e definição legada, preserva linhas existentes e adiciona modalidade e cálculo. Executar uma vez por ledger. Se não houver linhas da modalidade nova, o rollback pode restaurar a função e os constraints anteriores; caso já existam regras novas, desativá-las mediante autorização antes de reverter a interface e preferir correção incremental.
- `20261129191000_shop_installment_demand.sql`: tem pré-requisitos no catálogo, cache, lease e worker de parcelamento já instalados. O endpoint Edge autentica e só uma RPC service-role pode assumir a consulta, com escopo de projeto e validação do produto ou total do carrinho. Primeiro instalar a RPC e validar permissões; depois implantar a versão reconciliada de `shop-integrations`. A reversão pode restaurar o Edge anterior e revogar o novo ponto de entrada sem apagar caches ou pedidos.
- `shop-installment-general-v2.candidate.sql` e `shop-seller-fee-sync.candidate.sql`: Teste já possui regra geral, observações e RPC de sincronização, confirmadas por catálogo. Produção não possui essas estruturas. Conferir o delta antes de instalar em Produção. O arquivo auxiliar de observações mantém o contrato da candidata e não deve integrar automaticamente o lote.
- As duas Edge Functions de pagamento e webhook estão ativas nos dois ambientes. Metadados de Produção: criação versão 16, webhook 11, integrações 9 e agendamento 1. Teste: criação versão 2, webhook 2, integrações 7 e agendamento 2. Esses metadados não comprovam equivalência dos corpos de função. Nenhum overwrite, deploy ou alteração de credencial foi executado.
- Nenhuma alteração de flags de parcelamento, checkout, webhook, dados de pedidos, estoque, cadastro, onboarding, documentos, campanhas, Connect AI ou credenciais remotas foi aplicada.

## Próximo gate

Homologar em Teste com produtos e contas fictícios, verificar cotação, conciliação, renovação e push sem clientes reais. A promoção financeira depende da comprovação do Orders e da verificação das funções publicadas. Após o aceite técnico, a ordem final pedida é Produção antes de Teste. Nenhuma cobrança real foi executada.

## Evidência de regressão

- Teste: 604 testes passaram na suíte completa.
- Produção: 663 passaram e quatro falhas foram reproduzidas na base oficial: identificação de cache dos scripts, HTML portátil e dois cenários de importação JSON. O teste adicional de máximo total e faixa sem juros passou em execução direcionada. Não houve mudança no importador.
- Chromium em desktop claro e perfil iPhone 13 escuro: nas duas candidatas, aviso exibido uma vez e cotação do valor exato retornada por provedor simulado.
- Em Produção, os três registros em análise consultados tinham reserva liberada, sem divergência no valor ou no identificador em relação ao registro do pagamento. O motivo histórico do caso com estado aprovado não foi inferido.

## Continuação de homologação

Os deployments inicialmente ativos mantinham os SHAs registrados no início deste arquivo. As branches de trabalho foram enviadas ao GitHub com publicação automática desativada. O projeto Vercel oficial de Produção não foi alterado.

Em Teste, as duas migrações foram ensaiadas juntas com rollback e verificações de cálculo e permissões. Foram instaladas e registradas como `20261129155454` (desconto por unidade) e `20261129155455` (cotação sob demanda). A Edge Function `shop-integrations` foi atualizada para a versão 8 com alteração limitada ao novo endpoint e à reutilização da reserva pelo worker. O corpo anteriormente publicado e seus módulos de tarifas foram preservados.

A RPC real da Loja recalculou preço, quantidade 1–3, desconto por unidade e por pedido, cupom e frete usando apenas fixtures, numa transação revertida. A consulta autenticada de parcelamento rejeitou valor diferente e retornou uma cotação válida para o preço exato por meio do Mercado Pago de Teste. A conta temporária foi removida e o produto sintético foi retirado do catálogo por exclusão lógica. Nenhum pedido ou cobrança foi criado.

O painel administrativo ganhou a edição da regra geral. Em Teste, a configuração 12/6 foi herdada pelo produto e a configuração individual 10/4 prevaleceu no ensaio transacional. Essas regras de configuração não habilitaram o checkout sem juros. O gate permaneceu desligado.

Tarifas e relatórios do vendedor, entrega das notificações em dispositivo e renovação com confirmação de encerramento no provedor continuam pendentes de um ensaio ponta a ponta. O catálogo consultado em Teste estava sem observações de tarifas. As quatro falhas já reproduzidas na base de Produção continuam fora das alterações financeiras. Nenhum deploy, migração ou alteração de pedidos em Produção foi executado.

## Produção — retomada prioritária

Instaladas no Supabase de Produção, após ensaio conjunto com rollback: `shop_promotion_per_unit_financeiro01`, `shop_installment_demand_financeiro01` e `shop_seller_fee_sync_financeiro01`. Regras antigas preservadas, nenhuma regra fixed_unit ativada, sincronização de tarifas desativada. Nenhuma alteração de pedido, preço, estoque, checkout ou webhook. Preparado patch aditivo de shop-integrations sobre o corpo efetivamente implantado da versão 9, preservando autenticação, status, save, test e activate; novos endpoints autenticados de cotação e administração financeira. A implantação e a verificação devem ser registradas separadamente.

Integração shop-integrations v10 confirmada ACTIVE. Preparado worker agendado de Produção, baseado na função ativa v1, preservando nonce, credencial validada e consulta de parcelas; tarifas independentes da frequência de cotações. A ativação e o resultado operacional serão registrados separadamente.

### Evidência operacional de Produção — 29/11/2026

Worker `shop-installment-scheduled` v2 ACTIVE; migração `shop_fee_schedule_production_v1` aplicada; gate de tarifas de Produção habilitado após confirmação de ambiente, credencial validada, revisão e cron ativo. Primeira execução pg_net request 19137 retornou HTTP 200, sem timeout, `seller_fees.status=success`, 2 observações. Modalidade account_money, uma parcela, tarifa de processamento observada de 5% no agregado; não é tarifa contratual. Consulta de pagamentos somente leitura. Checkout v16 e webhook v11 preservados. Sem novos pedidos, cobranças, alterações de estoque, credenciais, gates sem juros ou deploy Vercel. Conciliação com relatórios de liberação ainda pendente; não afirmar cobertura de outras modalidades. Próximo passo: validar demanda e painel contra a versão atual e completar relatório e regras de checkout antes da promoção.

### Produção — interface e consistência da cotação

Commits 066488862a80672cfa7f82f589734a438600911c e 3fdf93a1df0987d6018d61505e3f9cd5745d8cc5: fila mantém último total durante consulta ativa; reset de dados financeiros na troca de conta; painel principal de administração consulta seller_fees_status com ambiente production, exibe amostra e estimativa de margem, referências manuais separadas. Testes direcionados executados no runtime de JS: concorrência, isolamento e cálculo válido/inválido. Atualizados identificadores de cache. Migração `shop_promotion_catalog_per_unit_financeiro01` aplicada em Produção após ensaio com rollback: vitrine aceita fixed_unit, mantém regra legada e usa o mesmo desconto autoritativo do carrinho. Verificação de permissões: demand_edge service_role somente, cinco valores de cotação válidos, rotina de tarifas habilitada. Não há homologação browser completa nesta revisão; não houve deploy Vercel. Pendentes: conciliar relatórios oficiais, completar regras individuais e gerais no banco de Produção, comprovar checkout sem juros, push/renovação, regressão completa e publicação. Não ampliar escopo para módulos independentes nem substituir criação de pagamento/webhook.

### Produção — configuração preparatória de parcelamento

Migração `shop_installment_preparatory_production_v1` instalada: reaproveita as candidatas individual e geral v2, excluindo coluna e trigger de pedidos e RPC de checkout; constraint `shop_installment_preparatory_only` proíbe ativação até homologação separada. Ensaio transacional em Produção aprovado (herança 12/6, exceção 10/3, retorno à herança, limite inválido, gate bloqueado, não administrador recusado, grants). Rollback dos dados sintéticos; verificação pós-migração: 2 regras default, 0 exceções, 0 gates ativos, 0 fixtures, nenhum trigger novo em pedidos. Commit a9b3a709b08dad5547bb30b1c8435d9b810036d9: formulário administrativo geral, editor individual com limite independente, seleção inicial de tarifa observada quando disponível e alternativa manual identificada. Flags separadas: configuração preparatória true, novas funções financeiras de checkout/avisos/renovação false. Sintaxe e teste direcionado aprovados. Nenhum deploy Vercel ou alteração do checkout. Falta homologar Orders e política mista, instalar snapshot somente após revisão da função comercial ativa, concluir relatórios oficiais, push/renovação e suíte integral.

### Produção — relatórios de liberações

Verificador `seller-release-check.js` e migrações `shop_release_check_production_v1` e `shop_release_schedule_production_v1` instalados. Worker agendado v3 ACTIVE. Teste de CSV aprovado: referência, ID, método, parcelas e valores explícitos em centavos; rejeita divergências, duplicatas e deduções não classificadas. Primeira consulta real request 19151, HTTP 200, status no_reports, 0 arquivos elegíveis, 0 pagamentos confirmados por relatório. Gate de leitura diária ativo. Nenhuma configuração da conta ou relatório foi criado; não houve alteração nas observações da API, pedidos ou checkout. O painel deve mostrar estado independente de relatórios; ausência de arquivo elegível não comprova inexistência de relatórios na conta. Falta validar CSV real e, se necessário, geração de relatório com configuração existente. Limite inicial de um arquivo recente por execução, sem alegar cobertura integral. Fontes: https://www.mercadopago.com.br/developers/pt/docs/reports/released-money/api e https://www.mercadopago.com.br/developers/pt/docs/reports/released-money/report-fields .

### Produção — avisos internos e retomada protegida

Migração `shop_customer_notices_production_v1` instalada após ensaio com rollback. Gatilho de aviso interno para pagamento confirmado ativo; teste de duplicidade, leitura por titular, ocultação após reembolso, restrição de permissões e bloqueio de lembretes aprovado. Nenhum aviso sintético persistido ou push de teste entregue. Gatilho de push existente preservado. Lembretes automáticos permanecem desativados e bloqueados por constraint até homologação de entrega e revalidação imediatamente antes do envio. Candidata 1e2bc69cdd818b7741dbec05cfae7ed9a292752f separa flag de avisos internos da flag de checkout, adiciona adapter cloud e cache. Teste direcionado aprovado; bundle cloud será reconstruído na etapa de build.

Recuperação: reserva existente de 1h confirmada; 9 pedidos expirados, nenhum com estoque retido. Candidata `shop-payment-renewal-production.candidate.sql` ensaiada com rollback; gate false obrigatório, serviço apenas, nenhum default novo que classifique tentativas antigas como nunca iniciadas. Não aplicada permanentemente, nenhuma retomada executada. A função comercial no GitHub contém autorização/retorno que divergem da Edge ativa v16, e a RPC neo_shop_commercial_payment_route(uuid,uuid) não está presente na inspeção de Produção. Reconciliar o contrato comercial, autenticação, tentativa idempotente e encerramento confirmado pelo provedor antes de ativar a renovação. Não modificar clientes, pedidos, credenciais, estoque, funções de checkout/webhook ou módulos independentes. Nenhum deployment Vercel nesta etapa. Próximo: homologar push em dispositivo autorizado e fluxo de renovação em sandbox; preparar regressão e publicação das melhorias independentes já validadas.

### Publicação parcial homologada — Produção

Deployment Vercel `dpl_88SDvxpGFCaH2jZm1yV33RauoSo5`, commit `a3b148216a5a8e65dae7d407a4b637e74c7e3fd5`, READY, domínio app.neopep.com.br confirmado. Build, check e 26 testes direcionados aprovados, zero falhas; não equivale à regressão integral nem a teste real de compra. Versão anterior `1bca77e2be10725c0eb174238e106ae4c7d98054` preservada como ancestral e rollback. Escopo: cotação, promoção, aviso, tarifas, painel, regras preparatórias e avisos internos. Gates checkout sem juros, novos lembretes push e retomada continuam fechados. Não foi alterado Teste neste deployment. Relatórios elegíveis ainda ausentes; revisão de pedidos não concluída. Necessária validação de interface pelo usuário sem cobrança real.
