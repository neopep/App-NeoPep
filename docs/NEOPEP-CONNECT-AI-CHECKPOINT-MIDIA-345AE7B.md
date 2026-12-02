# Checkpoint — evolução mídia Codex e integração de campanhas

Palavra de retomada: NEOPEP — CAMPANHAS PRIMEIRO. Mantém-se a diretriz do checkpoint 73d491f: concluir Campanhas em Produção antes de replicar Teste ou iniciar administração geral.

## Estado confirmado
- Branch cumulativa anterior: 32451d7dc60899cb54a6cb5e2d7bcb96fa01e14b.
- Codex: desenvolvimento/connect-ai-midia-producao-ee38e47, HEAD 345ae7b157304c8a11e45ef2aeb7911814ff7a75, confirmado por fetch_commit e compare a855035..345ae7b (3 commits, 16 arquivos).
- Windows fix/connect-0236-video-queue-priority: 1e12d21c096771a2d269a405b581ac0c77ec8c30, preservado.
- Produção banco consultado: app_read_enabled=true, drafts_enabled=true, app_drafts_enabled=false, RPC copy-text ausente, RPC rich/JPEG ausente. Nenhum deploy/migração nesta rodada. App leitura ainda requer homologação via catálogo MCP atualizado. Escrita App instalada com gate fechado; duplicação textual candidata validada em rollback. Consentimento anterior específico de WhatsApp, não ampliar silenciosamente.

## Retorno Codex
Screenshot relata MCP 144/144, Central 7/7, build/check aprovados. Testes sintéticos/banco descartável, não reexecutados pelo ChatGPT. Commits e documentação conferidos. Originais PDF/MP4 até 5 MiB, JPEG 1 MiB, gates fechados; gravador candidato com ticket, MIME, nome, tamanho, digest e versão Storage. Preparação de edição de legenda/álbum usa revisão nativa. Planejador comercial utiliza catálogo nativo, ordem, legendas e oferta válida; gravação comercial e confirmação de preço/selo/link na prévia real pendentes. Biblioteca ainda exige cópia autorizada e gravador dedicado. verifyNativeMediaSequence é ensaio sintético sem transporte; não comprova bytes enviados pelo Windows. Documentação Codex: docs/NEOPEP-CONNECT-AI-MIDIA-PRODUCAO-CANDIDATA.md no commit 345ae7b.

## Próxima execução proposta ao Codex
Concluir gravadores comercial/Biblioteca, patch integrado broker/transferência/gravador rico contra Worker de Produção efetivamente publicado, edição bidirecional, limites efetivos de mídia (piloto 1/5 MiB não definitivo), prova de integridade até executor. Se alteração Windows for indispensável, entregar patch isolado sem aplicar. Testar contra contratos reais com fixtures sintéticas e sem despacho; não executar deploy/migração definitiva/gates/envios, não acessar produtos reais. Não alterar OAuth/router compartilhado unilateralmente; fornecer patches e dependências para integração. Prompt fornecido ao titular; envio/execução ainda não confirmado nesta rodada.

## ChatGPT — próxima frente
Concluir criação em massa, agendamento e recorrência por contratos nativos, controle de grupos, consentimento conjunto de Campanhas, integração de mídia após revisão. Não ativar App escrita ou controle remoto antes de autorização ampliada explícita. Não anunciar publicação/agenda/recorrência como disponível antes de testes. Homologar apenas grupo exato Teste, quando elegível e identificado; nenhum envio nesta rodada. Não interferir no Codex, Windows, pagamentos ou administração geral. Manter MCP + ZIP nos dois ambientes. Conferir HEADs e estado publicado a cada retomada.
