# Orçamento de consultas do NeoPep Connect AI

Referência inicial informada pelo titular, em 3 de dezembro de 2026:
78.801 consultas Hyperdrive no dia, 78.345 em Produção e 456 em Teste.
É 78,8% do teto diário de 100.000. O ensaio local mede chamadas por
caminho e não atribui o consumo informado a uma operação ou cliente.

## Inventário inicial

| Caminho | Cadência ou amplificação | Transporte |
| --- | --- | --- |
| Editor WhatsApp, diagnóstico Connect | Par de leituras `health` e `wa_reconnect_status`. Originalmente a cada 15 s com tela visível. Candidata a cada 30 s em repouso, 15 s com comando pendente. | RPC direto em Supabase, `neo_connect_admin`. |
| Gerenciar Connect, visão geral | Par de leituras a cada 15 s com painel visível. A carga também consulta snapshot, grupos, fila e versões quando autorizado. | RPCs diretos em Supabase. |
| Central de Campanhas, detalhe | A cada 10 s quando em fila/em curso, ou 30 s com agenda futura/recibo recente pendente. O detalhe WhatsApp consulta também séries. Sem timer nessa tela para registros inativos. | RPCs diretos em Supabase. |
| App autenticado | Sincronização de fundo a cada 30 s e no foco, heartbeat a cada 5 min. Engajamento a cada 15 s, com guardas. Público a cada 5 min e badge de cadastro a cada 30 s. | Cliente Supabase; a cadência é de acionamentos, não uma contagem fixa de consultas. |
| Editor WhatsApp legado | Lembretes a cada 30 s enquanto o painel existe. | RPC direto em Supabase. |
| Windows, loop principal | Tick a cada 12 s, com guarda de execução. Refresh quando necessário, heartbeat, reconexão, lembretes, filas de texto/rich e prévia conforme disponibilidade. Claim/start/finish, entrega e recibos dependem do trabalho. | REST Supabase em `Connect.cs`; IPC e watchdog do bridge são locais. |
| MCP público, runtime candidato | `environmentWorker` verifica `project_ref` ao abrir broker; autorização consulta conexão e sessão. `list_campaigns` chama Auth, validação da conexão e leitura nativa, detalhadas abaixo. | Broker SQL pelo binding Hyperdrive; verificações de Auth e RPCs do leitor passam diretamente pelo Supabase. |
| MCP, outras operações do runtime público | `get_campaign` acrescenta uma RPC direta quando a opção de recorrência é usada. Claim de consentimento e bind fazem manutenção de expirados e escrita. Rotação lê grant, conexão e sessão antes de girar; caminhos de recusa podem terminar mais cedo. | SQL do broker no Hyperdrive, Auth/validação externos na rotação. |
| Worker privado ativo | A distribuição real de operações, mais fan-out, retransmissão ou verificações adicionais, depende de telemetria sanitizada da versão publicada. | Sem inferência a partir da versão pública candidata. |

## Medições locais antes e depois

Comparação em relógio sintético, janela de 5 minutos com a leitura
inicial incluída, contra `4d514145`. Foram usadas respostas em
memória. Contagens de chamadas de rede interceptadas no cliente:

| Cenário do editor | Antes | Candidata | Redução |
| --- | ---: | ---: | ---: |
| Visível e ocioso | 42 | 22 | 47,6% |
| Falha temporária nos primeiros dois minutos e recuperação | 42 | 18 | 57,1% |

A candidata espera as duas leituras terminarem, inclusive quando uma
falha, evita sobrepor pares de consultas, espaça novas tentativas
em 30 s e até 60 s e volta à cadência normal após sucesso. O teste
mantém 15 s enquanto há comando em andamento e verifica retomada ao
foco, ausência de leituras quando a aba está oculta e invalidação por
troca de titular. Os dados do último diagnóstico são somente
informativos e envelhecem pela regra de frescor existente.
Reconexão manual consulta diretamente o servidor e mantém a chave
idempotente. Agenda, autorizações, revogação e recibos continuam nos
contratos nativos.

Na fixture do MCP público, `list_campaigns` teve 2 chamadas de broker,
2 de Auth e 2 RPCs diretas. O ensaio do broker, com cliente SQL
injetado, observou 3 statements no caminho medido, incluindo o preflight
do banco. A revogação em nova leitura disparou novo statement e recusou
a conexão. Isso mede o caminho no cliente SQL, não o contador da
Cloudflare. A instrumentação local imprime operação, transporte,
contagem, duração e resultado técnico. Não registra SQL, parâmetros,
IDs de clientes, tokens ou conteúdos. Não há envio de métricas do App
para o servidor nesta candidata.

Reprodução:

```sh
NEO_POLL_COMPARISON=1 node --test tests/campaign-connect-poll.test.cjs
NEO_POLL_COMPARISON=1 npm test --prefix integrations/campaign-mcp
```

## Integração e próximo recorte de medição

Os números do diagnóstico do navegador não implicam redução no
Hyperdrive. Para atribuir os 78.801 eventos, correlacionar contadores
agregados por operação do Worker publicado e ambiente, em janelas
idênticas e sem dados de requisição. Os pontos de instrumentação são
o driver SQL do broker (statement tentado e duração), o cliente
Supabase (Auth/RPC/Storage em contadores separados) e o roteador
(operação de uma lista fixa). A soma deve distinguir chamadas que não
chegam ao driver, falhas e novas tentativas de uma mesma operação.
Medir primeiro o custo fixo de rotas de descoberta e preflight e o
custo variável de leitura, mídia e confirmação. O agrupamento de
limpeza de expirados requer verificação transacional de replay e
expiração antes de substituir as operações existentes. Qualquer
agrupamento de filas precisa preservar deadlines, leases e recibos.
Esses recortes do runtime privado e do Windows continuam fora do diff.
Não usar cache de autorização, revogação ou estados críticos.

## Retomada e rollback

A branch inclui integralmente a homologação de Campanhas avançadas
e suas evidências. A nova comparação verifica apenas o orçamento
do diagnóstico e a contagem do broker público. Para reverter,
reverter o commit de polling e o versionamento do script. Nenhuma
migração, deploy, alteração de plano, consulta de medição a Produção
ou operação de campanha foi executada.
