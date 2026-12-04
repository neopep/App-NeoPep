# Connect AI — execução 02

04/12/2026 · MEM-20261204-001 · Base `ff9859e471e962727eae97932f86ea49db9325cc` · Branch `homologacao/connect-ai-execucao-02`

A branch de produtos estava em `d3dfb8a14d743d925a2232893d4148cb0ff37fe1`, 150 commits após a referência antiga. O checkpoint [19cab32](https://github.com/neopep/App-NeoPep/tree/19cab32dc8976a82933ae90de42568bf68d00b85) contém o inventário de contratos e o checkpoint Campanhas Primeiro. As candidatas remotas foram preservadas. A entrega desabilita builds automáticos no `vercel.json` para esta branch.

## Agendamento e recibos

- A seleção de campanhas persiste ao filtrar e carregar mais páginas. `schedule_batch_capabilities` deve retornar `enabled: true` para o canal corrente. Para expor a seleção autenticada de publicações, também requer `publication_selection: true`. O fluxo manual anterior continua disponível.
- Central envia `scope=publication` e `publication_id` para uma publicação, `scope=campaign` para a campanha inteira ou seus `publication_ids` explícitos, e `scope=global` para várias campanhas do canal. O backend resolve e valida a lista exata. O cliente recusa prévia parcial para seleção explícita e exige que a revisão retorne os mesmos itens, revisões, horários, destinos e públicos.
- Individual App segue `app_schedule`; individual WhatsApp segue `schedule`. Uma campanha WhatsApp com 2–30 itens elegíveis segue o `schedule_batch` nativo; com um item, usa o individual. O núcleo composto preserva o limite de 24 para App por campanha e escopo global por canal. Uma seleção acima desse limite recebe `limit_exceeded`, quantidade e fatias de IDs ordenadas, sem gerar proposta executável. A interface orienta dividir a seleção. Cada fatia deve obter uma nova prévia nativa, revalidar elegibilidade e ter confirmação e recibos próprios.
- O adaptador `assisted_schedule_resolve` deve retornar snapshot ordenado, revisões, fingerprint integral, horário local, `scheduled_at` absoluto, identificadores canônicos dos destinos autorizados em `destination_ids` e os rótulos administrativos. O resolver deve recusar entradas inelegíveis explicitamente selecionadas, bloquear entidades, destinos e configurações na confirmação e preservar a mesma ordenação da prévia.
- O executor retorna um recibo por publicação e usa o ID de solicitação do núcleo. Proposta, snapshots, cotas, recibos e alterações executadas pertencem à mesma transação. `registered` comunica registro de agendamento. Confirmação incerta exige consulta da mesma proposta antes de nova tentativa. Consulta local em outra sessão é recusada.
- `campaign_consume_totp_event` deve usar o registro nativo compartilhado, com uma identidade canônica por evento independentemente do canal ou ação. A fase interna `delegated_confirm` nunca pode ser encaminhada pelo browser genérico. Encaminhe somente as fases explicitamente permitidas pelo contrato instalado.

## Autorização delegada para Codex 1 e ChatGPT

`schedule-delegation.candidate.sql` instala um núcleo privado com gate próprio desligado, RLS e ausência de grants a papéis da API. O instalador precisa aplicar primeiro o núcleo de proposta. O wrapper privado, uma vez revisado, chama `schedule_delegation_control`; o MCP existente continua anunciando apenas as capacidades instaladas.

| Fase | Requisito |
| --- | --- |
| `grant` | App administrativo apresenta a política canônica, comprova consentimento explícito e autenticação forte pelo registro nativo e chama o wrapper. O titular, a sessão autenticada e a conexão ficam vinculados ao escopo. |
| `list`, `revoke` | Disponíveis somente no wrapper administrativo autenticado, para o titular da conexão. O cancelamento do grant bloqueia novas execuções e mantém o histórico. |
| `review` | Exibe todos os itens da proposta e verifica a autorização sobre o snapshot antes de vincular a revisão ao grant. |
| `confirm` | Prova de confirmação vinculada à mesma conexão, sessão, grant, proposta, canal e snapshot. Exige sessão viva, confirma cotas e limites sob lock e usa o executor nativo. |
| `status` | Verifica a conexão e recupera o estado da mesma proposta vinculada. Uma resposta perdida deve ser seguida de consulta antes de nova tentativa. |

O verificador privado `verify_schedule_delegation_proof(uuid,uuid,uuid,text,jsonb)` precisa conferir prova autenticada, propósito e contexto, além do payload canônico exato. Em consentimento, a prova é específica para a política exibida. Em confirmação, o verificador usa o mecanismo efetivamente disponível no app e o registro de consumo nativo aplicável. A prova de status comprova a conexão viva e permite recuperar recibos sem consumir autorização de execução. O núcleo recebe argumentos confiáveis do wrapper. Texto de chat, flag booleana, segredo ou TOTP colado no chat não são prova. Se o cliente só oferece leitura, prévia e handoff, o titular confirma no app pelo fluxo nativo. Nenhum escopo de envio imediato, cancelamento ou exclusão é concedido pelo grant.

A candidata limita a validade a sete dias, o saldo total a 100 publicações e a lista a 100 destinos por grant. Os horários são um intervalo absoluto semiaberto; a interface administrativa deve mostrá-lo no fuso escolhido e confirmar o UTC resolvido. Um público App precisa ser resolvido em identificadores de destino autorizados pelo servidor. Horários recorrentes e cotas por período não fazem parte do núcleo desta rodada.

## Origem IA, gerenciamento, produto e Windows

| Área | Evidência e situação |
| --- | --- |
| Origem IA | O selo redondo fica nas projeções administrativas de campanha e publicação por canal, tipo e ID. O gravador privado deve entrar na mesma transação dos quatro RPCs de criação IA do inventário. Edição não grava uma nova origem, nem apaga a existente. Cópia ou publicação manual não herda o selo da origem ou campanha pai. Não marcar dados históricos sem prova. Validar que os payloads públicos, push, legendas e mensagens não projetam o campo. A ligação privada dos quatro gravadores e list/get segue pendente. |
| Gerenciamento | Central e editor já dispõem de renomeação, exclusão com histórico, arquivamento, pausa/retomada, cancelamento, reagendamento e recorrências conforme capabilities do canal. A candidata acrescenta identificação do lote no impacto do cancelamento, releitura da revisão e do lote antes de escrever, e aviso de resultado incerto. Cancelamento nativo mantém as proteções e o histórico. Restauração de arquivados e gerenciamento coletivo autenticado ainda precisam de contratos nativos confirmados, inclusive distinção entre arquivado e excluído. Restaurar não deve reativar envios passados. |
| Produtos | Aproveitado somente o patch `0ed4c8b` da candidata avançada para preservar legendas de álbum e impedir uso de estoque de galeria inelegível. A comparação com `d3dfb8a` mostrou mudanças extensas fora deste escopo. Revalidar catálogo autorizado, promoções/preço, visibilidade, mídia original, snapshots comerciais e os recibos por formato em integração. Nenhuma mudança de loja ou checkout. |
| Windows | Referência instalada 0.2.37 informada no pedido. O GitHub público contém a candidata 0.2.38 em [ec89970](https://github.com/neopep/App-NeoPep/blob/ec899702c2d50d4e5c697131b97d727c9793f9c1/release/connect-0238/README.md); a evidência encontrada é de CI sem assinatura, sem comprovação de distribuição oficial posterior. Os testes de contratos cobrem estado, reconexão, álbuns, fila e falhas incertas. Não houve alteração do runtime, instalador ou distribuição. |

## Homologação e reversão

1. Execute [preflight.sql](preflight.sql) em modo leitura no alvo autorizado. Confira ACLs e os corpos privados contra o inventário. Confirme gates desligados e snapshots de rollback. Não use mensagens ou destinos reais.
2. Em PostgreSQL descartável, aplique `schedule-proposal.candidate.sql`, `campaign-ai-origin.candidate.sql` e `schedule-delegation.candidate.sql` nessa ordem. Execute `schedule-proposal.test.cjs` em uma instância vazia. Revalide instalação e reversão na versão do alvo.
3. Integre adaptadores com os RPCs nativos, grave a proveniência somente nos ramos de criação autenticada e exponha leitura somente no painel. Valide os wrappers e a prova de conexão/consentimento em duas contas descartáveis. Compare as projeções públicas e administrativas e os recibos por formato.
4. Rode o [ensaio Chromium](browser.cjs) e a suíte local. Repita com os wrappers reais em homologação, incluindo limites, recusa por revisão, revogação, corrida e resposta perdida. Valide interferência do catálogo e das mídias com fotos, álbuns e vídeos usando fixtures. Mantenha publicação e envio desabilitados até aprovação explícita.
5. Para reverter, feche primeiro ambos os gates. Retire os wrappers e pontos de gravação/projeção. Se já houver operações, preserve propostas concluídas, recibos, grants, revisão/consumo e evidências de origem em backup privado verificado, com ACL e retenção. Os scripts `*.rollback.sql` removem as tabelas candidatas e só devem rodar quando a preservação estiver confirmada. Reverta delegação antes de proposta por causa da FK. A reversão de código e configuração não cancela agendamentos já registrados.

## Resultados locais

| Verificação | Resultado |
| --- | --- |
| Linha de base `ff9859e` em checkout limpo | 776/776 na suíte principal |
| Candidata | 778/778 na suíte principal, sem regressões observadas |
| Build, check e diff | Aprovados localmente |
| Chromium com fixtures | App em 360 px e WhatsApp em 1280 px, temas claro e escuro, seleção sob filtro, escape dos destinos, selo e retomada por recibo após perda de resposta |
| PostgreSQL 17.12 descartável | Preflight somente leitura, isolamento, limites e divisão sem truncamento, revisão alterada, TOTP sintético e consumo compartilhado, revogação, validade, cotas, escopo, rollback, concorrência e recibos |
| MCP público | 23/23, com bancos descartáveis para as fixtures que exigem PostgreSQL |
| Contratos Windows | 26/26, executados no Linux sem dispositivo físico |
| Integração privada | Não validada nesta sessão. Nenhuma conexão administrativa remota, aplicação de SQL remoto, deploy, ativação de gate ou disparo |

A suíte SQL usa um verificador sintético. A validação local do selo
cobre isolamento por canal e entidade, e a UI administrativa. As provas
de TOTP real, da autorização nativa e da ausência do selo nas projeções
públicas instaladas são parte do aceite dos wrappers privados.

## Validação da ponte TOTP — checkpoint 8de60d0a

Os hashes dos wrappers e o índice anotados no checkpoint correspondem
aos guardas da candidata. O ensaio `native-totp-bridge.test.cjs` executou
a ponte em PostgreSQL descartável com duas conexões. Os wrappers e claims
são fixtures. Primeiro o SQL original rejeitou os fingerprints divergentes.
Depois, apenas no ensaio, os fingerprints foram ajustados às fixtures.
Foram verificados gate fechado, recusa AAL1, competição entre consumo
nativo e assistido, rejeição de replay em ambos os sentidos, reversão
transacional e preservação do registro ao fechar os gates.

O pacote é incremental. Os núcleos instalados e o selo IA ficam fora da
instalação. Antes de aprovar a ponte, confirmar os corpos e privilégios
dos wrappers nativos, inclusive os papéis efetivos da escrita e do
gatilho. A reversão operacional `native-totp-bridge.disable.sql` fecha
os novos gates e conserva o registro compartilhado e o gatilho para
evitar reuso de eventos. Ela não remove objetos ou cancela agendamentos.

O ensaio não comprova JWT real ou a integração da v76. Os adaptadores
ainda requerem os pontos internos de snapshot/lock e execução nativa
com aprovação vinculada, bem como um vínculo confiável entre sessão
browser e sessão dedicada MCP. A sessão da proposta é verificada antes
da fase delegada; uma tradução de sessão exige integração autenticada
explícita com o contrato instalado. Uma chamada direta à Central ou
um JWT reconstruído não serve como substituto. Nenhum gate foi aberto,
e `media_execution_verified` e o fluxo manual não foram alterados.
