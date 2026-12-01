# NeoPep Connect AI — progresso

Branch de referência: `desenvolvimento/campanhas-plugin-ia-20261126`.
Base deste lote: `51c34f0`. Os incrementos anteriores estão registrados abaixo.
Ponto de corte: `docs/PONTO-DE-CORTE-20261126.md`. A publicação anterior de Teste pertence a outro ciclo.

| Etapa | Estado |
|---|---|
| 001 Auditoria | Parcialmente testado. Fonte nativa do Central localizada; parâmetros de leitura e escrita ainda em auditoria. |
| 002 Catálogo | Contexto disponível no PoC; lista e detalhe App/WhatsApp, agenda, estados e recorrência App testados com fixtures. |
| 003 Autenticação | Consentimento explícito, broker SQL, sessão NeoPep e OAuth PKCE implementados para Teste. Fixtures locais aprovadas. Homologação real pendente. |
| 004 Servidor | Worker Teste com entrada desativada e bundle validado em dry-run. Runtime e clientes reais ainda pendentes. |
| 005 Central administrativa | Consentimento, listagem e revogação pelo painel Teste exercitados em DOM simulado. Instalação prática pendente. |
| 006 Criação e edição | Preparação de criação e edição textual com revisão e preservação de campos testadas. Escrita pelas ferramentas permanece desativada. |
| 007 Criativos | Planejado |
| 008 Operações em massa | Planejado |
| 009 Destinatários | Planejado |
| 010 Agendamento e publicação | Planejado |
| 011 Gerenciamento | Planejado |
| 012 Documentação e CI | Geração determinística e workflow preparado. Ainda falta vincular mudanças semânticas nos contratos nativos à revisão obrigatória. |
| 013 Segurança e monitoração | Testes locais de RLS, armazenamento cifrado e rotação. Roteiro de diagnóstico e reversão pronto. Métricas e alertas reais pendentes. |
| 014 Homologação e instalação | Catálogo privado, ZIPs separados e verificação reprodutível em CI. Instalação real pendente por cliente, plano e dispositivo. |

## Incremento inicial

- Arquivo alterado: `vercel.json`. O deploy Git fica desativado para esta branch de desenvolvimento.
- Verificação: a configuração JSON é válida e mantém as regras das demais branches.
- Migrações e configuração externa: nenhuma.
- Próxima ação: versionar o subconjunto executável de leitura, testar o transporte MCP com dados sintéticos e bloquear por padrão o acesso a serviços reais até existir autorização por conexão.


## Incremento 002–004 — Catálogo e transporte

- Continuidade inicial confirmada no remoto em `9897f85`.
- Implementação em `integrations/campaign-mcp/src/`, configuração local em `integrations/campaign-mcp/wrangler.jsonc`, testes em `integrations/campaign-mcp/tests/` e documentação gerada em `docs/NEOPEP-CONNECT-AI-FERRAMENTAS.md`.
- O protótipo processa POST Streamable HTTP com JSON, possui limite de corpo e valida origem e versão. A entrada padrão nega todas as chamadas. As fixtures provam os controles de conta, escopo, validade, revogação e ambiente; não autenticam nenhuma conta real.
- Testes locais: `node --test integrations/campaign-mcp/tests/*.test.mjs` (3 aprovados) e `node integrations/campaign-mcp/src/generate-docs.mjs --check`.
- Referências Cloudflare/MCP: a tentativa de leitura direta pelo terminal recebeu HTTP 403. A compatibilidade de runtime, clientes e plano continua pendente.
- Migrações preparadas ou aplicadas: nenhuma. Configuração externa: nenhuma além dos pushes da branch.
- Próxima ação: revisar lista e detalhe do RPC em `release/campaign-central/20261125143000_campaign_central.sql`; implementar um contrato escopado que revalide vínculo e administração sem usar service_role. Homologar transporte com cliente oficial antes de adicionar escrita.

## Incremento 005 — Entrada administrativa

- Incremento de transporte confirmado no GitHub em `d51305b`.
- Arquivos: `dist/admin/admin-connect-ai.js`, `dist/admin/admin.js`, `dist/admin/index.html`, `dist/style.css`, `integrations/campaign-mcp/tests/admin.test.mjs` e workflow de contrato.
- O card independente fica acima dos seletores App e WhatsApp. A visão inicial abre em diálogo nativo e conserva os campos e a rota da Campanha. Mostra Cloudflare aguardando homologação e executores complementares planejados. Rotas próprias, gestão de conexões, métricas e histórico autenticado ainda pendentes.
- Leitura do SQL candidato: `list` usa proprietário e limite de 50 com offset. `get` verifica proprietário e agrega publicações e lotes, incluindo metadados de destino. Um adaptador de leitura precisa projetar apenas campos autorizados e impor limites antes de anunciá-lo. O emissor do SQL candidato é específico do Teste. Nenhuma variante de produção foi presumida.
- Verificações locais: `npm ci` com lockfile, 4 testes do Connect AI, checagem de sintaxe dos scripts administrativos e verificação do catálogo gerado. Ainda falta validar interação no navegador e nos temas reais.
- Migrações e configuração externa: nenhuma. Sem operações de campanha ou publicação.
- Próxima ação exata: implementar autorização escopada de Teste em incremento isolado. Validar identidade e revogação por conexão e demonstrar leitura nativa com projeção mínima. Só então ampliar a Central com estado real.

## Incremento de autorização e SDK

- Base remota confirmada: `4807a0e`. O commit desta entrada acrescenta `src/authorization.mjs`, dependências isoladas com lockfile e testes em `integrations/campaign-mcp`.
- Etapa 003 parcial. O verificador valida assinatura, emissor, recurso, validade e vínculo com conexão, conta, cliente e ambiente. A cada chamada consulta o estado atual e revalida o papel administrativo. Duas conexões da mesma conta são independentes. O emissor OAuth, a persistência durável e a ligação à sessão NeoPep continuam pendentes. A entrada padrão continua fechada.
- Etapa 004 parcial. O cliente do SDK oficial MCP 1.32.2 negociou protocolo e executou a ferramenta em transporte HTTP simulado. Isso não comprova o runtime Cloudflare, OAuth no cliente ou instalação nas plataformas.
- Testes locais: seis aprovados. Sem migrações, configuração externa ou deploy.
- Próxima ação: dar continuidade ao pacote portátil e implementar o adaptador de leitura com sessão NeoPep validada em Teste.

## Incremento de distribuição portátil

- Ponta anterior confirmada no GitHub: `7f9f566`. O commit desta entrada acrescenta o pacote em `integrations/campaign-mcp/plugin/`, o gerador `build-plugin.py` e a validação ZIP no workflow.
- OpenAI Developers confirmou o layout portátil `plugin.json` + `mcp.json` + `skills/`, com configuração OAuth por servidor e submissão remota por HTTPS. Os guias oficiais de Claude e Gemini descrevem a conexão por URL, sujeita à elegibilidade. Links e pré-requisitos no README do pacote.
- Gerar com `python3 integrations/campaign-mcp/build-plugin.py /tmp/neopep-connect-ai-0.1.0.zip`. Duas gerações locais foram idênticas, e `unzip -t` aprovou todos os arquivos. O pacote usa os ativos oficiais de `dist/assets`. A configuração candidata de Cloudflare continua em `integrations/campaign-mcp/wrangler.jsonc`, separada do ZIP.
- Etapa 014 parcial: empacotamento validado localmente. Endpoint HTTPS, OAuth, instalação concreta, descoberta, políticas e evidências para submissão ainda pendentes. Nenhum serviço provisionado, migração aplicada ou pacote submetido.
- Próxima ação: implementar o adaptador com credencial NeoPep individual e projeção de campos, depois testar as ferramentas reais com dados de Teste autorizados.

## Incremento de leitura nativa

- Pacote portátil confirmado no GitHub em `c2ba0c0`.
- `integrations/campaign-mcp/src/campaign-reader.mjs` implementa a projeção inicial de lista e detalhe WhatsApp via o RPC nativo de Teste. O adaptador usa somente a credencial de sessão do titular, consulta a identidade no Supabase antes do RPC, não permite redirecionamentos e omite destinos e recibos brutos.
- `tests/campaign-reader.test.mjs` valida com HTTP simulado a projeção, a rejeição de sessão de outra conta, outro ambiente e tentativa de publicação. Sete testes locais aprovados.
- Estado parcial da etapa 001: este contrato tem primeira página limitada. Filtros, paginação, canal App e estados da agenda exigem auditoria adicional. O adaptador ainda não está ligado ao catálogo do Worker. Nenhuma chamada real, migração ou configuração externa.
- Próxima ação exata: implementar o vínculo durável da conexão OAuth com uma sessão de usuário NeoPep e validar seu contrato com JWTs sintéticos. Depois habilitar apenas as leituras testadas. Manter escrita, agendamento e publicação indisponíveis até os respectivos testes e autorização.

## Registro de conexões e PKCE

- Base remota `383f8b4`. `release/connect-ai/001-connections.candidate.sql` prepara registro persistente de Teste, vinculado à sessão e ao proprietário. Expiração padrão de 30 dias. O RPC verifica emissor e ACL administrativa. A revogação do próprio registro continua possível após perda do papel.
- `src/pkce.mjs` valida S256, expiração, cliente, redirect e recurso. A comparação é um componente para a futura troca atômica de código. Emissão OAuth, consumo atômico, renovação e vínculo no Worker ainda pendentes.
- Testes locais de JWT, PKCE e isolamento em PGlite. Nenhuma migração nem configuração externa.
- Próximo: distribuição privada por catálogo local e ligação do registro ao fluxo OAuth.

