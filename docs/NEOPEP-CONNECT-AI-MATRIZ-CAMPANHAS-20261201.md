# NeoPep Connect AI — matriz de integração das campanhas atuais — 01/12/2026

## 1. Baselines e evidência
- Vercel aliases READY consultados nesta execução: Produção 6c063de98b6ee923c5b3422d3edad9cad38a0c59, Teste 08b17eadd564bd138bed79e3640a36a062f7be01. Preservar Minha alimentação 004 e demais módulos.
- Connect AI base 0ea6eac96599825220bf13ef8c531b93be5748f9, branch desenvolvimento/campanhas-plugin-ia-20261126. Comparação AI→Produção: 518 commits à frente, 135 atrás, merge-base 481c621; comparação Produção→Teste: 679 à frente, 103 atrás, merge-base b479dcd. Primeira lista de arquivos limitada a 300 pelo retorno GitHub; não é inventário exaustivo de commits. Não mesclar branches inteiras.
- Em ambos os commits publicados, dist/admin/campaign-central.js (831 linhas, blob e44a994abd60d7298e7ce6f775e881ac21768319) e dist/admin/campaign-editor.js (2616 linhas, blob f0cd6e8d5475806eba763ac2a3229ee4217685c7) são idênticos. Lidos os trechos de funções, salvamento, contratos de blocos, permissões, estados, público e chamadas cloud. Código publicado não implica que cada gate esteja ativo.
- Supabase consultado exclusivamente por SELECT em catálogo pg_proc, information_schema e storage.buckets, sem conteúdo de campanhas, contatos, usuários ou credenciais. Ambas as bases têm os RPCs de produto, biblioteca, editor, central, relatórios, semanal, preparação/prazo e retry. Definições MD5 distintas em central, editor, app_report, rich_admin, retry_preview, connect_ai_connections. Iguais nas funções públicas product_draft, product_revision, product_wa_preview, library_campaign_share, weekly, preparation_status, deadline_status, list_connections e list_groups; igualdade do wrapper não garante igualdade das dependências. Teste possui neo_campaign_test_admin_v1, Produção neo_campaign_official_push_check_014. Não inferir autorização pela existência de RPC.
- Versão Windows 0.2.34.0 instalada e recuperação em reinício isolado confirmada no checkpoint 7a4027f. Não alterar binário nem exigir reboot. Base de frontend não identifica o binário publicado.
- Referência AI: src/catalog.mjs, campaign-reader.mjs, publication-guide.mjs (guia 2026-11-27.9), draft-catalog.mjs, draft-plan.mjs, draft-writer.mjs, staged-draft-media.mjs, job-catalog.mjs, media-transfer.mjs e media-http-candidate.mjs. O transporte binário permanece não montado.

## 2. Matriz funcional
Legenda: C = código candidato existe; P = parcial, precisa conciliação; N = novo contrato pendente. Todos exigem homologação; não são flags de produção.

