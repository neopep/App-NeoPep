# NeoPep Connect AI — integração da Central em 01/12/2026

Base `bf0c315e122db79bc117fc77e0768265c988c857`. Referências de código fornecidas para Produção `6c063de98b6ee923c5b3422d3edad9cad38a0c59` e Teste `08b17eadd564bd138bed79e3640a36a062f7be01`. Os objetos Git foram conferidos. O deployment ativo de cada ambiente não foi confirmado pela API.

| Pacote | Commit | Estado |
| --- | --- | --- |
| A | dca29ea0 | `get_app_campaign_report` usa uma RPC agregada exclusiva com verificação de administrador, proprietário e emissor do ambiente. O catálogo público da ferramenta conserva o contrato existente. A RPC ainda requer instalação. |
| B | fb81272c | Candidato local para ordenar e editar textos, preservar mídia e IDs e validar álbuns e marcadores nativos. Persistência e prévia integrada continuam pendentes. |
| C | 937a8160 | Revisão local de referências a partir de resolvedor autorizado. Falta integrar resolvedores nativos, galerias comerciais e revalidação de ofertas nos fluxos de escrita. |
| E | fb6a0805 | Revisão local de público e janela com contagem e sem identificadores no resultado. Faltam edição persistida, texto de push e verificação do comportamento por ambiente. |
| F | 0000f4b4 | Proposta e verificação local de recibo vinculado a conteúdo, revisão, destinos, ambiente e horários. Faltam armazenamento e consumo transacional do recibo, cronogramas recorrentes e ações operacionais nativas. |

## Operação

Uma campanha agrupa publicações. A ordem dos blocos e suas legendas pertence à publicação. A legenda geral pode ser mensagem própria ou ser anexada à primeira ou última imagem segundo o marcador gravado pelo editor. Álbuns usam 2–4 imagens e os destinos WhatsApp continuam limitados a 30. A prévia de uma proposta identifica horário em America/Sao_Paulo. A revisão local e o fingerprint ainda precisam de vínculo com o registro oficial de autorização e com o agendador. Resultado incerto requer diagnóstico no histórico antes de qualquer tentativa.

Produção agrega audiência elegível, visualizações, cliques e resultados de processamento push conforme as fontes nativas. Teste usa os lotes restritos e exibe visualizações sem atribuir cliques ou estado push quando a fonte não oferece essas métricas. Nenhuma linha individual é retornada pela nova RPC.

## SQL candidato

Aplicar apenas a variante do ambiente correspondente em `release/connect-ai/central-20261201`. Antes da instalação conferir o issuer, dependências nativas e ACL. Depois, verificar usuário comum, administrador de outro proprietário e administrador dono, com campanha e publicação de fixture e dados agregados conhecidos. Para reverter o release do leitor, restaurar primeiro o consumidor anterior, depois remover a função com `app-summary.rollback.sql`.

## Validação e sequência pendente

- Testes direcionados do leitor, status e relatório: 29 aprovados. Cinco testes novos dos candidatos B/C/E/F aprovados.
- PGlite isolado com esquema mínimo simulado: as duas variantes do SQL foram instaladas, rejeitaram emissor ausente, retornaram o agregado para o emissor autorizado e foram revertidas. Faltam ensaios com histórico de fixtures representativas, isolamento de proprietário e validação nos esquemas completos.
- Suíte completa: 70 aprovados e 11 falhas de carregamento. A instalação das dependências bloqueou em divergências de integridade dos tarballs do proxy npm. Reexecutar com as dependências travadas disponíveis.
- Integrar B/C/E/F aos contratos nativos e ao catálogo MCP somente após verificar revisões concorrentes, permissões, idempotência, recorrência, cancelamento, falhas parciais e resultados incertos. O pacote D precisa comprovar a transferência e autorização de ativos privados antes de habilitar seleção de nova mídia privada.
- Este trabalho não acionou deploy, SQL remoto, gates, Windows ou disparos reais.

## Segunda execução

Partida em `4b41a47de6dd20f7b585ec0b1a6a21f5fc3bc99d`, sem integrar a frente D. Esta revisão liga a composição ao `update_publications` existente. O writer Teste exige concessão de rascunhos, valida a identidade, carrega a versão nativa e grava com a revisão e o request ID. Composição permite ordenar, remover e editar blocos textuais. Referências de Loja e Biblioteca são resolvidas no catálogo nativo por sessão e identidade, e gravadas como referência simples. A revisão App permite ajustar opções do pop-up mantendo público e push existentes, desde que seja um rascunho de pop-up sem push. O novo `review_publication_schedule` lê a publicação e o catálogo de grupos autorizados e devolve uma proposta sem gravar no agendador.