## Catálogo privado

- Base confirmada no GitHub em `31e82d8`. O catálogo local GitHub em `.agents/plugins/marketplace.json` adota a estrutura oficial. O gerador agora separa manifestos, URLs e nomes de Teste e Produção, e materializa a árvore local quando solicitado.
- Ambos os ZIPs foram gerados e passaram em `unzip -t`. As URLs são candidatas. A documentação oficial confirma o mecanismo local de Desktop e Codex. Compatibilidade real da conta Plus em Desktop, Web e iPhone continua pendente de endpoint HTTPS autorizado e teste em cada cliente.
- Instalação, atualização, remoção e nova autorização estão no README do pacote. Submissão pública fora da entrega. Nenhum provisionamento, migração real ou publicação.

## Leitura MCP de Teste e ampliação do painel

- Catálogo privado confirmado no GitHub em `fe031c3`. O Worker pode anunciar lista e detalhe WhatsApp somente quando um adaptador explícito é fornecido em Teste, após a autorização de administrador e escopo. A entrada padrão segue fechada e Produção não anuncia essas operações.
- Arquivos: `src/worker.mjs`, `src/catalog.mjs`, manual gerado, teste do Worker e `dist/admin/admin-connect-ai.js`. A central apresenta seções de conexões, ferramentas, conhecimento, histórico e processamento, ainda sem dados operacionais.
- Validação local: dez testes aprovados, documentação gerada conferida. A sessão real, o canal App, filtros, paginação, agenda, recorrência, histórico real, renovação OAuth e escrita continuam pendentes.
- Próxima ação: implementar consumo transacional do código e rotação de refresh, com integração à sessão NeoPep e testes de reuso, antes de operar contra o Supabase Teste. Depois auditar o contrato App e ampliar os filtros. Nenhuma operação remota realizada.

## Critérios obrigatórios de clientes

- Preservado o commit remoto `e755827`, que define ChatGPT, Claude e Gemini como alvos obrigatórios e Codex como cliente adicional. A integração local foi reaplicada sobre ele sem force push.
- A matriz em `docs/NEOPEP-CONNECT-AI-COMPATIBILIDADE-CLIENTES.md` distingue instalação, OAuth, superfícies, plano e região. Todos compartilham transporte, catálogo e contratos por ambiente. Assertivas de disponibilidade real permanecem pendentes.
- Próxima ação: finalizar a transação do emissor OAuth em Teste, ligar o registro persistente e testar duas conexões independentes. Em paralelo, validar os contratos nativos do canal App e estender a leitura sem bloquear pelo resultado de um cliente.


## Emissão e troca OAuth

- Base remota confirmada em `83ba99f`. Arquivos: `src/oauth-issuer.mjs`, `src/worker.mjs`, `tests/oauth-issuer.test.mjs`, `release/connect-ai/002-oauth-grants.candidate.sql`.
- O PoC registra apenas hashes, serializa a troca por conexão, emite access token ES256 de cinco minutos e roda o refresh. Reuso de refresh válido invalida a conexão. Descoberta e endpoint de token são ligados apenas com configuração injetada. A entrada padrão continua fechada.
- 11 testes locais passaram, incluindo duas tentativas concorrentes pelo código no PGlite, troca com PKCE incorreto, verificação de assinatura, rotação, rejeição de reuso e ACL da função interna.
- Integração pendente: sessão Supabase real com consentimento protegido contra CSRF, autorização HTTP, JWKS público, armazenamento/renovação da sessão NeoPep, credencial de acesso ao banco do emissor e implantação autorizada. A resposta de autorização e o fluxo nos clientes ainda não estão homologados.
- Nenhuma migração aplicada ou infraestrutura alterada. Próximo: estender leitura nativa e validar separadamente os contratos App do ambiente Teste.


## Leitura dos dois canais e preparação de rascunho

- Base remota `c9fb992`. O adaptador projeta lista, detalhe, agenda resumida, histórico e, quando habilitada, recorrência App. Usa filtros e offset nativos, retorna cursor de continuação e distingue arquivo, problema, agenda, andamento, rascunho e estado desconhecido.
- App e recorrências continuam opt-in no runtime porque o SQL conhecido possui variante oficial de Produção e a sua disponibilidade no Teste precisa ser comprovada. Nenhum acesso remoto foi tentado. Os testes usam fixtures dos contratos candidatos.
- `src/draft-plan.mjs` prepara apenas os parâmetros nativos de criação para os dois canais, com UUID de idempotência e sem destino ou envio. Nenhuma mutação está anunciada.
- 13 testes locais aprovados e manual gerado. Próximo: gestão das conexões no painel e validação automatizada do catálogo privado. Sem alterações externas.


## Instalação privada no painel e verificação dos pacotes

- Preservado o commit concorrente `a8c84b1`, que traz `docs/NEOPEP-CONNECT-AI-INSTALACAO.md`. A leitura dos dois canais está confirmada no GitHub em `7a8fb57`.
- A seção **Instalar integração** oferece ChatGPT, Claude, Gemini e Codex, seleção de superfície e ambiente, links oficiais, cópia do endereço candidato e orientação de atualização. Sites é opcional para Web/iPhone. A versão instalada não é inferida. O download homologado e a verificação ficam desativados até revisão de pacote e endpoint.
- `integrations/campaign-mcp/verify-packages.py` compara duas gerações de cada ZIP, valida os arquivos, o catálogo, os ativos e a separação das URLs OAuth. Boa estrutura conferida contra os exemplos oficiais já registrados. A obtenção do JSON Schema oficial pelo terminal voltou HTTP 403, portanto não houve validação integral com o schema remoto.
- Testes locais de DOM e integridade dos pacotes aprovados. Nenhuma instalação, migração, infraestrutura ou emissão real.
- Próximo: ligar consentimento NeoPep ao emissor e à sessão do titular, expor JWKS apenas com chave pública, e homologar distribuição em cada cliente antes de habilitar download e verificação no painel.

## JWKS pública e edição textual candidata

- Preservado o gate remoto `e387062` para Plus e clientes. O painel de instalação foi confirmado antes disso em `e451bb2`.
- O emissor só retorna JWKS quando configurado com uma chave pública P-256 e projeta exclusivamente campos públicos. O teste confirma que um campo privado fornecido por engano não aparece na resposta.
- A edição candidata prepara o envelope de revisão, IDs e blocos de texto. Nenhuma ação de escrita é anunciada ou chamou o RPC. Antes de habilitar, carregar o rascunho autorizado e preservar seus demais campos, aplicar os validadores nativos e testar conflitos de revisão.
- 14 testes locais aprovados. Sem alterações externas. Próximo: concluir autorização e consentimento HTTP, broker NeoPep e autorização real do primeiro leitura, seguindo o gate Plus.


## Incremento da primeira integração privada de Teste

- Base remota `51c34f0`. `08b7410` integra servidor, sessão NeoPep e consentimento HTTP. `c23546c` adiciona a confirmação explícita no painel, gestão das conexões e preservação de campos de rascunho.
- Entrada em `integrations/campaign-mcp/src/staging-entry.mjs` e `wrangler.staging.jsonc`. O broker em `src/session-broker.mjs` usa Hyperdrive e a migração candidata `003-session-broker`. A sessão NeoPep é verificada no projeto Teste. O acesso guardado é cifrado e expira com o token de acesso original. A rotação MCP revalida essa sessão. Novos consentimentos removem sessões expiradas ou revogadas.
- SQL 001–003 testado em PGlite com papel restrito, prova de uso único, leitura cifrada isolada por proprietário e revogação. Composição OAuth até a leitura MCP exercitada com upstream simulado. A suíte da integração reúne 16 testes. Build local, check, catálogo e reprodução dos ZIPs também passaram. Wrangler empacotou o Worker com as duas flags em zero em modo dry-run.
- Nenhuma migração aplicada ou configuração externa alterada. Os pushes servem para continuidade do desenvolvimento privado. Não houve instalação em Plus, Claude, Gemini, Codex ou Sites.
- Rascunhos: o contrato textual preserva título, mídia, destinatários, agenda e configurações, a partir da revisão nativa. A ferramenta ainda não executa gravações. Etapas independentes de mídia, operações em massa, agendamento e métricas reais continuam pendentes.
- Próxima ação exata: revisar a [implantação de Teste](NEOPEP-CONNECT-AI-IMPLANTACAO-TESTE.md), identificar um cliente com callback HTTPS registrável, validar os privilégios efetivos do login do broker e solicitar autorização para preparar os recursos privados de Teste. Executar o roteiro antes de ampliar escopo ou clientes.

### Verificação final do incremento

- `8569d0b` acrescenta broker, migração 003 e reversão. `8ccc5d3` registra os limites dos clientes e ajusta a verificação da versão do SDK no painel.
- Suíte do aplicativo: 544 de 545 testes passaram. A falha de badges no tema escuro foi reproduzida isoladamente com os arquivos originais de `51c34f0`. O teste focal adicional confirma CSP exclusiva do painel Teste e inserção única da política de referrer em builds repetidos.
- O dry-run do Wrangler 4.54.0 gerou o bundle com as duas flags em zero. A documentação oficial de Sites exige que o proprietário publique o Site para criar o plugin e limita compartilhamento direto em contas pessoais. O ensaio individual com Web e iPhone ainda depende de autorização para uma publicação privada e de elegibilidade da conta.

## Candidatas para Produção e Teste

