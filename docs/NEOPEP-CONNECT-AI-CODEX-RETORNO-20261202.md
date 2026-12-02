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
