# Campanhas primeiro — homologação isolada

Branch de ensaio: `homologacao/connect-ai-fluxo-isolado-20261203`, derivada
do checkpoint público `4821e9d`, que contém os candidatos SQL e as
fixtures. A branch de dependências nativas permanece em `a8f828cc`.
A PR #98 permanece separada.

| Contrato | Ponto de integração | Evidência local |
| --- | --- | --- |
| Revisão | `neo_campaign_operation_browser_v1('review',{id})` e variante App | Revisa conteúdo, titular, revisão, horário e destinos. Alteração de revisão ou de versão do objeto invalida a confirmação. |
| Arm | RPC navegador, fase `arm` | Vincula sessão e instante à proposta. A fila continua vazia para a publicação revisada. |
| Confirmação | Fase `confirm` | Sessão válida, revogada, TOTP ausente, vencido e recente, consumo único e concorrência. |
| Filas | Central nativa WhatsApp e `campaign_wa_rich_messages` | JPEG, legenda, grupo e data de São Paulo na fila real do banco descartável. Publicação imediata e agendamento ficam em espera com zero tentativas. |
| Recibos | Identidade de lote retornada pela Central | App rejeita recibo nativo incorreto com rollback. WhatsApp confere o lote e a mensagem correspondentes. |
| Reconexão | Preparação preventiva e sincronização de grupos | Fixtures SQL verificam indisponibilidade e elegibilidade de conexão, sem reconexão real ou transferência. |
| Consulta | RPC navegador, fase `status`, e projeção `get_operation_result` | Consulta recupera o mesmo recibo após confirmação sem repetir a inserção. |

A regressão local da Central inclui revisão, séries, lotes e
substituição concorrente. O ensaio PostgreSQL com dois backends também
executa a foto agendada e imediata por meio do RPC, consulta o recibo,
confirma a idempotência e reverte os lotes sintéticos. A sessão do
banco e as alegações de TOTP são sintéticas. O Storage é representado
por metadados de recibo. A conexão e o executor Windows não estão
conectados ao ensaio. Recibo registrado significa inclusão na fila.

## Execução

- `node --test tests/campaign-central.test.cjs tests/campaign-wa-preparation-01429.test.cjs tests/connect-wa-sync.test.cjs`
- `NEO_DISPOSABLE_PG_URL=postgres://...@127.0.0.1:55483/neo_operation_fixture_flow node integrations/campaign-mcp/tests/manual/operation-concurrency.mjs`
- Para App, executar `production-app-operation.test.mjs` com
  `NEO_LOCAL_POSTGRES_RACE=1` e a fixture descartável da base anterior.

## Pendências e reversão

Homologação em navegador com a sessão real e o autenticador real do
usuário, Storage com bytes reais e validação do Connect Windows
continuam separadas. Este ensaio não valida o contrato privado
efetivamente instalado nem o gate de álbuns. Não há alteração de
runtime para reverter. As filas sintéticas são revertidas na fixture
e o banco descartável é encerrado após o ensaio. A branch remota é o
checkpoint verificável dos testes.

Não houve merge da PR #98, deploy, SQL remoto, disparo ou publicação
real, assinatura de Produção, alteração do Worker/plug-in ou
liberação do Windows.
