# Agendamento facilitado e origem administrativa

Base pública nativa `5509e6e49a4c4f956109bdfac54e69695056c0ea`.
Checkpoint Campanhas Primeiro consultado em `eb3f55df565519e8c01f64c260c984082229646a`.
O editor manual e a ação manual de selecionar publicações permanecem disponíveis.
A Central apresenta o novo caminho somente quando o servidor responde
`enabled:true` a `schedule_batch_capabilities` para o canal atual.

## Contrato de integração

O RPC existente da Central recebe `schedule_batch_preview` com `channel`,
`scope` (publication, campaign ou global), `campaign_ids` e
`publication_id` apenas no primeiro escopo. Global abrange as campanhas
selecionadas do canal aberto, inclusive se filtradas posteriormente.
A seleção da tela expressa intenção. O servidor resolve a elegibilidade.

A prévia retorna `state: pending`, `proposal_id` e `items` contendo
`campaign_title`, `publication_title`, `publication_id`, `local_time`
e `destination_labels`. Identificadores de destinos privados ficam
no snapshot do servidor. Os títulos e horários devolvidos são a revisão
que o administrador vê antes de autorizar.

A integração nativa precisa ligar esse tipo de proposta a arm, confirm e
status do contrato browser existente, reutilizando a verificação TOTP.
Persistir titular, sessão, validade, ação e snapshot das publicações,
revisões, horários, destinos, autorização e conteúdo. Excluir vencidos,
incompletos, pausados, previamente agendados e destinos inelegíveis.
Limitar a 24 publicações; recusar lote maior, sem truncamento silencioso.
Confirmar sob lock da proposta e das entidades em ordem estável,
revalidar todo o snapshot e programar usando os contratos nativos em
uma transação. Reutilizar o core App já existente quando aplicável.
A resposta `state: scheduled` contém `proposal_id` e `receipts`, cada
um com `publication_id` e `receipt_id`. Status e confirmação repetida
devem recuperar o recibo persistido para a mesma proposta e sessão.
Manter a capability desligada até os contratos de ambos os canais
passarem no ensaio de sessão, concorrência e rollback.

O SQL candidato de proveniência fornece armazenamento privado e função
de gravação sem grant a clientes. Integrar a gravação somente ao ponto
autorizado de criação IA e na mesma transação de criação. Expor
`creation_origin: connect_ai` apenas nas projeções administrativas
de listagem e detalhe, pelo ID e tipo exatos. Edições e criações manuais
não gravam marca. Uma publicação não recebe marca pela campanha pai.
O helper e a tabela são separados dos payloads. Antes do rollback SQL,
retirar os pontos de gravação/leitura integrados e manter a exportação
privada da proveniência se for necessário reaplicar após a reversão.

## Evidências locais

- Chromium em 360 px no canal App e 1280 px no canal WhatsApp. A fixture
  cobre seleção global, prévia com escape dos destinos, uma confirmação
  delegada ao mecanismo existente, recibo e diferenciação de origem no card.
  Executar `node release/campaign-assisted-schedule/browser.cjs`
  da raiz com Playwright e Chromium. `NEO_CHROMIUM` e `NEO_PLAYWRIGHT`
  são opcionais.
- PostgreSQL descartável. Os papéis anon, authenticated e service_role
  receberam recusa para leitura da tabela e execução do gravador; a
  criação foi revertida junto com a transação, a repetição manteve uma
  única marca e o rollback removeu o schema aditivo.
- O mock de confirmação cobre o consumidor da resposta, sem validar
  TOTP real ou concorrência de lotes. A suíte completa, a aprovação
  autenticada e os três escopos contra os contratos instalados seguem
  pendentes. Nenhum SQL remoto, deploy, merge ou disparo.

## Núcleo de proposta

Aplicar apenas no ambiente descartável `schedule-proposal.candidate.sql`
e remover com `schedule-proposal.rollback.sql`. A rotina interna
`neo_private.assisted_schedule` implementa capability, preview, review,
arm, confirm e status. Mantém snapshot, sessão, lock, revalidação e
recibos transacionais. Não recebe horário TOTP do navegador. O wrapper
nativo deve fornecer timestamp autenticado, validar sessão viva e
consumir a confirmação TOTP da proposta conforme o contrato existente.

