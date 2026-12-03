# Dependências nativas do Connect AI

Base do aplicativo de Produção: `5abc023caf8ef22b034c34554f11ebbc5c368e93`.
O checkpoint de verificação `4821e9d0ad9ce2e7c5dc6f58c685450cdbad5097`
permanece na sua branch original, com o manifesto SHA-256 da v49 e os
ensaios de PostgreSQL. Esta branch separa as alterações nativas da base
pública usada nos ensaios anteriores.

O arquivo `manifest.json` mapeia contratos para a equipe do Worker. Os
escopos no manifesto são requisitos da integração e devem ser conferidos
contra a v49. A sessão, a permissão administrativa e os gates do banco
continuam obrigatórios. Para os RPCs com argumentos `p_action,p_data`,
o schema descreve `p_data`. Consultas administrativas com argumentos
nomeados usam os argumentos do RPC diretamente. Onde houver dados
individuais no contrato manual, a integração deve usar projeção
agregada e permissões específicas. O manifesto não é uma lista automática
de permissões ou ferramentas.

## Reaproveitamento e dependências

- **WhatsApp.** A Central nativa fornece o ciclo de gravação, agenda, histórico,
  confirmação por grupo, pausa e recuperação. O editor manual executa
  lotes como chamadas individuais de `schedule` com recibo por publicação.
  Para atomicidade no Worker, conferir o contrato instalado antes de
  oferecer essa garantia. A série WhatsApp admite substituição pela ação
  `schedule` de `neo_campaign_weekly_v1` com `replace_id`.
- **App.** A Central seleciona o canal App. A configuração fica em
  `draft.app_settings`; a Central valida a revisão, e a confirmação deve
  conferir públicos e a capacidade efetiva de popup e push. Uma série App
  gera rascunhos. Programação e ativação têm confirmação separada. O
  catálogo de destinatários do editor não deve ser devolvido pelo MCP com
  identidades individuais.
- **Mídia e Biblioteca.** A conversão no editor, o upload privado e as
  permissões de compartilhamento são etapas separadas. Preserve a
  revalidação do ticket, hash e versão já usada no Worker. A discrepância
  entre um ticket válido no banco e a consulta MCP exige diagnóstico do
  contrato privado de consulta, das permissões efetivas e do mapeamento
  de erros; ausência de recibo confirmado deve bloquear o uso. Não aplicar
  uma regra global de tamanho da Biblioteca aos anexos de campanhas.
- **Cópia.** A Central tem `copy_channel`. Não assumir que cobre formatos
  ricos. A candidata de retenção e seu rollback estão em `b76bc9ec`,
  no diretório indicado no manifesto. O ensaio local cobre perda da origem
  sintética. A integração deve validar os fingerprints e as permissões
  de mídia e Biblioteca antes de oferecer cópia rica como disponível.
- **Administração.** Reutilizar `neo_admin_summary`, `neo_admin_operations`
  e `neo_admin_system` com projeções específicas. Cadastro e engajamento
  têm contratos próprios em `src/cloud.js`. Exportações individuais,
  vendas, estoque, revisão documental e mutações administrativas não são
  operações delegadas por este pacote. Qualquer escrita exige ação
  específica, prévia, titularidade, confirmação pertinente e recibo.
- **Windows.** O telefone usa `neo_connect_admin`, compatível com os
  contratos de status consultados nesta rodada. `wa_reconnect_request`
  requer um ID de solicitação reaproveitável e status final confirmado pelo
  executor. Nenhuma alteração de binário nesta branch. Um teste de campo
  da reconexão pelo telefone permanece separado.
- **Isolamento de sessão.** A resposta dos RPCs administrativos e do
  Connect passa pela verificação de geração da sessão no cliente antes
  de ser entregue à interface. A política e a resposta do banco seguem
  iguais.

Nenhuma migração nova é necessária para a correção de sessão no cliente.
Para reverter, reverter o commit que atualiza `src/cloud.js` e
`dist/cloud.js`. As dependências SQL no manifesto são referências, com
rollbacks nos seus pacotes originais. Conferir estado instalado antes
de integrar e preservar a versão do Worker ativa em Produção.

### Checkpoint de 3 de dezembro de 2026