- Base reconciliada com o remoto em `11cb8fc`, incluindo o registro do deploy anterior de Teste. Produção publicada em `a315404` e Teste em `fe8ecb2` são as bases de comparação.
- Configuração imutável compartilhada do Worker e entradas separadas. O broker confere o identificador gravado pela migração 001 antes de usar o banco. Migração 001 separada por ambiente e migrações 002/003 compartilhadas. Consentimento e gestão no painel usam apenas o MCP pareado com a origem e o Supabase da página.
- Instalação privada prioriza cadastro MCP direto no ChatGPT Windows. Ícone PNG oficial de 96 × 96, 2.140 bytes, disponível no painel. O ensaio real depende de callback HTTPS aprovado e cliente elegível.
- Próximo passo: reconciliar o pacote visual sobre a base publicada de Teste, conferir os dois bundles e registrar a ordem de ativação. Nenhuma implantação ou migração remota executada.

### Regressão e reconciliação de frontend

- `cc4de1c` introduz as entradas isoladas, os SQL candidatos e o ícone. Os dois bundles foram empacotados localmente pelo Wrangler 4.54.0, com as flags de integração e leitura App em zero. Os 19 testes do pacote cobrem consentimento e leitura nas duas configurações, host incorreto, projeto associado ao broker, RLS, revogação e revisão de rascunhos. Os ZIPs de instalação foram verificados como reproduzíveis.
- O patch `release/connect-ai/frontend-teste-fe8ecb2.patch` resolve os três conflitos de frontend preservando o código da base publicada de Teste. `git apply --check --binary`, build e check passaram. O teste PWA da revisão `fe8ecb2` espera sufixo de cache `pwa-v67-agenda` e recebe `pwa-v67-agenda-loja-ofertas-2`; a falha ocorre também no checkout original. Os testes focados de PWA e SDK na branch de desenvolvimento passaram.
- Rascunhos: revisão local em lote de até 20 edições textuais. A preparação reaproveita o contrato individual, detecta duplicação de publicação e chave de requisição e identifica rejeições por item. O MCP continua em leitura. Mídia, execução de operações em massa, destinatários, agendamento, publicação e métricas reais continuam em desenvolvimento.
- Próxima ação: confirmar gates de plano/custo, recuperação, privilégios efetivos e cliente OAuth registrado. Solicitar autorização específica para Produção, comprovar a leitura no Windows com conta elegível e confirmar saúde oficial antes de promover Teste. Web, iPhone, Sites, Claude, Gemini e Codex mantêm ensaios separados.

## Continuidade de 27/11/2026 — após homologação Desktop

Decisão do proprietário: deixar Nuvem, ChatGPT Web/iOS e Codex Nuvem pendentes. ZIP Desktop 1.0.5 e servidor publicado permanecem intactos. Último deploy da área Desktop/Nuvem no Vercel confirmado READY.

- **Conciliação**: 11 recibos na campanha visível e 3 em campanha excluída; diferença para os 14 registros gerais explicada.
- **Leitura App**: app_list, app_get e app_repeat_list verificados em Produção; uma campanha e uma publicação, zero séries e zero batches. Código candidato diferencia exibição App de envio WhatsApp. A flag de leitura App não foi ativada em produção.
- **Etapa 006**: no ambiente Teste, ensaio transacional com role authenticated, identidade administrativa de fixture, duas campanhas sintéticas e duas publicações por canal. Replay de request_id não duplicou; revisões 1→2 e conflito de revisão verificados; nenhum batch. Rollback integral. Candidato draft-writer.mjs restrito ao Teste, desativado por padrão e requer campaigns:drafts além de campaigns:read; o novo escopo ainda não é emitido. Não está registrado no MCP ativo. Lotes preliminares até 20; replays de edição retornam conflito quando revisão mudou, sem duplicação. Faltam consentimento granular, testes de isolamento e idempotência ponta a ponta e auditoria.
- **Etapas 007/009**: candidato get_publication_content/list_authorized_assets/list_destinations, sem URLs privadas, JIDs, dados de membros nem envio. Catálogos nativos consultados em Teste: 2 documentos e 0 grupos no momento do ensaio. Marcador deleted_at em app_get/get adicionado em migração candidata e testado em transação revertida. Não aplicar em produção sem homologação. Upload de mídia, vinculação e seleção de destino ainda não implementados.
- **Etapa 012**: catálogo candidato versionado preview.2 e manual determinístico regenerado; regras editoriais ampliadas; CI ainda deve concluir a suíte completa. Corrigido teste administrativo obsoleto após deploy do painel.
- **Etapa 013**: Cloudflare já registra telemetria HTTP. Trilhas de ações por conexão, quotas, custos e alertas próprios pendentes.
- **Validação focal**: 3 testes simulados do adaptador de rascunho e 6 do leitor passaram; teste SQL transacional validou 4 publicações; segundo ensaio confirmou marcador nos dois canais. Nenhuma publicação, envio, agendamento, alteração persistente do banco ou nova implantação executada neste ciclo.
- **Próxima ordem**: integrar emissão/consentimento explícito campaigns:drafts e homologar escrita apenas em Teste; homologar leitura editorial e catálogos e ativar App mediante release autorizado; preparar mídia privada, jobs persistentes e aprovação verificável. Não habilitar agendamento/publicação nem alterações destrutivas antes dos gates 010/011. Nuvem/ChatGPT fora do ciclo.

## Continuidade em lote — 27/11/2026
Autorização do proprietário para avançar nas tarefas independentes sem confirmação por etapa; passar as delicadas e registrar bloqueios. Nuvem e ChatGPT continuam adiados.
- 2994880 / b665b8c: escopo drafts opt-in exclusivo de Teste; consentimento distincto, tokens emitidos conforme escopo registrado, read-only antigo preservado, três operações de rascunho candidatas anunciadas somente a conexões habilitadas. 007 ensaiada junto das 001–003 em transação revertida no Supabase Teste. Seis testes do catálogo/handler passaram; CI completo do commit b665b8c retornou success.
- O Supabase Teste não tem tabelas Connect AI persistentes e a Cloudflare só tem o Worker de produção. Infraestrutura Teste isolada, login broker, configuração de cliente e bundle frontend continuam bloqueios de implantação; não reutilizar credenciais de Produção. A flag de escrita permanece zero. Nenhum deploy neste ciclo.
- 5c406a0: planejamento de mídia privada JPEG até 1 MiB, PDF/MP4 até 5 MiB; rejeição de URL arbitrária, tamanho e assinatura básica dos bytes, vinculação de proprietário/conexão/publicação/bloco/revisão; ainda exige parser/reencode seguro, ticket persistente e upload real. Planejamento de 60 rascunhos em chunks 6; 3 testes focalizados aprovados.
- 96a96c8: migração candidata 008, fila persistente de identificadores e resultados, leases, idempotência de criação de job, bloqueio de replay de resultado e registro mínimo de auditoria. Ensaio de 60 itens aprovado no Supabase Teste com rollback; leases expirados viram incertos sem retry automático. Ainda falta integrar runner e reconciliação, payload/digest e retenção.
- Manual regenerado com ferramentas candidatas e escopos. Painel candidato diferencia permissão de leitura e rascunhos. Nenhum novo pacote Desktop, alteração de Produção, envio, agendamento ou custo novo.
- Próximos gates: montar infraestrutura Teste sem novos custos não autorizados; compilar frontend de Teste sobre base correta; validar OAuth real com consentimento e isolamento, incluindo tentativas concorrentes de alterações/revogação; completar upload, job runner e confirmação verificável antes de publicação. Não ativar nenhuma ação externa automática.

## Continuidade 27/11/2026 — mídias 5 MiB e legendas
Pedido do proprietário: imagem até 5 MB, legenda opcional em imagem/vídeo/documento, texto separado, negrito. Produção primeiro, Teste junto. Nuvem e ChatGPT adiados.
- Editor publicado: Produção 7943d3c (Vercel dpl_4ZT5G36BgoNrWK6GvV4uDcfekcvN READY); Teste d4d9e35 (Vercel dpl_6Ny6vhGy16RXKXW2rjFxkEpXGByv READY), sobre bases independentes. Sem alterações de fila. Conversão legenda/texto separado cria bloco textual real e preserva marcas. Código integrado à branch de desenvolvimento.
- Storage privado já 5 MiB em ambos. Executor Produção 0.2.15 ainda limita imagem a 1 MiB. Candidato 0.2.16 (confirmar versão antes de liberar): C#, bridge, provider, IPC e media-plan 5 MiB; capability image5_v1, validação de conexão antes de envio e timeout maior; editor candidato adapta compressão ao max_image_bytes e mantém 1 MiB na ausência de capability.
- 009-image5.candidate.sql: flag false, limites por versão/capability e checagem no claim/start. Candidata, NÃO aplicada; revisar integralmente em ambos ambientes, validar rollback e assinaturas. App popup 5 MiB independente ainda pendente. src/cloud.js alterado, bundle dist/cloud.js precisa ser regenerado por build oficial. Não ativar 5 MiB antes do instalador assinado e compatibilidade confirmada.
- prepareMediaCaptionEdit é planejador candidato, sem operação registrada no MCP ativo; integrar a revisão protegida e tool schema antes de homologar.
- Próximo pacote Codex: compilar Windows, testes de bridge 5 MiB e 5 MiB+1, legenda marcada, sem legenda e texto separado, PDF/MP4; revisar gates de ambos ambientes e migração; atualizar editor e bundle; rodar CI completa e testes de navegador; preparar releases Produção e Teste em bases próprias, sem alterar pagamentos/autenticação/IA existentes. Não enviar mensagens reais automaticamente nem contratar recursos adicionais.