A etiqueta de ambiente da proposta agora é `test`. O ensaio comparativo usa trecho do editor publicado em `6c063de`, com casos de legenda separada, legendas duplicadas, limite combinado, espaços e links de produtos. O ensaio PGlite da RPC agregada executa a variante Teste com dados fictícios e verifica proprietário distinto, publicação fora da campanha, emissor incorreto e rollback. Esta execução não validou os esquemas completos.

`npm ci --cache /tmp/neopep-connect-mcp-npm --ignore-scripts` recuperou as dependências travadas com verificação de integridade. A suíte completa MCP passou com 95 testes e `npm run check` passou. Os gates e contratos SQL candidatos permanecem como estavam. Para reversão de código, reverter o commit desta execução. Para a RPC A, continua disponível `app-summary.rollback.sql`.

Pendências: criação de galerias comerciais e resolução da Comunidade no mesmo fluxo de escrita ainda exigem contrato com o controle de compartilhamento nativo; confirmação transacional, recorrência, cancelamento e publicação ainda precisam de integração com as ações nativas. O fingerprint de leitura não autoriza essas operações. Ferramentas de escrita permanecem condicionadas ao gate existente; nenhum ambiente publicado foi alterado.

## Terceira execução

- `update_publications` usa `productGallery` no candidato Teste WhatsApp para selecionar até 12 fotos, na ordem solicitada, e registrar legendas individuais. O writer resolve os caminhos exclusivamente pelo catálogo nativo e usa `product_save` com a revisão e o request ID. A legenda geral continua seguindo o marcador do editor. O candidato recusa produtos em oferta e blocos existentes com arte personalizada. O preparo visual e a revalidação da arte promocional continuam no editor nativo.
- `list_destinations` retorna seletores opacos para grupos elegíveis. `update_publications` cruza os seletores com o catálogo da sessão atual e só grava grupos ainda elegíveis no rascunho. O identificador nativo fica no contrato servidor a servidor.
- `review_publication_schedule` mostra até 60 datas semanais na mesma hora de São Paulo. A expansão é de planejamento. O fingerprint inclui campanha, publicação, revisão, conteúdo, destinos, datas e recorrência.
- Guia MCP `2026-12-01.4`. As ações operacionais continuam indisponíveis no catálogo.

### SQL privado de confirmação

`operation-confirmation.candidate.sql` cria uma tabela privada e uma função que consome uma confirmação por atualização condicional. Um índice parcial impede que dois recibos do mesmo estado e operação sejam consumidos. O recibo vence em até dez minutos. O rollback remove a função e retém registros de auditoria. Para reinstalar após rollback com registros retidos, revalidar o esquema e restaurar somente a função.

O SQL não possui rota pública de emissão ou consumo. Antes de ativar, o wrapper nativo ainda precisa registrar a ação explícita do administrador em uma interface confiável e reapurar fingerprint e permissões sob trava. Consumo e mutação precisam ocorrer na mesma transação. Pausa, retomada, reenvio, cancelamento, programação e publicação ainda não foram ligados a esse contrato. Nenhum worker foi criado.

### Evidências e limites

Suíte completa do Connect AI com 98 testes, incluindo a base de 95. O ensaio PGlite verifica ACL, expiração, divergência de ambiente, proprietário, revisão e impressão digital, reutilização do mesmo recibo e de dois recibos com a mesma proposta. O ensaio em uma instância PGlite cobre chamadas simultaneamente enfileiradas. Concorrência com duas conexões PostgreSQL e validação em esquemas completos permanecem pendentes. `npm run check` e `git diff --check` passaram.

Restam galerias com ofertas/arte e prévias reais, referências com consentimento da Comunidade, configuração App além do pop-up Teste e integração das ações operacionais ao executor nativo. O contrato de galeria foi exercitado com respostas RPC simuladas. Nenhum SQL remoto, deploy, mudança de gate ou envio foi realizado.

## Quarta execução

