# Retirada da loja pública

A branch parte de `4ac9ce7`. A URL antiga reaproveita o link canônico e o fluxo autenticado. A rota antiga não consulta o catálogo. O acesso e as permissões da loja interna seguem seu contrato existente.

Para integração, registre primeiro os grants existentes das funções listadas no candidato. Aplique o candidato de revogação e confira a resposta para os papéis anônimo e autenticado. Confira o acesso ao link canônico e a importação JSON na versão web. Publique a versão revisada em Produção antes de preparar Teste com a configuração própria. A revogação preserva funções, tabelas e registros. Para reverter, restaure a versão web anterior e somente os grants registrados para esse destino.

O fluxo de acesso anterior ao onboarding, o convite opcional pós-compra e a recuperação comercial integral não estão neste pacote. Os rascunhos privados e os mecanismos de conferência continuam disponíveis. A homologação com provedores externos e Mercado Pago sandbox segue pendente.

## Auditoria dos componentes

A limpeza remove do cliente o cadastro comercial separado, o adaptador de pedido comercial, o adaptador de exibição educacional, os sinalizadores da vitrine, a lógica de instalação ligada à antiga visita comercial e o renderer exclusivo da rota independente. O link canônico válido passa direto ao fluxo de autenticação sem abrir o guia de instalação. O guia regular continua com seu comportamento anterior.

Os candidatos históricos continuam versionados como referência de integração. O script de retirada verifica a existência de cada assinatura antes de revogar os grants. A presença de um candidato no Git não comprova sua instalação. A revisão do destino deve conferir as ACLs efetivas, incluindo eventuais grants de papéis personalizados. O classificador interno de pedidos usado pela Edge financeira fica fora da revogação.

A importação V2 continua oferecendo conferência e recuperação privada com as validações atuais. A rotina ainda não executa recuperação comercial automática. O acesso a links continua sujeito ao onboarding e às permissões vigentes da loja.