## Manual universal e consulta prévia obrigatória (candidato)
Fonte única em publication-guide.mjs, ferramenta get_publication_guide, instruções no initialize, versão obrigatória nas ferramentas candidatas de escrita. O servidor rejeita versão antiga/ausente antes de chamar adaptador. Isso não comprova leitura semântica nem autorização de envio; validações e consentimento continuam independentes. ChatGPT/Codex, Claude e Gemini usam o mesmo contrato; nenhum novo cliente OAuth habilitado, ZIP Desktop e produção ativos preservados. Atualizar guia e catálogo em toda mudança relevante do editor. Próximo gate: testar host real Claude e Gemini quando elegível, antes de ativar escrita.

Comprovante temporário assinado implementado: a consulta retorna guide_receipt às conexões de escrita de Teste. O handler rejeita comprovante ausente, vencido ou pertencente a outra conexão. Sem mecanismo configurado, as ferramentas de escrita não aparecem. Não prova compreensão do modelo; prova recuperação do manual. Não implantado.

## Candidata Windows 0.2.16 e qualidade de mídia

- Ponta remota reconciliada em `c516cb7`, descendente de `ad932d5`. Editor mantém os bytes e a resolução de JPEG válido dentro do limite negociado. Sem capability, segue o limite anterior de 1 MiB. Bundle do SDK web regenerado.
- A edição candidata de rascunho no MCP aceita alterar legenda, remover legenda ou inserir texto separado em bloco de imagem, vídeo ou documento já existente no WhatsApp. Reusa ACL, escopo de rascunhos, comprovante do manual, revisão e RPC existentes. Validação com marcas, emojis e quebra de linha; sem execução de envio.
- Pipeline Windows da branch compila candidata 0.2.16 sem distribuição. Authenticode, teste de instalação no Windows e assinatura da atualização são gates independentes.
- A migração 009 passa a ser atômica. As assinaturas e os pontos de substituição de texto precisam ser confrontados com os RPCs reais antes de aplicar. A versão histórica de Teste não contém todos os marcadores da variante de originais. A migração continua candidata com flag falsa. Não ampliar o limite do App nem promover antes da homologação da capacidade no Windows.
- Resultados locais: 33 testes MCP, 21 testes Windows/bridge e nove testes focados de frontend. Os executores de teste usam fixtures e não enviam mensagens reais. Pacote Desktop 1.0.5 preservado.
- `16a1cbb` foi enviado ao remoto. A regressão SQL em PGlite com funções sintéticas validou flag desligada, 5 MiB exatos, 5 MiB + 1, metadado inválido, capacidade ausente, executor legado e heartbeat expirado. Esse ensaio não comprova a forma das funções instaladas. Nenhuma migração remota executada.
- Suíte web final: 568/569, com a falha preexistente de badges no tema escuro. Build e check passaram. CI Windows configurado no commit `16a1cbb`, mas a API Actions respondeu 403 nesta sessão e não houve confirmação de compilação/assinatura. Nenhuma publicação foi feita. O primeiro gate de release continua sendo binário homologado e conferência das definições SQL instaladas, seguido de Produção e verificação antes de Teste.

## Consolidação da camada criativa e validação Windows — 27/11/2026
- Integradas as duas revisões da branch especialistas-criativos (313c0e3) sem sobrescrever o trabalho Codex (dea55b1). 20 referências externas, 9 métodos próprios, skill candidata e manual central 2026-11-27.3. GPTs externos não são invocados e métodos privados não foram extraídos.
- GitHub Actions 45993241414: compilação Windows 0.2.16 aprovada no commit 16a1cbb, manifesto validado; workflow sem release nem artefato de instalador disponível. Assinatura, instalação real e homologação continuam pendentes. CI MCP 45993562289 aprovado no dea55b1.
- Nenhum deploy ou alteração de banco neste ciclo. Manter limite efetivo de 1 MiB até release assinada, verificação das RPCs reais e executor homologado. Nuvem/ChatGPT Web/iOS adiados; Claude/Gemini ainda não homologados. Próximo: disponibilizar artefato candidato privado de CI e testar instalação/assinatura, revisar badges do tema escuro e preparar infraestrutura de Teste isolada.

## Continuidade após 4276b86

- [Matriz consolidada](NEOPEP-CONNECT-AI-MATRIZ.md) cobre as 20 prioridades e as próximas ações.
- A candidata 008 agora serializa operações por lote, bloqueia uma segunda janela enquanto existem leases ativos e retorna estado de cada item. Pausa e cancelamento impedem novas concessões. Leases expirados viram incertos e não são repetidos. Cancelamento preserva rascunhos salvos e permite registrar o resultado de operações em andamento. PGlite confirmou comportamento com 60 itens, replay de criação e isolamento por papel e proprietário. O executor e o painel ainda precisam ser conectados ao broker após teste de autorização.
- O preflight de leitura da 009 encontrou os cinco marcadores esperados nos dois bancos, com duas ocorrências do limite JPEG, uma do limite de referência, uma da flag retornada e uma em cada condição de claim/start. Os hashes dos RPCs diferem entre os ambientes, ambos usam SECURITY DEFINER e search_path fixo. Nenhuma função ou flag foi alterada remotamente. A distribuição assinada da candidata Windows ainda é pré-requisito para habilitar 5 MiB.
- Inventário real de Teste: sem tabela de ambiente, fila ou RPC de conexões. Cloudflare retornou somente o Worker Connect AI de Produção. O caminho cifrado e isolado de secrets e login do broker de Teste segue pendente.
- Build e check passaram. Web 569/569, MCP 36/36, contratos Windows e bridge 21/21, geradores e pacotes reproduzíveis aprovados. A compilação Windows anterior foi informada no run 45993241414. Nenhum instalador assinado ou implantação foi produzido neste ciclo.

## Álbum nativo WhatsApp — incremento de transporte

Baileys rc14 confirmado no pacote npm. Implementados pai, associações dos filhos e recibos conhecidos, com interrupção em falha e bloqueio de repetição por ID na sessão do bridge. Máximo de quatro JPEGs, 5 MiB por item e 10 MiB por álbum. O ponto de entrada Windows não habilita o comando. Testes Windows/bridge/provider 26/26, sem rede WhatsApp. [Contrato e gates pendentes](../release/connect-ai/010-whatsapp-album-contract.md). Não houve ativação ou deploy.

## Seleção múltipla no editor nativo

O seletor de fotos existente do WhatsApp importa até quatro imagens de uma vez como mensagens individuais, na ordem selecionada. Mantém os mesmos controles de legenda, ordenação e remoção dos blocos existentes. Uma foto continua pelo fluxo anterior. A conversão termina antes de gravar o conjunto no IndexedDB em uma única transação; falha de conversão não cria rascunho parcial. O guia 2026-11-27.5 e o painel gerado registram a capacidade efetiva. O bridge normaliza o UUID para bloquear replay na mesma sessão inclusive com maiúsculas.

O álbum agrupado ainda depende do bloco compartilhado, validação do Supabase, fila e recibos persistentes, executor Windows e integração MCP. O protótipo de transporte continua desligado. Nenhum envio, migração ou deploy executado.
- Incremento `cb5a368` enviado ao GitHub. Build e check passaram, com 570/570 testes web, 36/36 MCP e 26/26 contratos Windows/bridge/provider. Geradores conferidos. Sem homologação física no WhatsApp.

## Prévia agrupada no seletor nativo

Base remota confirmada em `1c86ead`. O seletor WhatsApp oferece mensagens individuais (padrão) ou prévia local agrupada. Agrupa blocos JPEG existentes pelo mesmo `album_id`, mantendo ID, ordem, texto e mídia local de cada item. Edição de legenda, remoção, ordenação interna e ampliação reutilizam o fluxo de imagem. A separação explícita remove o agrupamento. Ao separar uma legenda, o texto independente entra depois do álbum. Limites locais de duas a quatro imagens na seleção, até o limite JPEG negociado por item e 10 MiB no total. A versão do guia e da base gerada passa a 2026-11-27.6.

O marcador local ainda não é um contrato de publicação. O editor bloqueia registro remoto, agendamento e despacho enquanto o rascunho contém agrupamento. A fila, a validação SQL, o executor `album_v1`, os recibos persistentes e as ferramentas MCP continuam pendentes; o bridge permanece desligado. Nenhuma migração, publicação ou envio real realizado.
- `eb842b0` enviado ao GitHub. Build, check e geradores passaram. Suítes: 571/571 web, 36/36 MCP e 26/26 Windows/bridge/provider. Inclui teste focal de agrupamento e limite total. Não houve validação visual em dispositivo físico.

## Álbum em versões nativas de rascunho

Base `29a9bac` conferida. A candidata 011 mantém os blocos de imagem, IDs e `album_id` na tabela de versões existente. A revisão nativa conserva a ordem na matriz JSON. A validação confere JPEG privado e pertencente ao titular, caminho vinculado ao ID de imagem, 2–4 imagens consecutivas e distintas e limites de legenda e tamanho. O limite remoto conservador é 1 MiB por imagem até existir negociação homologada no servidor. O editor consulta a capacidade de persistência antes de permitir o upload e o registro. Preserva a prévia local se o servidor ainda estiver na versão anterior.

Os dois bancos têm o mesmo hash de corpo da RPC de edição, a lista de campos esperada e as duas tabelas de lotes com a coluna de revisão. Consultas remotas foram só de metadados. O patch candidato exige o hash e marcadores exatos, preserva a autorização nativa e instala bloqueio de inserção nas duas filas se a revisão contiver álbum. Nenhuma migração remota aplicada; nenhum recurso foi ativado.

