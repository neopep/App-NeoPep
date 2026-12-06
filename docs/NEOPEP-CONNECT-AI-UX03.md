# Connect AI UX03

Base frontend `1a2de67fd7f8919b6177e86e85d6652474a15f2e`. O mapa `584dd7566b90d048858f103181e617a93f3674d6` não foi encontrado no App-NeoPep e o GitHub respondeu 404 no repositório privado. O checkpoint privado permanece sem verificação nesta execução.

## Leituras aproveitadas

- Histórico de gerenciamento por conexão via `neo_campaign_management_inbox_v1` e consulta de recibo via `neo_campaign_management_v82` fase `status`. Os filtros atuam sobre as páginas carregadas. O histórico de outros módulos continua acessível pelos atalhos.
- Windows via `neo_connect_admin` ações `health` e `wa_reconnect_status` e `neo_connect_wa_list_connections`. O frontend mostra diagnósticos apenas para dispositivos com titularidade explícita igual à da conta atual. Heartbeat desatualizado não produz estado conectado.
- Cadastro biométrico pela ação existente `status` e detecção local de suporte WebAuthn. A elegibilidade para a operação continua sendo determinada no fluxo nativo de confirmação. O indicador de cadastro é da conta, sem atribuir o cadastro ao aparelho.
- Conexões pela listagem do titular e diagnóstico de elegibilidade existentes. O contrato público de conexão não confirma e-mail do cliente externo.
- Cota utilizada calculada a partir de limite e saldo retornados. Revogar uma concessão impede novos usos. Agendamentos já registrados seguem seu próprio ciclo.

## Contratos ainda necessários

O catálogo tem um ponto de integração frontend `readConnectAIToolCatalog({connectionId})`, sem endpoint presumido. O adaptador autenticado deve retornar `{state:'ok',connectionId,observedAt,items:[{id,title,category,description,availability,confirmationRequired}]}` ou um estado indisponível. `availability` aceita `available`, `restricted`, `unavailable` e `unknown`. Os totais atuais da interface se referem à resposta recebida. Qualquer catálogo paginado deve identificar a cobertura antes de exibir totais globais.

Histórico global requer a projeção paginada e filtrável documentada no UX02, com identidade do titular e da conexão validada no servidor. Windows por conexão OAuth requer vínculo explícito no contrato entre conexão dedicada e dispositivos. A leitura disponível nesta entrega é do titular. Nenhuma requisição usa token dedicado no navegador.

## Integração e reversão

Reconciliar as definições com o mapa autenticado em ambiente autorizado antes de habilitar os adaptadores que faltam. Conferir o diagnóstico e o histórico com uma sessão administrativa real. A aprovação WebKit em navegador isolado não substitui o teste em iPhone físico. Aplicar apenas os arquivos da candidata web na publicação coordenada. Para reverter, restaurar o deployment anterior e validar a atualização do cache do admin e do service worker. Sem migrações.
