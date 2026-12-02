# NeoPep Connect AI — checkpoint de Campanhas

## Referências verificadas

- Base cumulativa `homologacao/connect-ai-base-atual-20261201` em `ecce2149a1771100e8c593d16b2e0a0c7cb4afc9`.
- Origem App rico `699a92c180f7150092c4a909018a6c8a5a0edc52`, preservada em `desenvolvimento/connect-ai-app-rico-duplicacao-20261202` no SHA `bb69cc9f684c6a07a655770d9f188286de6bdc2b` com proteção de deploy da branch.
- Integradora `desenvolvimento/connect-ai-conclusao-campanhas-20261202`. Último commit funcional `053adad0e95432055bbe1639318d340c638d806f`. O histórico posterior registra esta entrega. Ambas as branches têm `git.deploymentEnabled[branch] = false`.
- Vercel consultada em leitura. Produção READY em `81ae188b0cd70d6c0f80c8cec51a711f844d8298`, deployment `dpl_2KJLkyYhqmB5ZsLNzPEGceTpTchu`. Teste READY em `fe6ed774d0c84b8a3a0baf1293552d7ede25efa8`, deployment `dpl_4rrUZS7rHJY6Wsh9a8BCNox1vrwZ`.
- Worker v17 publicado e v27 candidata `60824f88-e186-4e85-bca2-601789c5bf71` conforme checkpoint. Sem acesso ao artefato exato ou aos bindings de Cloudflare nesta execução. O replay offline foi testado com fixtures e valida entradas por hash.

## Frentes e pontos de retomada

| Frente | Implementação ou evidência | Pendente para homologação |
| --- | --- | --- |
| Consolidação | Consentimento portado seletivamente de `fa14bf8`, SDK regenerado pelo build, replay v21–v27 em `001472ed` | Exportar a entrada exata v20 e os bindings autorizados para validar o Worker reconstituído contra a v27 |
| Mídia e anexos | Tickets candidatos App sob escopos cumulativos em `ffca3ed1`; allowlist explícita de origem e de caminho temporário em `1797ab75`; limites JPEG 1 MiB e PDF/MP4 5 MiB | Verificar origens/caminhos dos clientes reais, cleanup de órfãos e retenção; ativação do suporte App ainda ausente |
| App rico | Gravação nativa candidata; configuração inativa separada do conteúdo em `053adad0`; público geral, segmentos e planos autorizados | Verificar equivalência completa dos seletores, pop-up e push no navegador autenticado; ativação, programação e publicação App pendentes |
| Duplicação | Prévia de compatibilidade por bloco, sem exposição de caminhos privados; cópia nativa candidata entre canais | Garantir retenção independente; álbum, galeria e configurações sem equivalência continuam bloqueados |
| Produtos e Biblioteca | Preservação da prévia e das referências autorizadas; até seis fotos de catálogo para Produção e 12 posições do editor | Confirmar fidelidade comercial no editor autenticado e revalidar ofertas e referências no agendamento e na execução |
| Lotes | Adaptador e patch candidato em `292f96af`; lotes de seis, plano de até 60 rascunhos em 30 dias e retomada com chaves persistentes de checkpoint | Integrar o patch ao artefato exato e validar as assinaturas, progresso e repetição no PostgreSQL completo |
| Recorrência | Prévia coordenada em America/Sao_Paulo, 24 datas em até 89 dias; aprovação e passagem ao contrato nativo em candidata | Homologar pausa, edição, retomada e cancelamento de série em conjunto com a fila nativa; preservar distinção entre rascunhos App e entrega WhatsApp |
| Connect e destinos | Contrato e adaptador em `5cf41a32` e `2f01b6b6`; status de solicitação separado da confirmação da conexão | Ligação ao catálogo do Worker após validação dos escopos, com diagnóstico e grupos autorizados; nenhum comando real solicitado |
| Operações | Candidato `8955e7e1` e interface isolada de TOTP em `2c9b79f1`; prévia, sessão de navegador, autorização, revisão, operação e recibo | Validar RPCs nativas com duas conexões independentes e transporte bloqueado; exclusão de rascunhos elegíveis e publicação App pendentes |
| Autorização | Consentimento portado para mídia e App, compatibilidade do escopo de leitura e testes; gates fechados | Revisão conjunta de OAuth, consentimento, revogação e integração dos escopos manage, publish e connect:control; nenhuma ampliação automática |
| Executor | Manifesto e testes de bytes/ordem/revisão em `b777d5ed`; patch Windows 0.2.36 isolado | Provar versão, retenção, claim/start e digest dos bytes pós-conversão usados pelo transporte. Manter `media_execution_verified` fechado |
| Release | Build e check, regressões e dois ZIPs candidatos | Equivalência manual/IA autenticada, ensaio com esquema completo, repetição em iPhone/PWA e homologação ponta a ponta |

## Testes executados