Leitura MCP preserva a ordem e o `album_id` sem expor caminhos. A edição `albumEdit` aceita uma permutação completa dos IDs existentes e legendas, com a autorização e o controle de revisão já existentes. Uma legenda convertida em texto separado fica depois do grupo. Guia e base gerada atualizados para 2026-11-27.7.

O ensaio PGlite usa RPC e objetos de Storage fictícios. Ele cobre quatro imagens, duas revisões manuais, consulta e revisão via adaptadores MCP, titularidade, contiguidade e recusa das filas, além de publicação individual legada. Ainda faltam criação MCP com mídia autorizada, lote, suporte ao álbum na fila, recibos duráveis, Windows, agendamento simulado e falha parcial através dessas camadas. Sem homologação ou deploy.
- `84a1381` enviado ao GitHub. Build, check, geradores, web 571/571, MCP 37/37 e Windows/bridge/provider 26/26 aprovados localmente. O teste integrado termina no bloqueio do agendamento; não executa a entrega ou a recuperação de recibos. Nenhum deploy.

## Executor Windows e recibos de álbum

Base remota `583c850` preservada. Candidato C# ligado ao bridge `send_album`, com capability independente em claim/start e transporte bloqueado na build. A migração 012 registra o pai e filhos conhecidos na mesma linha da tentativa nativa, usando o finish autenticado e com fence. O estado aceito exige todos os recibos. Dados parciais permanecem incertos. Teste PGlite liga Baileys simulado com falha parcial ao finish e confirma que tentativa encerrada ou com lease vencido não volta ao claim. Usa uma linha pré-semeada, sem passar pelo agendamento nativo.

Faltam criação da unidade de fila, validação de capability e lease no servidor, ensaio agendado com a resolução real de destinos, compilação física Windows, criação MCP e lotes 30/60. Nenhuma migração, publicação, execução de envio real ou ativação desta capacidade.
- `add_publications` aceita blocos consecutivos de álbum a partir de IDs de JPEGs já armazenados. Caminhos são derivados do titular autenticado, com validação adicional da candidata 011 no Storage. Não há transferência de novos criativos. Guia e base gerada passam a 2026-11-27.8. Testes focais ligam criação e edição do rascunho em uma fixture, e transporte/recibos em outra. O teste obrigatório de ponta a ponta continua pendente.
- `edd9b56` enviado ao GitHub. Build e check aprovados, web 571/571, MCP 38/38, Windows/bridge/provider 27/27, pacotes e geradores verificados. Os testes C# desta sessão são verificações de contrato de fonte; a compilação do candidato pós-álbum e sua assinatura não foram confirmadas.

## Identificação WhatsApp e preflight Connect AI de Teste

Base remota `1fc70fc` incorporada. A candidata 013 atualiza nome e número separadamente no registro atual, com prova de dispositivo, titularidade e vínculo com a mesma conta. A operação não toca grupos, revisão, data de sincronização ou estado. O Windows reporta após o evento account e após o primeiro vínculo. Quando detecta mudança de número, revoga a referência anterior e usa nova conexão sem grupos herdados. O número fica no cofre DPAPI existente no Windows para comparar reconexões; a consulta web usa RPC separada com ACL administrativa, sem acrescentar dados ao catálogo MCP. A interface exibe um cabeçalho por conexão acima dos respectivos grupos. Sem endpoint novo, mantém o rótulo legado.

Em leitura remota, o Supabase Teste não tem tabela de ambiente nem lote Connect AI. No Cloudflare só foram localizados Worker e Hyperdrive de Produção. O bundle Teste foi empacotado com Wrangler 4.54.0 em dry-run e as três flags desativadas. Faltam migrações específicas, login restrito, Hyperdrive independente, secrets OAuth, domínio e homologação. Nenhuma credencial de Produção reutilizada. O contrato de álbuns permanece fechado para envio.

Testes focados cobrem prova de dispositivo, recusa de conta comum, agrupamento de duas linhas sem repetir telefone e manutenção da revisão e seleção. Nenhuma migração remota, distribuição Windows, publicação ou envio realizado. O fluxo completo de rascunhos, mídia, lotes e base de conhecimento persistente continua pendente.

## Continuidade após interrupção do Codex — 27/11/2026
- HEAD recebido 06b3eb8: implementação da identidade WhatsApp. CI MCP 46003505374 e Windows 46003505327 aprovados. Assinatura e instalação não confirmadas. SQL 013 ensaiado em Produção e Teste em transações revertidas; anon sem EXECUTE e authenticated sem SELECT direto na tabela. Não aplicado.
- Supabase Teste qnuluspqfazdppciermw: instaladas, via apply_migration, connect_ai_test_readonly_foundation (001–003) e connect_ai_test_draft_jobs_disabled (007–008 e 014). O gate 014 exige drafts_enabled para registro de escopo de rascunhos e operações de lotes; default false. Nenhuma mudança persistente em Produção.
- Verificação posterior: oito tabelas protegidas por RLS, zero conexões, sessões de ensaio revertidas, zero jobs, itens ou auditorias. Broker NOLOGIN, sem SELECT em campanhas/auth.users; authenticated sem leitura direta de conexões/jobs e anon sem acesso aos RPCs avaliados. Teste autenticado de list/register read/revoke aprovado com rollback. Ensaio de 60 itens verificou uma lease por lote, idempotência, pausa, retomada, cancelamento, resultado incerto e preservação de item salvo. Teste de gate false recusou register_drafts. Ações sintéticas revertidas.
- Advisors retornou INFO de tabelas com RLS sem policy (acesso direto negado por design) e WARN de RPC SECURITY DEFINER executável por authenticated (necessário à função de conexões com ACL/issuer/owner). Revisar antes da ativação, não remover controles. Nenhuma alegação de auditoria global aprovada.
- Inventário Cloudflare ainda mostra apenas Worker/Hyperdrive Produção. Próximo: confirmar backup recuperável/quotas, criar login exclusivo Teste e provisionar Worker/Hyperdrive e secrets independentemente; manter NEO_CONNECT_AI_ENABLED, NEO_CONNECT_AI_READ_APP, NEO_CONNECT_AI_DRAFTS e drafts_enabled desligados até seus gates. Nenhum deploy Vercel/Worker ou envio neste ciclo. Não reutilizar credenciais. Nuvem/Web/iOS continuam adiados.

## Continuidade — intertravamento Worker/banco
- Supabase Teste ACTIVE_HEALTHY. Inventário Cloudflare: um Worker e um Hyperdrive de Produção. Limites oficiais Hyperdrive incluem 10 configurações no Free e 100.000 consultas/dia; sem contratação nova nesta rodada. Backup recuperável e provisionamento seguro de credencial ainda não confirmados. Não criar login nem reaproveitar segredo de Produção.
- Worker candidato consulta drafts_enabled no broker antes de anunciar escopo e ferramentas; revalida antes de chamar o writer; broker reduz escopos ao desligar gate. Produção continua somente leitura. Teste cobre flags desligadas, ligadas, valor não booleano e falha do broker. O gate não cancela transação já iniciada nem substitui autorização e revisão nativas. Nenhum deploy.

## Publicação incremental da base de conhecimento — 27/11/2026
- CI 46004554506 do commit 7ed41f1: success (intertravamento de escrita Worker/banco). Sem deploy do Worker.
- Produção: commit 3164ccc09cca6385867f44fb7d616dc1faac097d na branch desenvolvimento/campanhas-legendas-producao-20261127; deployment dpl_3LbnYh2id5QL1MmpqkncS9GJBUqp READY com alias app.neopep.com.br. Alterados apenas painel, snapshot e index; OAuth e ZIP 1.0.5 preservados. Rollback anterior dpl_4ZT5G36BgoNrWK6GvV4uDcfekcvN.
- Teste: commit 9f236f0910eb54ce82485f8c26ea2cc84ac39b6f na branch desenvolvimento/loja-ofertas-etiquetas-teste-20261126; deployment dpl_BmEi6SBW7imZXCo3XCMnEf95sFB8 READY com alias teste.app.neopep.com.br. Painel somente consulta sobre base própria; sem OAuth, gestão de conexões ou escrita. Rollback anterior dpl_6Ny6vhGy16RXKXW2rjFxkEpXGByv.
- Ambos servem HTTP 200 no /admin/, snapshot 2026-11-27.8 e script do painel; snapshot contém 9 métodos e 20 referências, sem recibos ou capacidades de runtime. Ordem Produção → verificação de assets → Teste cumprida; homologação interativa com sessão admin ainda pendente. O manual publicado é referência candidata, não catálogo MCP ativo. Nenhuma publicação de campanha, alteração de banco ou contratação nova nesta rodada.
- Hyperdrive/Worker Teste ainda pendentes de backup verificável e provisionamento seguro de credenciais isoladas. Não substituir por segredo de Produção. Base de conhecimento editável, upload e executor de lotes permanecem pendentes.

## Lotes retomáveis — integração candidata 015
Persistência imutável de conteúdo de cada publicação em tabela privada existente, criação/claim com payload, e runner interno que chama exclusivamente add_publications do gravador nativo, em blocos de até seis, com revalidação de acesso, pausa e estado. Resultado não confirmado é incerto e não reexecutado automaticamente. Sem nova ferramenta pública, sem migração aplicada, sem execução real; faltam adapter broker/runtime, teste SQL integrado, painel, homologação de acesso e ativação. Os testes JS usam broker simulado. Nenhum envio ou agendamento.