Base `2abbb4995d457e2108b24a1329ff55ec68863ffb`. Para publicações centralizadas de texto WhatsApp, o editor de Teste consulta uma prévia do servidor e requer o clique de confirmação. A RPC candidata verifica administrador, proprietário autorizado e emissor de Teste, lê a versão nativa sob trava, vincula conteúdo, destinos, revisionamento e horário, e registra uma prévia privada com validade de cinco minutos. Ao confirmar, recalcula o fingerprint. Na mesma transação, registra e consome a confirmação, chama a Central nativa e grava o resultado reduzido. A repetição do mesmo ID consulta o resultado já registrado. Um erro nativo reverte o recibo e os efeitos da operação.

Agendamento único, publicação imediata e cancelamento de lote inteiramente pendente usam a fila e a RPC nativas. O cancelamento trava o lote e suas mensagens antes de permitir a confirmação. O editor entrega o controle de prazo e conexão ao contrato existente. Nenhuma rota operacional foi adicionada ao MCP. A revisão semanal do MCP continua sendo uma proposta. A interface candidata exige `NEO_STAGING_CAMPAIGN_OPERATION_CONFIRMATION=1` no build de Teste e o servidor exige o gate privado cadastrado para um administrador. Ambos começam desligados. Os gates nativos também continuam necessários.

Ordem candidata: instalar o contrato privado `operation-confirmation.candidate.sql` se ainda ausente, conferir as assinaturas e definições com `operation-native.teste.preflight.sql`, depois instalar `operation-native.teste.candidate.sql`. Para reverter, retirar o flag do build e aplicar o rollback nativo, que desabilita o gate e remove a RPC mantendo os registros privados. A reversão do SQL não cancela lotes já registrados. O histórico da Central continua sendo a referência operacional.

O ensaio local usa as migrações do repositório e as funções nativas de agendamento, publicação e cancelamento. O catálogo interativo de destinos foi simulado sobre as tabelas das fixtures, pois sua definição completa não está nessa cadeia. O ensaio cobre revisão alterada, isolamento de conta e emissor, expiração, confirmação repetida, gate desligado, recusa nativa e rollback com fila e recibo na mesma transação. A máquina não apresentou binário de servidor PostgreSQL para ensaio de duas conexões. O candidato ainda requer comparação contra as definições efetivamente instaladas em Teste e ensaio autenticado de navegador.

Permanecem pendentes recorrência efetiva, substituição de agendamento, pausa, retomada, recuperação individual e os complementos de galeria, Comunidade e App. A frente D permanece separada. Nenhum SQL remoto, deploy, gate ativo ou campanha real foi executado.

## Consolidação para homologação

Branch `homologacao/connect-ai-central-20261201` criada de `b1261fd389e62a7ada71ff0c5aa40cbf2894e57d`. O patch funcional de `9a129ff9` foi aplicado a editor, fonte do SDK e build de Teste sem substituir os arquivos da consolidação. O bundle foi recompilado. `vercel.json` exclui explicitamente esta branch de deployments Git automáticos e os filtros de push dos workflows versionados não incluem a branch.

- Mídia: `get_capabilities.media_transfer` e `add_publications.mediaTicketId` aparecem somente no ambiente Teste com o gate HTTP, transporte configurado e escopo de rascunho. A vinculação de JPEG/PDF/MP4 exige rascunho WhatsApp novo, IDs de campanha, publicação e bloco correspondentes, revisão zero e recibo validado do armazenamento. O mecanismo VPC existente foi mantido. Clientes sem suporte a HTTP binário seguem com os fluxos de texto, catálogo e rascunho.
- Confirmação: `prepare_operation_handoff` cria um código temporário de encaminhamento. O administrador abre a publicação no editor Teste, escolhe Agendar e Revisar código, confere a prévia e confirma. `get_operation_result` retorna apenas pendente, expirado ou resultado registrado e o ID do lote quando disponível. Não há chamada de confirmação no MCP. Ferramentas de encaminhamento exigem o gate `NEO_CONNECT_AI_OPERATION_HANDOFF`, autorização de rascunhos e o gate privado no banco. O editor exige seu flag de Teste existente. Guia `2026-12-01.6`.
- Evidências: 571 testes do app na consolidação, 109 MCP após a integração e seis testes direcionados da Central na candidata final. Build e check passaram. Os testes de autorização, transporte, SDK e vinculação usam fixtures. O teste local da Central aplica a cadeia de migrações disponível e testa agendar, publicar, cancelar, revisar, consultar, expirar, isolar e reverter. O catálogo de destinos permanece simulado no ensaio. A concorrência com dois servidores/conexões independentes e a comparação das definições instaladas ainda exigem ambiente apropriado.