- `npm run build` e `npm run check` aprovados.
- Suíte integral do aplicativo: 757/761. Quatro falhas preexistentes referentes ao comando de build da Vercel, módulo de localização ausente, revisão offline da ficha PWA e domínio do link copiado. Suíte direcionada: 13/13, incluindo Central, consentimento e preservação financeira.
- Suíte integral MCP: 183/183. Ensaio SQL candidato de configuração App e cópia: 3/3; usa PGlite, fixtures e o validador App da base. Casos adicionais de validação usaram adaptadores e contratos simulados.
- Chromium headless a 1440 e 375 px: consentimento aprovado com SDK simulado. Dois roteiros do editor pararam nas etapas preexistentes “Formatar seleção” e “Editar legenda da foto 1”. Equivalência autenticada no editor, iPhone físico, TOTP real e transporte Windows permanecem sem comprovação.
- O gerador `production-operation-build.mjs` passou. A geração DDL e os testes SQL descartáveis não comprovam compatibilidade com todos os esquemas instalados nem concorrência real no PostgreSQL alvo.

## Ordem de integração e reversão

1. Confirmar novamente GitHub/Vercel, hashes das RPCs instaladas, regras de Storage, versão do executor, bases por ambiente e versão publicada do Worker. Recuperar o artefato v20 autorizado e executar `production-worker-replay.mjs` offline, conferindo o resultado e os bindings contra a v27.
2. Ensaiar em PostgreSQL descartável e em ordem: `batch-preview-coordinated.production.candidate.sql`, depois `media-consent.production.candidate.sql`, seguido de `app-consent-copy.production.candidate.sql`. O lote coordenado depende do hash do gravador anterior às modificações de consentimento. Confirmar que cada candidato ainda corresponde à definição instalada antes de instalar o seguinte. Reaproveitar contratos nativos de tickets existentes e revisar `app-rich-tickets.production.patch` como delta.
3. Encaixar cópia rica, rascunho/configuração App e controle Windows candidato sobre os contratos anteriores. Revisar `operation-confirmation.candidate.sql` e a saída de `production-operation-build.mjs` segundo `production-operation-handoff.md`. Confirmar o bloqueio de gates, o consentimento individual, TOTP e testes de replay/rollback com duas conexões. Nenhuma dessas etapas autoriza execução remota.
4. Em homologação autorizada, usar fixtures sintéticas para comparar Central e MCP nos dois sentidos, em desktop e celular. Cobrir lote retomado, recorrência, atualização da revisão, destino trocado, conteúdo alterado, falha parcial, cancelamento concorrente e observação do recibo. Usar mídia sintética e transporte bloqueado para provar que o processo nativo usa os bytes aprovados, inclusive MP4 após conversão. O patch Windows permanece separado.
5. Em reversão autorizada, fechar os gates candidatos antes de reverter o Worker e frontend às versões verificadas. Em SQL, restaurar definições por hash em ordem inversa de dependência com `production-operation-rollback.sql`, `operation-confirmation.rollback.sql`, `app-rich-copy.production.rollback.sql` e os rollbacks de mídia aplicáveis. Para candidatos cumulativos sem rollback próprio, guardar a definição e ACL anteriores ao ensaio e inspecionar diferenças antes de qualquer restauração. Preservar rascunhos, arquivos, fila e recibos durante a reversão. Replicar para Teste somente após autorização, com credenciais, candidatos e permissões próprios.

## Artefatos locais

- `NeoPep-Connect-AI-Producao-candidato.zip` — SHA-256 `f0cd074b17caad4d07462c2b7772e124c066a6cc3b65620828deaadb26f4a504`.
- `NeoPep-Connect-AI-Teste-candidato.zip` — SHA-256 `5396d37464d2a57a8f1dede95f4e0c27e650c92df1414d7baa2c2c4cd45f9004`.

Os ZIPs foram gerados pelo processo existente e estão em `/workspace/shared/downloads/neopep-campanhas-20261202/`. São candidatos de configuração do cliente com descoberta de ferramentas pelo servidor. Permanecem fora dos serviços ativos. A missão administrativa de reserva ficou pendente devido às lacunas executáveis de Campanhas.

## Continuação após 20da6650