| Frente | Evidência local | Integração pendente |
| --- | --- | --- |
| Foto WhatsApp | `tests/campaign-central-production.test.cjs` executa a Central e a fila nativas renderizadas para Produção em PostgreSQL descartável. A fixture JPEG fornece a assinatura e o tamanho usados no objeto sintético de Storage. O ensaio valida legenda anexada, grupo, horário de São Paulo, visibilidade e edição do rascunho, exigência de confirmação nativa, indisponibilidade e retorno da conexão, repetição do mesmo pedido e recibo simulado do dispositivo. | Anexação pelo ChatGPT, ticket e upload reais, proposta cumulativa com revisão e TOTP do usuário e Windows físico. O ensaio não transporta bytes pelo WhatsApp. |
| Agenda App | O editor apresenta IDs, revisões e horários de 2 a 30 publicações, rejeita duplicatas e horários inválidos e confere a revisão do item aberto. | A branch pública contém o núcleo anterior de 24 itens. Para vincular a confirmação do navegador ao RPC já integrado com limite de 30, conferir o payload real de review, arm e confirm e o envelope dos recibos. A interface local mantém a proposta em modo de prévia. |
| Séries e substituições | Os testes existentes de revisão preservam escopo, conta, expiração, TOTP e consulta de recibo perdido. | Conferir os contratos do RPC cumulativo para criação e substituição de séries App, substituição WhatsApp, cancelamento e substituição de agenda App. |
| Mídias | A suíte cobre as regressões existentes de álbuns, galerias, legendas e Biblioteca. | Transferência de arquivos grandes pelo host e validação com o executor físico. Aproveitar o ensaio anterior do Storage v1.28.0. |

Para repetir as verificações dirigidas, execute
`node --test tests/campaign-central-production.test.cjs tests/connect-ai-native-operation-review.test.cjs`
na raiz. Execute as suítes App e MCP antes da integração. Este delta não
adiciona SQL de instalação. Para reverter a interface, reverta o commit de
revisão do lote e mantenha os contratos nativos já instalados.

### Continuação sobre cac100a9

A Central candidata encaminha as seis operações de série e agenda para
o fluxo existente de revisão, arm, TOTP e confirmação. Ao recuperar
uma resposta perdida, confere o recibo pelo mesmo ID. O lote App
apresenta todos os itens revisados e exige recibos completos, com IDs
de lote únicos. Substituições comparam tanto o alvo antigo quanto o
novo. O núcleo local aceita de 2 a 30 itens e reverte integralmente
se uma chamada nativa falhar. A implementação do RPC cumulativo segue
no repositório privado. Nenhum arquivo privado foi incluído neste delta.

A correção no salvamento de originais restaura a condição de mídia
manual anterior, removendo acesso a variáveis exclusivas da revisão.

A validação local reúne testes de DOM, RPC simulado e PostgreSQL
descartável com Central sintética. A confirmação concorrente completa
com TOTP real e o RPC cumulativo ainda depende de homologação
coordenada. Para reverter este delta, restaurar a versão anterior do
editor e do candidato SQL. Se a instalação futura usar o núcleo
atômico, reverter primeiro o RPC que depende dele.

Arquivos grandes devem ser ensaiados primeiro pelo PUT autenticado
com ticket, tamanho, MIME e SHA-256, com despacho bloqueado. Cobrir
interrupção, expiração, retomada, recibo perdido e um arquivo acima
do teto por MIME. Os limites do cliente manual e do Windows devem
ser verificados separadamente. Nenhum teto MCP foi ampliado. A
equivalência de álbuns, galerias, Biblioteca e cópias ricas ainda
requer homologação com o backend e executor.

### Continuação após cad1198c, com Worker v55 como referência

O checkpoint cad1198c foi sincronizado por fast-forward na branch de
dependências nativas. O candidato desta rodada mantém o fluxo de
aprovação existente. Se o pedido de confirmação perder a resposta e
a proposta expirar nesse intervalo, a Central ainda pode consultar
o recibo do mesmo ID, desde que o editor e a sessão permaneçam atuais.
A consulta é somente leitura e a confirmação continua indisponível
depois da expiração. A revisão do lote mostra também as configurações
de exibição e encerramento apresentadas por cada item.