A capability depende dos adaptadores internos
`assisted_schedule_resolve(text,jsonb,boolean)` e
`assisted_schedule_execute(text,jsonb,uuid)`. O resolver valida a seleção
e devolve o snapshot canônico ordenado. Em confirmação, bloqueia as
entidades e configurações nativas na mesma ordem, inclusive destinos.
O executor usa o agendador nativo e devolve o batch ID correspondente.
O App-NeoPep não contém as definições candidatas dos wrappers browser
dos dois canais ou dos gravadores IA em uso. A ligação à Central,
aos wrappers, aos adaptadores e às operações autorizadas IA permanece
pendente. Manter o recurso desativado até integrar esses pontos.
A função de leitura do selo é privada e destinada às projeções admin.

O teste `schedule-proposal.test.cjs` usa duas conexões PostgreSQL locais
com adaptadores sintéticos. Verificou isolamento por conta, ausência de
TOTP, alteração de revisão, falha no segundo item sem gravação parcial,
confirmação concorrente da mesma proposta e consulta de recibos.
Chromium executou o cenário de revisão global com CSS do App nos temas
claro e escuro, em App mobile e WhatsApp desktop.

## Integração conforme inventário nativo 592439cb

A adaptação da Central deve rotear a prévia individual para o browser
nativo do canal. WhatsApp usa `schedule`; App usa `app_schedule` e
`request_id` estável. Para campanha WhatsApp com 2–30 IDs elegíveis,
delegar a `schedule_batch` nativo. Com um ID, usar `schedule`.
A Central resolve a seleção no servidor antes da delegação e projeta
rótulos autorizados e horário local para cada item. A UI entende
`registered` e `batch_id` como registro de agendamento.

O núcleo candidato reserva a composição para campanha App e escopo
global (até 24 itens). O adaptador global deve reusar os mecanismos
nativos de snapshot e execução na mesma transação do pai. Nenhuma
confirmação de proposta filha ou reutilização de evento TOTP. O
executor interno acessa as verificações nativas de mídia, produto e
álbum, sem chamar diretamente o dispatcher. Manter capability
desativada até integrar o adaptador e homologar os canais.

O ponto de integração da proveniência são os ramos de nova criação
dos RPCs `neo_connect_ai_text_draft_v1`, `neo_connect_ai_jpeg_draft_v1`,
`neo_connect_ai_app_text_draft_v1` e `neo_connect_ai_app_rich_draft_v1`.
Gravar na mesma transação da criação autenticada e projetar somente
em list/get administrativos. Duplicação ou edição manual não recebe marca.

## Endurecimento da confirmação

A instalação cria `neo_private.assisted_schedule_config` com
`enabled=false`. Somente a rotina administrativa de ativação autorizada
pode habilitar a candidata após homologação. O núcleo exige a configuração
ativa e os três adaptadores. A revisão explícita grava `reviewed_at`,
e o arm exige essa marca. O timestamp TOTP verificado deve ser
estritamente maior que `armed_at`; não arredondar ambos para segundos.
Se a origem fornece precisão de segundos, uma confirmação no mesmo
segundo é recusada. O cliente pode consultar o status antes de tentar
uma nova autenticação.

O terceiro adaptador
`neo_private.campaign_consume_totp_event(uuid,uuid,timestamptz,uuid)`
recebe titular, sessão, timestamp confiável e ID da proposta para auditoria.
Ele deve resolver a identidade canônica do evento verificado e tentar
consumi-la atomicamente no registro nativo compartilhado com operações
individuais e ambos os canais. Nunca use canal, ação ou proposta como
parte da identidade que impede reuso. Conceder execução apenas ao
wrapper confiável. O núcleo recusa ausência do adaptador e só prossegue
se ele retornar true. Seu consumo participa da transação de agendamento,
então uma falha também desfaz a reserva do evento. Repetição da mesma
proposta concluída recupera os recibos existentes sem novo consumo.
O ensaio usa um registro compartilhado sintético. A ligação ao registro
nativo e a resolução do evento real são parte da integração privada.

## Execução 02

A candidata foi estendida com seleção explícita, divisão orientada, retomada
por status e escopo delegado com gate independente. A sequência de instalação,
os adaptadores privados e a reversão estão em [Execução 02](EXECUCAO-02.md).