- Operações App. O SQL candidato e a Central suportam prévia, revisão na mesma sessão, confirmação com TOTP recente e mutação nativa para publicar, ativar ou agendar textos e links. O adaptador MCP usa apenas prévia e consulta. O gate `campaignProductionAppOperationConfirmation` do navegador e o gate privado do SQL seguem fechados. O caminho com push ou mídia ainda depende da homologação de conteúdo e transporte.
- Autorização. Os adaptadores de operação e controle exigem novamente o grant atual. O verificador candidato cruza titular, ambiente, permissão administrativa, expiração da conexão e sessão, escopo do token, escopo persistido e gate específico. A emissão OAuth e a interface de consentimento para `campaigns:manage`, `campaigns:publish` e `connect:control` seguem pendentes. Os novos contratos permanecem fora do catálogo do Worker publicado.
- Retenção. A transferência interna cria um objeto privado independente por ticket do destino, valida hash e versão antes de liberar a cópia e permite retomar com o mesmo identificador. A fixture remove o objeto de origem, lê o objeto independente e verifica corrida entre duas cópias com uma única gravação. Ainda é necessário coordenar a reserva de IDs nativos, o vínculo da cópia à publicação de destino e a limpeza de órfãos. O SQL atual de duplicação mantém seu gate fechado.
- Biblioteca e formatos. A referência pelo ID é revalidada contra o acesso nativo à Biblioteca. Capa persistida em caminho privado, álbum nativo, legenda geral anexada e galeria comercial têm incompatibilidades específicas na prévia. Legenda geral separada permanece como texto. A equivalência nativa dos demais formatos e a migração de capas autorizadas para o objeto independente continuam pendentes.
- Editor e PWA. O editor corrige a ordem entre recolher teclado e salvar legenda. Ações explícitas L e seta preservam a legenda em edição quando a ação faz o campo perder foco. O roteiro de produtos passou em Chromium desktop e iPhone emulado. Os roteiros foram adaptados aos controles reais de formatação, seleção de legenda e Biblioteca. A suíte App passou em 759/761 após atualizar as expectativas de build e cache; permanecem o módulo de localização ausente e o domínio do link copiado, fora desta frente.
- Integridade. A prova local gera um MP4, valida o objeto original, converte com FFmpeg, decodifica e verifica os bytes efetivamente entregues à fronteira simulada de transporte. Rejeita corrupção no buffer, truncamento, mudança de revisão e troca da versão do objeto. Essa prova ainda não cobre o binário Windows nem o Storage publicado.
- Concorrência. O ensaio isolado com PostgreSQL 16 e duas conexões independentes passou. O fixture nativo recebeu uma mutação para duas confirmações simultâneas e ambos os clientes obtiveram o mesmo recibo. A suíte PGlite verifica rollback de recibo inválido, retomada, expiração, revisão, isolamento e reutilização de TOTP.

### Homologação reproduzível

Na raiz, executar `node release/connect-ai/central-20261201/campaign-homologation.mjs local` com as dependências do repositório, Chromium, Playwright e FFmpeg. O comando executa todos os passos e produz status por fase mesmo quando algum teste falha.

Executar `node release/connect-ai/central-20261201/campaign-homologation.mjs postgres-race` para a prova concorrente. A imagem PostgreSQL 16 fixada por digest precisa estar no Docker local. O contêiner descartável fica sem rede e usa credenciais sintéticas.

Para a verificação posterior, `campaign-homologation.mjs providers` usa somente GET com as credenciais de leitura `NEO_CF_READ_TOKEN`, `NEO_VERCEL_READ_TOKEN` e `NEO_SUPABASE_READ_TOKEN`. Informar `NEO_CF_ACCOUNT`, `NEO_CF_WORKER`, `NEO_CF_VERSION`, `NEO_VERCEL_DEPLOYMENT`, `NEO_EXPECTED_SHA` e `NEO_SUPABASE_PROJECT`. `NEO_VERCEL_TEAM` é opcional. O relatório contém somente identificadores, estado e erros HTTP. Esse modo ainda depende do titular e da conferência separada do artefato e bindings do Worker.

Em conexão autorizada de leitura, executar `campaign-homologation-preflight.sql` e comparar assinaturas, ACLs, colunas e hashes com a ordem já descrita. A transação é explicitamente somente leitura e termina em rollback. Instalar o SQL App somente no ensaio isolado, depois de `production-operation-build.mjs` e seus contratos de confirmação. Conferir também as funções registradas em `production-app-operation.md`. Reverter primeiro `production-app-operation.rollback.sql`, antes da reversão compartilhada. Os recibos compartilhados permanecem preservados.

Em sessão autenticada autorizada para homologação, criar um rascunho sintético App pelo MCP, abrir a mesma revisão em desktop e celular, preparar proposta de texto/link, conferir público, configuração de exibição, horário e resultado na Central. Ensaiar expiração, troca de revisão, segunda sessão e revogação, usando banco descartável e transporte substituído por fixture. Comparar o resultado com a edição manual e verificar a conservação do mesmo identificador nas tentativas. Sessões, TOTP real, Storage, Worker e Connect físico ainda precisam ser comprovados em homologação autorizada.

A reserva administrativa permanece separada enquanto os contratos de cópia, autorização e mídia até o executor ainda exigem desenvolvimento ou validação de Campanhas.

Verificação consolidada desta continuação. Build e check aprovados. MCP com 191 aprovados e o ensaio Docker opt-in executado à parte com 4/4 resultados aprovados. Aplicativo com 759/761 e as duas falhas preexistentes fora de escopo registradas acima. Chromium passou nos roteiros da Central e do editor em desktop, iPhone 13 e Pixel 7 emulados, no seletor de produtos em desktop claro e iPhone escuro e nos roteiros de consentimento e proposta App com SDK simulado. A proposta App comprovou que a revisão aparece antes da confirmação e que o controle fica ausente com o gate fechado. A execução local de FFmpeg passou. Nenhum serviço remoto foi modificado.