| Área | Contrato do editor/servidor observado | AI | Implementação requerida |
|---|---|---|---|
| Central | list/get/create/rename/archive/delete, publicações, agenda, histórico, rascunho local e reconciliação | P | leitura paginada; criar/renomear somente rascunho com revisão; mutações destrutivas separadas |
| Publicação | save/load, editor_id, request_id, revision, source_id, draft; replace_schedule separado | P | preservar shape e editor_id nativo; UUID estável, comparação e conflito; nunca gravar sobre publicação enviada |
| Texto | blocos text, formatação, ordem e prévia | C/P | compartilhar limites e normalização, sem HTML ou reescrever mídia |
| Imagem | image, media_path privado, prévia e qualidade; PNG/WebP no bucket, editor normaliza JPEG; seleção HEIC/HEIF/AVIF | P | tickets JPEG 1 MiB; não liberar formatos novos sem validação |
| Documento/vídeo | file, name, MP4/MOV, PDF; originalLimit 50 MiB exceto text/plain 5 MiB no editor | P | IA PDF/MP4 5 MiB; MOV não autorizado; MIME real, conversão nativa, sem fallback documento para vídeo |
| Legenda individual | text, layout caption/separate; máximo 1000, link 160 | P | manter/remover/separar com ID estável; revisão para qualquer mídia |
| Legenda geral | generalCaptionPlan; separate/first/last; soma individual+geral até 1000; produto sem link na legenda combinada | N | portar regra sem duplicar texto ou perder bloco; normalizar com preview; validar RPC caption_attach_01432 |
| Álbum | album_id, 2–4 imagens JPEG consecutivas e distintas; album_draft_capabilities; recibos pai/filhos | P | novo ticket por imagem, ordenação, legenda vazia, sem decompor automaticamente; capability efetiva |
| Produto referência | product, ref, catálogo autorizado | P | validar referência, visibilidade, estoque e oferta no servidor |
| Produto galeria | product_draft, product_version=1, product_media até 12, source gallery/custom, album_native, wa_copy_ready | N | product_save/product_revision, artes privadas e cópia verificada; não confundir com bloco product simples |
| Oferta | productOffer, public_offer, selo, preço e link; product_preview e fingerprint/confirmed no envio | N | preço/promoção/link reais via contrato nativo; proibir preço inventado, vencido, produto oculto/inativo; preço/link após legenda conforme editor |
| Biblioteca | document, material/anexo, libraryCampaignShare get/authorize/set, preview/original, capa/link | P | consultar e revalidar permissões de campanha separadas de download; não chamar set por padrão; referência por ID, não URL privada |
| Comunidade | community, referência interna e importCommunity em blocos autorizados | P | conteúdo editorial autorizado, sem PII/saúde; manter ordem e anexos; não expor export geral |
| Links | validLink/linkFor, limite 160 na legenda | N | validar https e destino permitido, sem fetch arbitrário ou link privado |
| Rascunho local | saveLocal, IndexedDB, recuperação, fingerprint, progresso de preparação | P | estado de preparação/gravação separado; IA não acessa cache do navegador; persistência servidor confirmada ou informar não salvo |
| Prévia | visualReview, product preview, grupos, intenção e fingerprint | N | prévia derivada da mesma revisão canônica, sem URLs de Storage ou confirmação implícita |
| Destinos WA | catalog e seleção de grupos, identidade da conta, até 30 grupos no fluxo comum | P | ID opaco por conexão, rótulo seguro, elegibilidade e revalidação; nunca JID/telefone/membros no modelo |
| Saúde Connect | health, wa_reconnect_status/request, preparação 01429 | N | leitura de disponibilidade; solicitação de reconexão somente ação autorizada, sem tocar sessão revogada |
| Agenda WA | publish/schedule/recurring, fuso America/Sao_Paulo, deadline | N | proposta ≠ agendamento, horário exato, intenção/revisão/grupos/fingerprint e confirmação explícita |
| Recorrência | weekly list e regras, ocorrências; app_repeat_list separado | P | leitura existente parcial, preview datas; aplicar só com confirmação; manter histórico |
| Prazo/preparação | checking_connection/reconnecting/connection_ready/computer_offline/authentication_required/connection_delayed/deadline_reached | N | leitura dos estados nativos; não repetir timer/reconexão no MCP |
| Resultados WA | estados waiting/leased/started/accepted/refused/uncertain/cancelled, contadores delivery/server_ack/send_error/blocked/video_conversion | P | diferenciar aceite, recebimento e entrega (ao menos um destinatário por mensagem), não afirmar leitura |
| Resultado por grupo | group_results, histórico, parcial, códigos e datas | N | projeção sanitizada limitada; sem IDs de destinatário ou contatos |
| Reenvio individual | retry_preview/retry_commit; parcial vencido, comprovadamente não transmitidas; fingerprint | N | leitura/preview primeiro; não reenviar aceitos/incertos; ação explícita e fence |
| Alterar programação | edit_scheduled/replace_schedule, cancel/reschedule, revisão preservada | N | só quando elegível; confirmação separada e sem sobrescrever histórico |
| Copiar/duplicar | duplicate/copy_channel | N | gerar novo rascunho, não herdar envio/grupo automaticamente |
| Pausar/arquivar/excluir | lifecycle e histórico/legado | N | ações administrativas separadas de criação; respeitar confirmação, não expor delete por padrão |
| App público | app_settings audience all/plan/segment/users, targets; selected_users_ready e plans/users | P | política por ambiente, seleção explícita no painel, IA só contagens/IDs opacos permitidos, sem listagem de dados pessoais |
| App exibição | popup_enabled, push_requested, priority 0–100, frequency_hours 1–8760, max_views 1–100, weekdays, opens_at/closes_at, ends_local | N | validar regras atuais e gates, sem push automático; canal Teste popup homologação restrita |
| Push de campanha | 01442 campaign_push_caption, opt-in, dispatch distinto em Produção/Teste | N | prévia do conteúdo efetivo; respeitar opt-in; não confundir avisos operacionais com promoções |
| Relatórios App | neo_campaign_app_report_014 results, filtros e histórico | N | agregados e estados; não expor identidade ou saúde; não tratar disponível como exibido |
| Avisos operacionais | admin_notices, admin_notice_read, preferências, prazo e preparação | N | consulta sanitizada; preferências e marcar lido só se solicitado |
| Lotes IA | job montagem/selagem/chunks 6, até 60, limite MCP 16 KiB | P | incorporar blocos novos e tickets, não selar incompleto, nunca repetir incerto; não agendar por execução do lote |
| Guia e conhecimento | publication-guide 2026-11-27.9, creative context, painel knowledge | P | versão nova derivada da matriz; separar editor nativo de capacidade IA; ferramenta só disponível por catálogo e gate |