Sequência única para homologação posterior: conferir preflight e definições instaladas em Teste, depois validar os candidatos em banco descartável com esquema equivalente. Na instalação autorizada, executar a variante Teste de `app-summary`, o contrato privado `operation-confirmation` se ausente e `operation-native.teste`, nessa ordem, com gates desligados. Testar ACL, revisão, isolamento e consulta agregada. Ensaiar vinculação de tickets com os três formatos sintéticos e o fluxo de código com o administrador autorizado antes de qualquer ativação. Na reversão, retirar os flags, executar o rollback da RPC operacional e remover a função privada somente se nenhum consumidor depender dela. Para a RPC agregada, reverter o leitor antes do rollback SQL. Preservar auditoria e lotes existentes.

Continuam pendentes a mutação de recorrência, substituição de agenda, pausa/retomada, recuperação individual, galerias promocionais e arte, referências da Comunidade com consentimento e configurações completas de App/push. Nenhum deploy, SQL remoto, envio, ativação de gate ou alteração Windows foi executado.

## Fronteira da confirmação e cancelamento

Base `aab37c3a`. A revisão de Teste em `ec260f4` confirmou a estrutura anterior e motivou a separação da autenticação. A confirmação candidata agora exige que a sessão do editor esteja ativa em `auth.sessions`, tenha aberto o desafio daquela prévia e apresente um JWT Supabase com `aal2` e evento TOTP posterior ao desafio, com até dois minutos. A prévia expira em cinco minutos. O evento é consumido uma vez por sessão e timestamp. Esse consumo, o recibo e o efeito nativo continuam na mesma transação. O broker de Teste recusa tokens de autenticação reforçada no registro e na leitura, incluindo vinculados anteriormente. O código é solicitado pelo editor e verificado pela autenticação MFA do Supabase. Não é um parâmetro MCP. O guia passou a `2026-12-01.7`.

No cancelamento, a Central trava campanha e publicação primeiro, depois o lote e suas mensagens. A prévia vincula revisão e horário do lote, mensagens, destinatários e referências privadas de mídia ao fingerprint. Ao editor retornam os nomes e textos, sem caminhos privados. Somente lote inteiro em `waiting` com `attempts=0` é elegível no candidato. A validação roda outra vez antes da mutação nativa.

Antes da homologação, conferir no preflight de Teste `auth.sessions.id`, `user_id` e `not_after`, além das dependências já revisadas. Validar em navegador com administrador autorizado e TOTP inscrito que o SDK conserva o `session_id` e atualiza `aal` e `amr` após o desafio. A sessão reforçada não pode ser usada para vincular o MCP de Teste. Validar logout e revogação nativos erguendo a prova em fixture controlada, e repetir a corrida de confirmação versus confirmação e de cancelamento versus claim com duas conexões independentes.

Sequência: atualizar primeiro o candidato do broker com seu gate fechado, conferir as três dependências de Auth, aplicar somente após autorização a sequência SQL já documentada e realizar o ensaio isolado antes de abrir qualquer gate. Na reversão, fechar os flags, revogar a RPC operacional pelo rollback e manter auditoria. Não retomar a confirmação da versão anterior sem a fronteira MFA.

O ensaio isolado com claims sintéticas cobre token comum, TOTP vencido, sessão expirada, reuso do mesmo evento, revisão divergente, rollback, conteúdo real do lote e tentativa prévia. O broker foi exercitado com JWT assinado de fixture. A execução usa PGlite. Não havia servidor PostgreSQL independente instalado. Ainda faltam o ensaio com duas conexões e a validação real dos claims MFA em Teste. Nenhum gate, SQL remoto, envio ou deploy foi executado.

## Cronograma com aprovação única

Base `d905e9d4`. A ferramenta `prepare_operation_handoff` aceita `schedule_batch` com 2–30 IDs distintos de publicações WhatsApp de texto da mesma campanha, com horários e grupos previamente salvos na Central. Para criar mais rascunhos, seguem disponíveis os lotes de criação existentes de até seis itens. O editor abre o código em uma das publicações da campanha e mostra a prévia completa, ordenada por horário. O servidor trava e relê as publicações em ordem de UUID antes de executar a primeira mutação. O fingerprint é formado pelos snapshots nativos de todos os itens. O TOTP, o recibo, os agendamentos nativos e a gravação dos resultados participam de uma transação. Uma falha reverte toda a operação. O mesmo código devolve o mesmo resultado ao confirmar novamente. `get_operation_result` lista IDs de publicação e registros do agendador.

