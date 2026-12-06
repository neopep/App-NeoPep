# Connect AI UX03

Base frontend `1a2de67fd7f8919b6177e86e85d6652474a15f2e`. Os ajustes finais utilizam os contratos de Produção confirmados pela sessão coordenadora para o mapa `584dd7566b90d048858f103181e617a93f3674d6`.

## Leituras aproveitadas

- Histórico de gerenciamento por conexão via `neo_campaign_management_inbox_v1` e consulta de recibo via `neo_campaign_management_v82` fase `status`. Os filtros atuam sobre as páginas carregadas. O histórico de outros módulos continua acessível pelos atalhos.
- A leitura Windows aguarda o adaptador autenticado e filtrado no servidor. Heartbeat desatualizado não produz estado conectado.
- Cadastro biométrico pela ação existente `status` e detecção local de suporte WebAuthn. A elegibilidade para a operação continua sendo determinada no fluxo nativo de confirmação. O indicador de cadastro é da conta, sem atribuir o cadastro ao aparelho.
- Conexões pela listagem do titular e diagnóstico de elegibilidade existentes. O contrato público de conexão não confirma e-mail do cliente externo.
- Cota utilizada calculada a partir de limite e saldo retornados. Revogar uma concessão impede novos usos. Agendamentos já registrados seguem seu próprio ciclo.

## Contratos ainda necessários

O catálogo tem um ponto de integração frontend `readConnectAIToolCatalog({connectionId})`, sem endpoint presumido. O adaptador autenticado deve retornar `{state:'ok',connectionId,observedAt,items:[{id,title,category,description,availability,confirmationRequired}]}` ou um estado indisponível. `availability` aceita `available`, `restricted`, `unavailable` e `unknown`. Os totais atuais da interface se referem à resposta recebida. Qualquer catálogo paginado deve identificar a cobertura antes de exibir totais globais.

Histórico global requer a projeção paginada e filtrável documentada no UX02, com identidade do titular e da conexão validada no servidor. Windows por conexão OAuth requer vínculo explícito no contrato entre conexão dedicada e dispositivos. O painel aguarda uma leitura com escopo do titular. Nenhuma requisição usa token dedicado no navegador.

## Integração e reversão

Reconciliar as definições com o mapa autenticado em ambiente autorizado antes de habilitar os adaptadores que faltam. Conferir o diagnóstico e o histórico com uma sessão administrativa real. A aprovação WebKit em navegador isolado não substitui o teste em iPhone físico. Aplicar apenas os arquivos da candidata web na publicação coordenada. Para reverter, restaurar o deployment anterior e validar a atualização do cache do admin e do service worker. Sem migrações.

## Manifesto de integração final

- Histórico: o inbox instalado retorna `state`, `items` e `next`. Cada item tem `id`, `request_id`, `channel`, `action`, `expires_at` e `state`. A ordem vem do servidor. A data exibida é o prazo da proposta. O filtro temporal fica desabilitado até existir uma data de evento autoritativa.
- Windows: o adaptador opcional `readConnectAIWindows()` deve verificar a sessão e o titular no servidor. O sucesso usa `{state:'ok',accountId,health,links,commands}`, com `health.devices[].owner_id` explícito e todas as projeções já filtradas. A Central aguarda esse adaptador. O diagnóstico global e snapshot não são fontes autorizadas para este painel. Um futuro vínculo à conexão OAuth exige identificador explícito do backend.
- Ferramentas: o adaptador por conexão permanece inativo até receber a projeção autenticada. `tools/list` serve à descoberta. Disponibilidade efetiva exige capacidade autorizada, conforme `get_capabilities` e o contrato coordenado. Tokens dedicados ficam no servidor.
- Biometria: cadastro, capacidade local e autorização da operação continuam separados. Nenhuma consulta deste pacote inicia um desafio.
- Aceite físico: conferir o cadastro biométrico existente, a capacidade local e a elegibilidade de uma operação em sessão administrativa real. Testar em iPhone com gesto explícito e cancelamento; conferir o recibo autorizado disponível para a conexão. Validar Windows e ferramentas com os adaptadores novos somente após a integração pelo Codex 1.
- Publicação coordenada: aplicar o delta do frontend e os identificadores de cache atualizados. Reversão por restauração do deployment anterior. Nenhuma alteração de backend, SQL ou permissões.