A cópia com adaptação de galeria aplica a validação nativa de legendas
antes de reduzir a galeria a uma referência. A regressão PostgreSQL
exercita legenda vazia, link, marcador duplicado e limite combinado.
Os dados comerciais, o preço e o selo continuam resolvidos pelos
contratos comerciais nativos. Uma adaptação para referência continua
sem equivalência integral de galeria, conforme MIDIAS.md.

Para integração, validar o delta SQL de cópia por ensaio descartável
antes de qualquer instalação. Reverter o editor e a definição candidata
de cópia para voltar ao checkpoint anterior. A validação local não
substitui a confirmação autenticada cumulativa, o Storage real e o
recibo do Windows. O resultado de 33/33 do transporte JPEG v55 é
referência externa desta rodada. PUT e partes para arquivos grandes
ainda requerem ensaio integrado de tamanho, retomada e integridade por
formato. Não foi ampliado nenhum limite nem alterado o Worker.

### Continuação após ecfceb3a, com Worker v56 como referência

O fingerprint da cópia vincula o título da campanha de origem. A
finalização também confere se a campanha e as publicações ainda existem
e conservam a identidade revisada. Uma exclusão antes da finalização
invalida a cópia. Depois da conclusão, o destino e seu recibo continuam
independentes da origem. O ensaio descartável cobre os dois sentidos,
a exclusão de metadados da mídia de origem, a retenção do destino e a
repetição do recibo após exclusão da publicação de origem. No lote App,
o ensaio adicional confirma rollback quando o segundo lote retorna um
recibo incompatível.

A comparação HTTP de leitura confirmou que os scripts da Central e do
editor em Produção correspondem a 5abc023c. O cloud.js gerado difere
dos dois artefatos Git comparados, com diferenças no bundle minificado.
Essa observação não comprova o SHA do deployment completo. Os hashes
observados, dependências, trilhas SQL e rollback estão no manifesto
`manifest-v56.json`. O delta desta rodada atua no SQL candidato e em
testes, sem substituir artefatos ou estilos manuais da aplicação.

Antes de atualizar uma instalação com reservas antigas de cópia,
desativar a criação de novas reservas e resolver as pendentes. Uma
reserva antiga sem os identificadores de origem não pode ser finalizada
pela definição nova. Resultados já concluídos continuam consultáveis.

O ensaio privado do RPC cumulativo de lote foi reexecutado fora deste
checkout público, em PostgreSQL 16 local sem rede, com duas conexões
independentes. Passou a revisão, a vinculação da sessão no arm, a
exigência de TOTP (claims sintéticas), a rejeição de revisão alterada,
o rollback do segundo item e a confirmação concorrente com um único
recibo persistido. A Central e a autenticação desse ensaio são fixtures.
O código privado usado no ensaio não faz parte deste commit.

### Continuação sobre 5abb095d, com Worker v58 como referência

- Publicação e agendamento WhatsApp exigem publicação, revisão,
  grupos e mensagens válidos. O agendamento precisa da data local.
  A interface lista grupos e mensagens separadamente e requer UUID de
  lote no recibo. O fluxo manual não usa essa validação.
- Ao adaptar galeria para referência comercial, a prévia de cópia
  informa quantas fotos e legendas individuais ficam na origem. A
  aprovação continua vinculada ao snapshot e às opções de adaptação.
  A contagem não declara equivalência visual.
- O ensaio privado de lote em PostgreSQL 16 confirmou revisão, arm,
  sessão, claims TOTP sintéticas, rollback e concorrência. O conjunto
  privado de gestão também passou com RPC simulado. Os resultados
  não substituem o aceite de execução nativa de todas as operações.
- O SQL privado de partes disponível para ensaio rejeita 2 MiB.
  A 1 MiB, o ensaio com 114 partes aceitou retomada fora de ordem
  e repetição, montou o SHA-256 esperado e recuperou resposta perdida
  sem outro upload. PGlite serializou as chamadas, sem prova de
  concorrência com múltiplas conexões para esse fluxo. O Storage
  foi simulado. Nenhum limite do Worker foi alterado.
- O manifesto `manifest-v58.json` reúne a ordem de dependências,
  os hashes e o rollback. O delta da Central e a definição candidata
  de cópia podem ser revertidos independentemente. Não remover os
  pins de objetos já retidos ao desativar cópias.