A ação `recurrence` recebe regra semanal com início, fim, dias da semana, hora e quantidade de até 24 ocorrências no horizonte nativo de 89 dias. A prévia vincula a revisão de origem e as datas exatas em São Paulo. A confirmação chama `neo_campaign_weekly_v1('schedule',...)`, que cria as ocorrências pela Central e valida novamente as datas. A resposta inclui série, publicações e registros nativos, sem prometer envio. Guia `2026-12-01.8`.

### Ensaio PostgreSQL e navegador

`integrations/campaign-mcp/tests/manual/operation-concurrency.mjs` aceita `NEO_DISPOSABLE_PG_URL` somente para banco PostgreSQL local, vazio e com nome `neo_operation_fixture_*`. Executar com `node integrations/campaign-mcp/tests/manual/operation-concurrency.mjs` em cluster descartável. Passou com PostgreSQL 17.12 e dois PIDs independentes. Cobriu rollback, duas confirmações concorrentes com uma gravação, espera pela trava da mensagem e recusa de cancelamento após claim simulado na tabela nativa. Confirmar ambas as sessões PostgreSQL e destruir o cluster ao terminar. Nenhuma mensagem foi enviada. As suítes registraram 571 testes do app, 110 MCP e seis testes direcionados da Central. O ensaio da Central inclui falha após a primeira mutação do lote, rollback integral e série semanal nativa.

Roteiro autenticado posterior, após autorização de instalação e uso de fixtures: manter a conexão MCP de Teste vinculada em sessão AAL1. Entrar no editor em sessão web separada do mesmo administrador com TOTP verificado. Preparar e consultar o cronograma pelo MCP em paralelo. Abrir o código no editor, comparar conteúdo/destinos/datas, cancelar um desafio e verificar que continua pendente. Repetir com desafio válido, confirmando que `session_id` se mantém no navegador, o JWT recebe `aal2` e um evento TOTP recente e o MCP AAL1 ainda consulta o resultado. Repetir com código vencido, publicação editada, tentativa de reusar TOTP e sessão do editor revogada. Não introduzir destinatário real nesse ensaio.

Instalação candidata: manter gates fechados, verificar o preflight incluindo a RPC semanal e sua tabela de ocorrências, depois seguir a ordem anterior de RPC agregada, contrato privado e RPC operacional. A versão operacional ainda não instalada contém a nova coluna privada de membros do lote. A reversão mantém a auditoria e fecha flags/RPC conforme o procedimento anterior. Não remove agendamentos que já tenham sido gravados.

Alteração de agenda, pausa/retomada e recuperação individual continuam fora da integração MCP/TOTP nesta revisão, assim como duplicação e cópia entre canais pelo MCP e os complementos editoriais. Nenhuma mudança em infraestrutura ou Windows, deploy, SQL remoto ou ativação de gate.

## Originais PDF/MP4 na confirmação

Retomada em `76c1834`, preservando o contrato 017 e a proteção JPEG. O candidato de Teste valida PDF/MP4 de até 5 MiB e JPEG de até 1 MiB, com ticket armazenado do mesmo proprietário/canal/campanha/publicação/bloco, revisão do ticket anterior à revisão aprovada, SHA-256 e versão do objeto de Storage. A versão e o tamanho/MIME são conferidos com o objeto sob trava na confirmação. Originais exigem também o gate nativo de originais e o validador nativo. A prévia inclui nome, legenda, hash e ordem. Os fluxos unitário, agendado, recorrente e de substituição continuam delegados à Central existente. Guia `2026-12-01.12`.

Ensaio isolado: PDF e MP4 no limite com mensagem de texto independente, publicação imediata, agendamento, recorrência e substituição, mais recusas para originais desativados, arquivo acima do limite e objeto removido antes da confirmação. A fixture executa a Central e o agendador, usa o validador de originais do SQL nativo e adapta o ramo de arquivos do publicador na instalação descartável. Nenhum byte foi enviado ao WhatsApp ou ao Storage remoto. Ainda é necessário conferir o publicador de originais completo e os gates efetivamente instalados em Teste.