## 3. Limites confirmados e política inicial
Buckets privados iguais nas duas bases: neo-campaign-draft-art 1 MiB JPEG; neo-campaign-images 5 MiB JPEG/PNG/WebP; neo-campaign-originals 50 MiB PDF/MP4/MOV; neo-campaign-thumbnails 64 KiB JPEG. Limite do bucket não prova executor, formato de bloco ou permissão. Editor comum: 32 blocos de rascunho, 6 por grupo no WhatsApp fora do contexto especial de produto, 30 grupos no fluxo comum, álbum 2–4, galeria 12. Texto 2000 no contrato AI atual, legenda 1000, link 160. Manter IA em JPEG 1 MiB e PDF/MP4 5 MiB, App somente JPEG na transferência candidata. Não ampliar até auditoria, ensaios e negociação de capacidade. Não habilitar MOV, PNG, HEIC ou outros só porque editor aceita seleção.

## 4. Ordem de evolução (incrementos independentes)
A. Leitura e guia: projetar estados novos, por grupo, disponibilidade, relatório agregado App e catálogo autorizado; validar schemas/respostas de ambos ambientes; versionar guia e conhecimento com capacidades efetivas, não prometer ferramentas futuras.
B. Editor canônico: tipos de bloco, legenda individual/geral, álbum, links e ordenação, IDs, revisão e preview; fixtures do editor publicado; escrever apenas rascunhos no Teste e gates desligados.
C. Referências: produto simples vs product_draft/galeria, oferta, biblioteca e comunidade; revalidar ativos; nenhum preço, URL privada ou permissão inventada; integrar ao RPC nativo específico.
D. Transporte mídia: candidate HTTP não montado, OAuth read/drafts, ticket vinculado, nova autorização antes/depois de validar, hash, scanner real, Storage privado e gravador, jobs; testar PDF/MP4 próximos dos limites, VPC binário, cliente alternativo se MCP não suporta PUT. Relatório residual ainda não recebido.
E. App: draft app_settings, públicos permitidos, preview e estatísticas; sem dados pessoais no cliente; preservar assimetria Teste/Produção.
F. Agenda/gestão: proposta com data/hora local, revisão, destinos, estado, prazo e confirmação verificável; recorrência/cópia/cancelamento/pausa, retry seguro e histórico. Nenhuma ação de envio exposta antecipadamente.
G. Homologação: comparar frontend atual, Worker, RPCs reais, RLS, gates, Windows 0.2.34; usar fixtures e contas/grupos autorizados; Teste primeiro, autorização de publicação separada, preservação de Minha alimentação e demais funcionalidades.

## 5. Critérios de conclusão
Para cada operação: identificar payload/retorno RPC real nos dois ambientes, validação server-side e gate; contrato de leitura/escrita no MCP, testes positivos/negativos e concorrência, revisão/ID estável, preview fiel e homologação com usuário autorizado. Só declarar entregue depois de evidência; status de presença de função não equivale a feature ativa. Não chamar endpoints de publicação/retry/alteração de permissões durante o mapeamento. Não mesclar branches antigas, não alterar Produção/Teste, não expor uploads, não acessar conteúdo privado dos membros. Faltam inventário completo das definições internas e flags, comparação de todos os testes/release SQL e ensaios autenticados; matriz é baseline funcional por área, não certificação integral da base. Próximo incremento concreto: projeção de estados de WhatsApp compatível com Central, leitura sanitizada por grupo e versão de guia coerente, antes de ampliar escrita.