### Verificação e instalação 015 — Teste
CI 46006069555 aprovado. Ensaio transacional de 60 payloads no Supabase Teste: idempotência, rejeição de conteúdo alterado, claim de seis itens, recuperação do conteúdo correto após expiração, bloqueio do gate e ausência de acesso direto avaliados. Aplicada migração connect_ai_test_job_payload_disabled. Após aplicação: drafts_enabled=false, zero conexões, zero jobs/itens, broker NOLOGIN, anon sem EXECUTE do claim. Sem mudanças em Produção. Adaptador privado de jobs adicionado ao broker candidato: operações create/claim/control/result com RPCs parametrizadas, verificação da sessão, titularidade, escopos e flags; NEO_CONNECT_AI_JOBS=0 por padrão. Ainda não registrado no catálogo MCP, sem deploy, sem integração ativa do runner ao handler. Próximos: submissão em partes respeitando limite MCP, runner/runtime, painel, credenciais isoladas e homologação.

## Continuidade: lotes 016 e transferência de criativos 017
CI 46006711983 aprovado, migração connect_ai_test_job_assembly_disabled instalada em Teste, ensaio 60 itens em 10 partes com rollback. Após instalação: drafts_enabled=false, zero montagens/jobs/conexões, broker NOLOGIN. Ferramentas de lote candidatas integradas ao handler; sem deploy.
Transferência candidata: ticket privado vinculado a conexão, campanha, publicação, bloco e revisão; 24h, lease de uso único, limite inicial JPEG 1 MiB, PDF/MP4 5 MiB somente WhatsApp. Adaptador REST usa sessão admin e bucket nativo privado, sem upsert/redirect, confirma tamanho e SHA-256 por leitura autenticada; falhas incertas não repetem. Resolução de ticket prepara blocos nativos antes de salvar novo rascunho, inclusive álbum candidato. Validador integral de formato é obrigatório e ainda não conectado ao runtime; testes com fixture não comprovam decodificação de arquivos. Sem rota pública/MCP ativa, sem alterações no editor ou Storage. Migração 017 candidata; revisar e testar banco antes de aplicar. Faltam validador real, autorização de transporte, integração com gravador nativo e catálogo, interface de transferência alternativa, homologação com arquivos reais. Nenhum envio, deploy ou contratação.

### Instalação 017 e vínculo interno de mídia
CI 46008013022 aprovado. Migração connect_ai_test_media_tickets_disabled instalada exclusivamente no Supabase Teste, após ensaio transacional (idempotência, isolamento de conexão, limite JPEG, objeto ausente, resultado incerto, gate e ACL). Verificação posterior: zero tickets/conexões, drafts_enabled=false, broker NOLOGIN, anon sem EXECUTE. Sem upload real. Adaptador privado media/ticket com flag NEO_CONNECT_AI_MEDIA=0 e gravador nativo opcional resolveMedia adicionados; não expostos no catálogo ou runtime externo. Faltam validador integral, transporte autorizado no cliente, registro de ferramentas/capacidade, integração dos lotes com tickets, edição de mídia em rascunhos existentes e homologação real. Produção preservada.


## Checkpoint de retorno após correções WhatsApp — 27/11/2026 20:30 BRT

### Operação Windows e campanhas
- Versão aprovada e instalada 0.2.27, fonte exata `8fef2ceb469cb7966f2e27c257dcfe701c9e2056` (branch desenvolvimento/connect-protocolo-027), CI privado 46081898663 success, artefato 15236819517, aprovação 20:24:10. Supabase Produção e Teste com migração connect_0_2_27_protocol_native_video aplicada e verificada; ambos clientes heartbeat 20:30, sessão WhatsApp Produção pronta. Teste tem heartbeat de dispositivo atual, mas presença WhatsApp mais recente 15:28:32; não inferir conexão WhatsApp Teste ativa. Fila sem leases/started e sem waiting vencidos nos dois ambientes.
- Histórico 0.2.21–0.2.24: metadados PN/LID, inventário local de chaves (não prova criptográfica), recuperação seletiva manual e manutenção preventiva; não repetir limpeza de chaves. 0.2.25 (3823b841): revalidação manual após confirmação oficial, pausa pré-transmissão distinta de rejeição remota. 0.2.26 (a534c86): MOV/MP4 até 25 MiB preparados localmente com FFmpeg para MP4 nativo H.264/AAC, limite de saída conservador 16 MiB, sem fallback documento, preserva original e duração/áudio. Conversor exige preparação local única. 0.2.27: isolamento do stdout e frames IPC; WA-ENVELOPE-FORMATO não reapareceu na publicação confirmada, causa exata do erro não provada.
- Mundo Pep: WhatsApp Web oficial explicitava Conversa restrita (uso somente celular principal); usuário desativou no WhatsApp e campo de envio retornou. 19:22 rejeição 421; 19:39 pausa local antiga (sem transmissão); 19:53 arquivo anterior aparece no Web, mas sem confirmação e celular aguardando mensagem. Não reenviar nem alterar retroativamente esses estados. Em 20:26:56 imagem enviada; servidor e entrega ACK 20:27:15, uma tentativa, sem erro, usuário confirmou painel. Entrega a pelo menos um destinatário, não prova entrega universal. Incidente de envio de imagem encerrado; vídeo nativo ainda requer homologação legítima, sem disparos repetidos. Nenhuma nova mensagem foi enviada por esta auditoria.
- Web atualmente READY: Produção `5b027a8612ac93ae96a47d0d8e0b3806261a2ad1`, Teste `d154be98128152cf03622da76d1049aca04a3eb1`. Resultados por grupo já publicados. Pendências web candidatas: Produção `55dabf5387cb944e4b0eb86287f97ff0b7b17ddb` (desenvolvimento/video-nativo-web-producao-20261127), Teste `2ac4ea3a6d2d4ed5bfdb78fc5e6681dd15e6eba0` (desenvolvimento/video-nativo-web-teste-20261127). Apenas dois arquivos dist/admin/campaign-editor.js e campaign-central.js por ambiente: seleção vídeo/documento, mensagem de conversão, pausa local e falha por grupo, recibos. Vercel 402 api-deployments-free-per-day (100/dia). Não publicado; revalidar bases atuais e publicar Produção → Teste quando liberado. Não misturar branch Windows ou AI inteira com frontend ativo.
- Identidade da conexão nome/número (candidata 013), álbum nativo, seleção múltipla e consulta de participantes/mensagens não devem ser declarados publicados sem reconciliação e verificação específicas. A consulta de conteúdo/participantes não é requisito para retomar o AI; tratar como avaliação separada de privacidade e suporte, não importar dados automaticamente.

### Ponto exato de retomada Connect AI (antes do incidente)
- Branch de referência desenvolvimento/campanhas-plugin-ia-20261126. HEAD anterior a este registro `83051ebd154518ef41debf2880a465353112ba1e`: tickets de mídia 017 ligados ao gravador nativo por broker privado; SQL 015–017 instalados em Teste sob gates desativados conforme registros acima. Não reexecutar. Infra Teste independente (login restrito, Hyperdrive, Worker, secrets, backup recuperável) ainda pendente segundo último registro; verificar estado real antes de qualquer provisionamento. Produção permanece leitura; confirmar gates antes de alterações.
- Próximo incremento de código: validador integral de mídia, transporte autorizado, integração segura dos tickets aos lotes e edição de mídia no rascunho, catálogo/capacidades somente quando homologados. Retomar também infraestrutura isolada e ensaio OAuth/rascunho real quando pré-requisitos satisfeitos. Sem publicação ou envio por IA, sem ligar escrita por antecipação. Revisar contratos de campanha agora incluindo vídeo nativo 0.2.26/27 e limites efetivos, não reintroduzir envio como documento. Não sobrescrever correções Windows recentes ao reconciliar o candidato álbum/identidade.
- Preservar Produção primeiro e Teste depois nas publicações autorizadas; Mercado Pago, autenticação e agentes existentes fora do escopo. Prioridades anteriormente adiadas continuam adiadas.