O upload do ticket usa `x-upsert: false`. Foram verificadas rejeições para remoção e divergência da versão **até a transação de confirmação**, conforme os testes. A fila nativa continua referenciando caminho, e a candidata não comprova imutabilidade entre o commit e a leitura pelo executor. Antes de liberar uma homologação de envio, verificar RLS e rotas privilegiadas de atualização/remoção e testar a indisponibilidade ou substituição controlada de um objeto sintético com ocorrência pendente. Álbum nativo ainda está protegido pelo bloqueio de despacho da candidata 011. Legendas gerais anexadas à primeira/última foto também permanecem bloqueadas na confirmação; a legenda geral em bloco de texto separado já mantém sua ordem.

Sequência para Teste, após autorização específica: manter gates fechados, conferir preflight nativo de originais e Storage, instalar 017 revisada quando necessário, confirmar contrato privado/TOTP e aplicar a RPC operacional candidata conforme a cadeia de instalação anterior. Com conta autorizada, manter sessão MCP AAL1 e editor com TOTP em sessão separada. Em cliente MCP com suporte HTTP binário, emitir ticket para JPEG, PDF e MP4 sintéticos, transmitir pelo endpoint existente, aguardar `stored_and_validated` e anexar ao rascunho. No editor, conferir o código de revisão, ordem, legendas e hash antes do TOTP. Consultar o estado pelo MCP e confirmar o vínculo com a fila nativa. Antes de qualquer execução real, verificar o contrato instalado com Windows 0.2.35 e os casos de objeto indisponível/substituído. A versão do executor não foi alterada.

Para rollback, fechar os gates, remover a RPC operacional usando `operation-native.teste.rollback.sql` e restaurar a função e grants do checkpoint anterior se necessário. Preservar 017, tickets, objetos e auditoria. Essa reversão não cancela lotes já registrados. Galerias promocionais, arte, integração de referências e publicação com público/push App permanecem pendentes.

## Álbuns e legendas na confirmação

Retomada em `262908cf`. A confirmação candidata aceita grupos contíguos de 2–4 imagens JPEG com um ticket por bloco e monta a prévia na ordem das imagens. O editor de Teste exige o gate de confirmação e `album_ready` para abrir a confirmação direta. O MCP orienta usar o mesmo UUID como `blockId` e `requestId` do ticket de cada foto, compatível com a convenção nativa de caminhos. O SQL exige fila com `album_items` e disponibilidade do publicador no diagnóstico nativo. A revisão usa `campaign_caption_attach_01432` para anexar a legenda à primeira ou à última foto, e preserva o bloco de mensagem separada. O hash da operação vincula composição de origem, projeção de legendas, ordem, hashes e versões dos objetos. O limite é de 1 MiB por JPEG e os limites de PDF e MP4 permanecem em 5 MiB.

Na confirmação unitária, recorrência ou substituição com álbum, a RPC compara a composição gravada na fila por destino e ocorrência com a prévia. Divergência reverte o registro e o consumo da confirmação. O fluxo de cronograma em lote revalida cada prévia filha e delega o registro da composição ao publicador nativo. O guia avançou para `2026-12-01.13`.

A fixture executa a Central e a função de legendas extraída da referência publicada `6c063de`. O diagnóstico e o ramo que grava `album_items` são adaptados na fixture, com o formato de itens consumido pelo executor existente. O ensaio cobre prontidão desligada, ordem, as três formas de legenda geral, divergência de composição na fila e substituição ou remoção de objeto após seu registro. Essa última simulação mostra que a fila continua apontando para o caminho mesmo após a versão mudar ou o objeto desaparecer. Na leitura do Windows existente, os itens do álbum são baixados pelo caminho. A versão aprovada continua sem uma vinculação comprovada entre a fila e o download. A proteção de publicação real depende de confirmar imutabilidade efetiva ou revalidação no fluxo nativo antes do envio. Nenhum executor foi modificado.

Após autorização específica para homologação, executar o preflight de originais e álbuns, conferir se o bloqueador de despacho da candidata 011 foi substituído no ambiente e comparar o publicador instalado com a fixture. Manter todos os gates desligados durante a instalação. Usar ambos os perfis MCP/editor e TOTP com tickets inteiramente sintéticos. Verificar prévia, recibo, composição gravada, elegibilidade do Windows 0.2.35 e o caso de mídia removida/substituída com lote pendente antes de autorizar qualquer disparo. Reverter pelo rollback já descrito, preservando os objetos e a auditoria.

Continuam pendentes ofertas e artes comerciais, galeria promocional, referências autorizadas no fluxo de confirmação e público, pop-up e push completos do App. Nenhum deploy, SQL remoto, gate ou disparo foi realizado.
