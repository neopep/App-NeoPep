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