## Retomada reconciliada — 01/12/2026
- Referência oficial confirmada pelo proprietário: desenvolvimento/campanhas-plugin-ia-20261126, HEAD inicial 3e7cc23e276303d57ecaf4856aad6ce369a4f877, não o checkpoint 83051ebd. Branch complementar desenvolvimento/connect-ai-especialistas-criativos-20261127, HEAD 4da3e1c4f2e0f74a7f343583a87382031310bdea, contém documentação posterior e implementação candidata de mídia/recuperação. Lidos os seis documentos pedidos (progresso, continuidade, matriz, ordem V1, manual universal, requisitos contínuos). Não mesclar branches inteiras: media-transfer/media-broker/staged-draft-media e job-service na referência principal já suportam contratos distintos, revisão zero para novas publicações e álbuns; portar incrementos individualmente, com revisão e testes. Numeração das candidatas 010–012 da complementar colide com números históricos da principal; não aplicar nem copiar SQL sem reconciliar e renumerar.
- Estado real: Cloudflare possui Workers neopep-connect-ai-production e neopep-connect-ai-teste, Hyperdrives próprios bf92ff5e07f8494c8a6c300b80d55b0c e 3d481b9cf7c848888a6982ba3c1b1eb4, hosts e logins de banco distintos. Sete bindings secret_text por Worker (nomes apenas), ENABLED=1, READ_APP=0 nos dois, DRAFTS=0 no Teste; flag de escrita não presente em Produção. Supabase Teste 10 tabelas Connect AI com RLS, login neo_connect_ai_test_login LOGIN sem superuser/bypassRLS e broker NOLOGIN; marcador qnuluspqfazdppciermw, drafts_enabled=false, zero sessões válidas/conexões vivas. Produção 5 tabelas RLS, login próprio sem superuser/bypassRLS. Backup recuperável ainda precisa reconfirmação; não repetir migrações instaladas. Domínios MCP e homologação real ainda precisam de verificação atual.
- Vercel: Produção READY f37d3b8982c397843362cfa5d2bf567dd90c9365 (dpl_tDAnrUc4AJGHbqHxXFgXGfBwVngS), Teste READY 96d887edce0d555713f1ba6a3651f5a812885b44 (dpl_4xvoVymDeZ1BCb6yqKEpB6qKLgeb). HEAD candidato Produção 596df6d7d5aa3d85e4b0d7e7a404fbf968fc7089 não publicado. Pacote 01442/PWA, pagamentos e loja fora do escopo. Windows 0.2.34 Produção informado pelo proprietário, preservar binário e protocolo (não restaurar 0.2.16). Atualizar contratos MCP após auditoria dos RPCs e código publicado: álbum/legendas, referências elegíveis de produtos/biblioteca, MP4/MOV, 50 MB editor (não elevar limite MCP automaticamente), recorrência, reconexão, recibos e push campaign_caption. Divergências entre ambientes intencionais; não copiar bancos.
- Incremento atual: transplantados exclusivamente sete arquivos validator-candidate/ por blob idêntico da branch complementar e adicionado teste Python de contrato ao workflow existente, sem substituir leitores, catálogo, broker, gravador, Windows, frontend ou configuração. CI anterior do candidato deaf1f4 (46027895129) aprovado; CI desta integração ainda não verificado. Validador offline, Dockerfile, gateway e scanner candidatos, não implantados; testes de contrato simulados não provam ClamAV ou isolamento real. Não incluir os adaptadores conflitantes por ora.
- Host definido: mesmo Windows 11 Home i7-10510U, RAM ~16 GB, virtualização ativa, ~36,8 GB livres na inspeção anterior. Captura confirmou WSL 3.0.5 e VirtualMachinePlatform instalados; usuário reiniciou. Ubuntu 24.04/WSL2 ainda não confirmado pela listagem; primeiro passo EXATO no PowerShell: wsl --list --verbose. Enviar resultado sem segredos; se Ubuntu não estiver listado, concluir instalação e inicialização. NeoPep Connect autostart por atalho foi configurado pelo usuário, abertura/reconexão após reboot não confirmadas. Validador independente, MCP permanece Cloudflare, computador necessário para validação/transferência de novos arquivos, não para consultas textuais. Nenhum Docker/scanner/túnel/segredo novo instalado por esta auditoria. Não contratar serviços. Próximos: validar host e runtime isolado, conferir scanner/assinaturas/limites/tempo, reconciliar adaptador com media-transfer da principal; autenticação real Teste e consentimento sobre base atual 96d887e, nunca publicar o antigo 0171694 sobre frontend atualizado. Preservar escopos/gates e zero envios reais. Revisão de contratos e 14 etapas antes da liberação autorizada; pacote 01 ainda não homologado.


## Homologação local parcial do Pacote 01 — 01/12/2026, 08:58 BRT
- Base remota de código verificada: 1eaa0fef3b56508013712842cd670f98210e5216; complementar 4da3e1c4f2e0f74a7f343583a87382031310bdea. Nenhum deploy, gate ou migração alterado. Consulta de workflow pelo conector filtrado por PR não retornou execuções; CI deste commit não confirmado.
- Evidência apresentada pelo operador: Ubuntu 24.04.5 LTS em WSL2, systemd, subuid/subgid de 65536 IDs, cgroup v2. Docker 29.10.1 rootless, RootlessKit 3.3.0, contexto rootless e hello-world aprovados. Alpine de ensaio executado sem rede, read-only, sem capabilities, no-new-privileges, UID/GID 65534, memory.max=268435456, cpu.max=100000 100000, pids.max=64. Limites de cpuset e I/O de disco indisponíveis; não confundir com homologação completa.
- FreshClam 1.5.4 no host, serviço ativo, daily 28198, main 63, bytecode 339 testados pelo atualizador; NotifyClamd comentado porque não há daemon no host. Base montada read-only no container.
- Imagem original construída a partir de debian:13-slim fixada por digest, Python 3.13.5, Pillow 11.1.0, pypdf 5.4.0, FFmpeg 7.1.5, ClamAV 1.4.6. Dependências ainda não aprovadas em auditoria de vulnerabilidades. Scanner isolado clamscan: conteúdo limpo OK, 1 arquivo, 0 infectados, 15.590 s total; EICAR detectado, 1 infectado, 13.210 s internos. Excede timeout de 8 s do scan_entry e 12 s do gateway.
- Candidato persistente construído localmente acrescentando clamav-daemon e clamdscan à imagem original. Container neopep-clamd-test sem rede, read-only, sem capabilities, no-new-privileges, UID/GID 65532, 2 GiB sem swap adicional, 1 CPU, 64 PIDs, tmpfs 64 MiB, base read-only. ClamD em foreground com socket Unix interno /tmp/clamd.sock (0600), MaxThreads=2, MaxQueue=4, StreamMaxLength=8M, MaxFileSize=8M, MaxScanSize=64M, MaxRecursion=16, MaxFiles=1000, MaxScanTime=7000, AlertExceedsMax=yes, FailIfCvdOlderThan=2, ConcurrentDatabaseReload=no, SelfCheck=300. Sem porta ou rota pública.
- Evidência real: clamdscan --stream via docker exec retornou stream: OK, 0 infectados, 0.014 s internos e 0.187 s total; EICAR FOUND, 1 infectado, 0.017 s internos. Selecionado ClamD persistente como candidato, não homologado integralmente. Código original continua intocado e ainda usa clamscan. Não ativar gateway ou escrita.
- Próximo passo: medir memória/CPU e versão da base carregada no daemon; testar recarga, indisponibilidade e assinaturas antigas. Versionar runtime persistente e adaptar gateway mantendo parser efêmero separado do daemon, bytes idênticos, hash, resposta estrita, limites e falha fechada; não executar parser de arquivos não confiáveis no mesmo container persistente. Testar JPEG/PDF/MP4 sintéticos, conteúdo malformado e EICAR, timeout, limites e auditoria de dependências antes de conexão privada. Configurar inicialização automática só após homologação. Produção/Teste e executor WhatsApp preservados.


## Continuação da homologação local — 01/12/2026, 09:05 BRT
- Evidência do operador: ClamD 1.4.6/daily 28198, 958 MiB em repouso, CPU 0%, 2 PIDs; recarga manual completa de 3.628.220 assinaturas, SelfCheck OK, 1.057 GiB após recarga (pico não medido). Stop/start recusou comunicação durante parada/inicialização e voltou a PONG.
- Smoke test 6e2a68f corrigido em 79e7886 (PDF Writer requer buffer seekable). Execução real aprovada: JPEG 693 bytes 0.771 s; PDF 431 bytes 0.804 s; MP4 1854 bytes 0.930 s. Hash conferido, bytes adicionais rejeitados nos três; SYNTHETIC_SMOKE_OK. Não equivale a homologação de arquivos grandes ou autorização de upload.
- Candidato persistente em 3507584, testes de contrato em 213247b, smoke ampliado em 95e6f18. Parser efêmero separado, scanner por socket interno com PING, VERSION antes/depois e INSTREAM, limite de idade da assinatura e recibo estrito. Não conectado ao gateway; código candidato ainda não executado. Próximo passo no Ubuntu: git pull --ff-only && python3 -m unittest test_runtime test_persistent_runner && python3 host_smoke.py. Confirmar protocolo real e falhas antes de ligar ao gateway; revisar auditoria de dependências, limites de saída e cancelamento, freshness em operação, configuração reproduzível e startup. Nenhum gate, deploy ou migração alterado.


## Validação real do runner persistente — 01/12/2026, 09:09 BRT
- Operador atualizou para 0a318184496fcbe9f83a740631c9bd2430dc7df6: 5 testes unittest aprovados. Smoke ampliado aprovado: JPEG/PDF/MP4 sintéticos, hashes, rejeição de bytes adicionais e runner persistente via protocolo direto PING/VERSION/INSTREAM. Tempos do runner para cada par válido/adulterado: JPEG 1.588 s, PDF 1.693 s, MP4 1.699 s. Não houve ativação de gateway, deploy, envio ou migração.
- Próximo gate: inventário das revisões Debian realmente instaladas nas duas imagens, auditoria de CVEs e dependências transitivas. Debian tracker lista questões abertas em Pillow trixie e pypdf; verificar aplicabilidade à política de formatos e atualizar/pinar componentes conforme necessário. Não aprovar dependências só pela versão upstream ou pelo smoke. Depois ensaiar arquivos maiores, indisponibilidade/freshness do runner real, limites de saída e cancelamento, gateway e transporte privado. Gates permanecem fechados.

## Pacote 01 — candidato ClamD 1.4.7, retomada 01/12/2026
- HEAD oficial 36abf486 e complementar 4da3e1c4 confirmados antes da edição. Consultados registros permanentes e contratos persistent_runner.py/host_smoke.py. Sem merge da complementar.
- Commit aaca146f1e2daef4359afec2e3865492db504680 versiona build-clamd-audit.sh: exige Docker rootless, obtém digest integral da base oficial local com prefixo observado, constrói imagem derivada separada neopep-validator:clamd-1.4.7-audit com Python3, UID/GID 65532, timezone UTC e entrada explícita do daemon. Inventário inicial de Python e volumes; não para ou substitui scanner 1.4.6. Base fixada, versões APT transitivas ainda não fixadas/auditadas. Build e testes reais do novo candidato ainda não executados.
- Próxima ação EXATA no diretório validator-candidate, Ubuntu: `git pull --ff-only && bash build-clamd-audit.sh`. Registrar digest integral, ID do candidato, versões e volumes; depois iniciar scanner de ensaio independente com config e base RO e homologar PING/VERSION, limpo/EICAR, parser-audit, recarga, memória e falhas. Nenhum deploy, migração, gate, envio ou gasto; gateway permanece inalterado.

