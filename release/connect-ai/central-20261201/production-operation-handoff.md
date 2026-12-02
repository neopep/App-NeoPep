# Operações nativas de WhatsApp em Produção

Candidata isolada sobre `ecce2149`. O adaptador oferece preparação de prévia e consulta de recibo. A revisão e a confirmação ficam no editor e usam a sessão Supabase de Produção. Os dois controles de disponibilidade nascem fechados. Este pacote não altera rotas, catálogo, OAuth, UI, configuração ou executor.

## Contrato candidato

| Ações de prévia | Escopo adicional proposto |
| --- | --- |
| `publish`, `schedule`, `schedule_batch`, `recurrence`, `replace_schedule`, `resume`, `retry` | `campaigns:publish` |
| `cancel`, `pause` | `campaigns:manage` |

O adaptador também exige `campaigns:read`, titular administrador e principal de Produção. A consulta de recibo exige um dos escopos adicionais. Esses escopos são candidatos e dependem de consentimento futuro. O host deve revalidar a conexão contra revogação e titularidade a cada chamada. O callback recebe apenas `preview` ou `status` e deve chamar `neo_campaign_operation_browser_v1` no Supabase de Produção com o JWT delegado do titular. O status indica registro nativo, cancelamento, pausa, retomada, pendência ou expiração. Para uma resposta incerta da confirmação, consultar o código original.

O SQL reutiliza a Central nativa e o consumidor de confirmação compartilhado. Os registros privados de prévia e gate têm nomes próprios. O fingerprint usa o ambiente `production` e incorpora o estado nativo revisado, incluindo revisão, ação, destinos e horários quando aplicáveis. A prévia expira em cinco minutos. O editor deve revisar o código na sessão que fará o armamento, verificar TOTP novo e confirmar. A mutação, o consumo da confirmação e o recibo persistem na mesma transação. O candidato mantém a execução de operações com mídia dependentes de verificação de integridade bloqueada.

## Artefatos e verificação

- Gerar o SQL candidato localmente com `node release/connect-ai/central-20261201/production-operation-build.mjs > /tmp/production-operation.candidate.sql`. O gerador fixa o SHA-256 do SQL de Teste revisado. Qualquer alteração da fonte exige nova revisão.
- A dependência `operation-confirmation.candidate.sql` deve estar presente uma única vez. O SQL gerado verifica assinaturas e tabelas nativas obrigatórias e recusa sobrescrever a RPC de confirmação. A verificação de assinatura não comprova equivalência de comportamento.
- O rollback desativa a candidata, expira prévias pendentes, remove as funções criadas e preserva recibos, confirmações e lotes nativos.
- Executar `node --test integrations/campaign-mcp/tests/{production-operation-*,operation-confirmation-sql}.test.mjs` a partir da raiz. As fixtures PGlite simulam supabase auth, catálogo e Central. O teste de caminho positivo omite somente o predicado de disponibilidade na cópia em memória e verifica que o gate continua falso. Não há transporte.
- Antes de integrar, comparar as definições de Produção de Central, catálogo, agenda, locks, permissões e tabelas com o contrato de Teste. Homologar cada ação e corridas com o claim nativo num ambiente descartável. O editor versionado ainda condiciona o handoff a Teste e precisa de integração de Produção. A tela do editor também precisa aceitar o recibo e a revisão de cancelamento. A candidata está restrita ao WhatsApp.