- Evidência local apresentada pelo operador em 01/12/2026: pull até 425899a e build rootless em 15,3 s concluídos, `CLAMD_CANDIDATE_BUILD_OK`. Base `clamav/clamav-debian@sha256:5ade4e49ddbd08608ff1cd66bcc3c88c1a607897b756760472af83817a5271b8`, ClamAV 1.4.7, Python 3.13.5 (python3, python3-minimal e libpython3-stdlib 3.13.5-1), UID/GID 65532, Volumes=null. Aviso de lint InvalidDefaultArgInFrom não fatal (ARG fornecido no build). Scanner novo ainda não iniciado; preservar neopep-clamd-test e iniciar neopep-clamd-147-test com configuração existente e isolamento equivalente. Nenhum gate habilitado.

- 01/12/2026: operador confirmou container neopep-clamd-147-test ativo, CPU 0%, 2 PIDs, 1,04 GiB/2 GiB (51,99%); scanner original preservado, 957,6 MiB. Smoke real com parser-audit e ClamD 1.4.7: JPEG 2,422 s, PDF 1,782 s, MP4 2,193 s; trailers rejeitados nos três formatos; pares runner 4,271/2,844/5,054 s; SYNTHETIC_SMOKE_OK. Fixtures pequenas, não equivalem à autorização de upload.
- Commits f00fbf9 e 957bcdf agrupam verificações restantes em host_acceptance.py: configuração de isolamento, PING/VERSION, clean/EICAR, reload, memória e pico cumulativo quando disponível, parada exclusiva do candidato e recuperação, falha fechada, testes simulados de freshness/timeout e inventário local de pacotes. Script candidato ainda não executado. Próximo comando Ubuntu `git pull --ff-only && python3 host_acceptance.py`. Depois revisar inventário e integrar gateway candidato, sem ligar gates. Nenhuma operação em ambientes publicados.

- 01/12/2026: captura do operador confirma CLAMD_ACCEPTANCE_CHECKS_OK. Isolamento configurado, PING/VERSION ClamAV 1.4.7/28198, Eicar-Test-Signature FOUND, reload, recuperação e fail-closed em parada real do candidato aprovados. Memória antes 964,8 MiB, após 1,062 GiB, pico cumulativo 1150492672 bytes (abaixo de 2 GiB); 2 testes de contrato simulando freshness/timeout OK. Inventário salvo localmente, conteúdo ainda não recebido/revisado. Não repetir o acceptance aprovado.
- Commits d4b3461 e 85a8e43 adicionam persistent_gateway.py (adaptador de runner persistente, saída de subprocesso limitada antes de acumular, deadline, recibo estrito) e gateway_smoke.py (HTTP local efêmero, segredo temporário, autenticação, limites, hash, três fixtures e rejeição de adulterados, testes de saída/timeout). Código candidato ainda não executado; gateway original e gates intocados. Próxima ação Ubuntu `git pull --ff-only && python3 gateway_smoke.py`. Solicitar inventário local para auditoria. Restam limites/fixtures maiores, revisão do serviço operacional, Cloudflare privado e integração Worker. Sem deploy ou migração.

- 01/12/2026: gateway_smoke.py no host retornou BOUNDED_SUBPROCESS_OK, mas RemoteDisconnected na terceira requisição (política inválida); HTTP_MEDIA_OK não alcançado. Hipótese: corrida no fechamento HTTP antes de o corpo da requisição rejeitada chegar por completo. Commit da185323 corrige envio/flush da resposta, Connection: close e half-close com descarte limitado a 64 KiB/250 ms, sem validar corpo rejeitado nem relaxar autenticação ou limites. Ensaio isolado equivalente de encerramento HTTP em ambiente Linux passou 200 respostas de rejeição consecutivas; não equivale ao teste real do gateway no WSL, causa exata ainda não confirmada. Próxima ação Ubuntu: `git pull --ff-only && python3 gateway_smoke.py`. Nenhum deploy, gate ou alteração nos ambientes publicados.

- 01/12/2026: captura do operador confirma pull até dac8b0e e BOUNDED_SUBPROCESS_OK, HTTP_AUTH_LIMITS_OK, HTTP_MEDIA_OK image/jpeg, application/pdf e video/mp4, PERSISTENT_GATEWAY_LOCAL_OK. Correção de fechamento HTTP aprovada no WSL com fixtures sintéticas pequenas, recibos e rejeições. Gateway ainda efêmero de teste, não serviço ativo. Próximo: receber inventário local dependency-inventory-20261201T123103565295Z.txt, revisar vulnerabilidades e versões transitivas, ensaiar fixtures maiores e preparar serviço persistente privado e comunicação Cloudflare sem ativar gates. Não repetir instalação, scanner acceptance ou smoke já aprovados. Nenhum deploy, migração, upload ou envio real.

- Auditoria inicial 01/12/2026: recebido inventário real SHA-256 9507ceb7d08d76b58b9e500fc51865fe92de027d35ce51be364c13f5a51ed058 (125 entradas scanner, 296 parser). ClamAV 1.4.7 LTS security release; Pillow 13.0.0 e pypdf 7.2.0 mantidos provisoriamente; Python fonte 3.13.5-2+deb13u5; FFmpeg 7:7.1.5-0+deb13u1 com vulnerabilidades abertas no Debian. Referências: https://blog.clamav.net/2026/11/clamav-155-147-security-patch-release.html ; https://security-tracker.debian.org/tracker/source-package/ffmpeg ; https://security-tracker.debian.org/tracker/CVE-2026-107678 ; https://ffmpeg.org/download.html ; https://security-tracker.debian.org/tracker/source-package/python3.13 . FFmpeg 9.1 lançado 20/11, mas tracker ainda marca CVE-2026-107678 no sid 9.1-3; não presumir correção por upgrade. Revisar exposição MOV/H264/AAC e mitigação, bibliotecas nativas do Pillow/ClamAV e host. Sem troca de imagens nem gates. Commit c8dc56d adiciona dependency_audit.py para mapear fontes dpkg dos dois IDs exatos, consultar dados oficiais Debian e OSV PyPI e salvar relatório JSON local; ainda não executado. Próximo comando Ubuntu `git pull --ff-only && python3 dependency_audit.py`. A auditoria permanece aberta; avaliações de alcance e serviço privado podem prosseguir sem liberar upload.

- Auditoria JSON de 01/12/2026 12:48 UTC recebida e analisada integralmente: scanner 125 pacotes/86 fontes, 223 registros (217 open, 4 undetermined, 2 resolved com versão instalada anterior à correção); parser 296 pacotes/209 fontes, 523 registros (514 open, 7 undetermined, 2 resolved). Sobreposição de 175 pares fonte+identificador, total deduplicado 571. Urgência: scanner 167 não atribuída/56 unimportant; parser 417 não atribuída/104 unimportant/2 low. Não interpretar como ausência de riscos altos. OSV sem registros para Pillow/pypdf; não cobre bibliotecas embutidas. FFmpeg 212 registros no parser; CVE-2026-107678 continua vulnerável na versão instalada (https://security-tracker.debian.org/tracker/CVE-2026-107678), exige análise de alcance/mitigação e atualização verificada. Duas correções identificadas pelo relatório e confirmadas no Debian: libzstd 1.5.7+dfsg-1+deb13u1 (DSA-6657-1), shadow 1:4.17.4-2+deb13u1 (DSA-6661-1, newgidmap; pacote fonte, não evidência de que binário vulnerável está instalado). Commit 2d24811 adiciona build-security-r1.sh para derivar candidatos separados dos IDs auditados, com upgrade exato dos binários já presentes libzstd1, passwd e login.defs; preserva tags/containers originais. Build local ainda não executado; não há homologação da imagem nova. Próximo comando Ubuntu: `git pull --ff-only && bash build-security-r1.sh`. Depois testar apenas alterações e revisar FFmpeg, bibliotecas embutidas e host; sem ativar upload ou expor gateway. Nenhum deploy ou migração.

- 01/12/2026: captura do operador confirma build-security-r1.sh concluído: TARGETED_PATCH_BUILD_OK em ambas as imagens, libzstd1 1.5.7+dfsg-1+deb13u1, passwd/login.defs 1:4.17.4-2+deb13u1, UID/GID 65532, entrypoints preservados. IDs scanner sha256:9b8373675bb760b3ee4407ef3877062c46208d96c8d872a6b5055ea3a0132f0a e parser sha256:4bc6069fb6fd7e38c10d5b32dcf89012dc64efb0d44aa718d8993520a44c2351. Commit b627c83 prepara security_r1_smoke.py para regressão funcional das novas imagens, scanner temporário isolado, EICAR, HTTP e três formatos, removendo exclusivamente o container temporário. Próximo comando Ubuntu: `git pull --ff-only && python3 security_r1_smoke.py`. Não confundir build com homologação, nem os dois patches com auditoria encerrada. FFmpeg e dependências embarcadas continuam em revisão. Nenhum deploy, migração, gate ou serviço ativo alterado.
