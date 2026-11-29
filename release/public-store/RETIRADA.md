# Retirada da loja pública

A branch parte de `4ac9ce7`. A URL antiga reaproveita o link canônico e o fluxo autenticado. A rota antiga não consulta o catálogo. O acesso e as permissões da loja interna seguem seu contrato existente.

Para integração, registre primeiro os grants existentes das funções listadas no candidato. Aplique o candidato de revogação e confira a resposta para os papéis anônimo e autenticado. Confira o acesso ao link canônico e a importação JSON na versão web. Publique a versão revisada em Produção antes de preparar Teste com a configuração própria. A revogação preserva funções, tabelas e registros. Para reverter, restaure a versão web anterior e somente os grants registrados para esse destino.

O fluxo de acesso anterior ao onboarding, o convite opcional pós-compra e a recuperação comercial integral não estão neste pacote. Os rascunhos privados e os mecanismos de conferência continuam disponíveis. A homologação com provedores externos e Mercado Pago sandbox segue pendente.

## Auditoria dos componentes

A limpeza remove do cliente o cadastro comercial separado, o adaptador de pedido comercial, o adaptador de exibição educacional, os sinalizadores da vitrine, a lógica de instalação ligada à antiga visita comercial e o renderer exclusivo da rota independente. O link canônico válido passa direto ao fluxo de autenticação sem abrir o guia de instalação. O guia regular continua com seu comportamento anterior.

Os candidatos históricos continuam versionados como referência de integração. O script de retirada verifica a existência de cada assinatura antes de revogar os grants. A presença de um candidato no Git não comprova sua instalação. A revisão do destino deve conferir as ACLs efetivas, incluindo eventuais grants de papéis personalizados. O classificador interno de pedidos usado pela Edge financeira fica fora da revogação.

A importação V2 continua oferecendo conferência e recuperação privada com as validações atuais. A rotina ainda não executa recuperação comercial automática. O acesso a links continua sujeito ao onboarding e às permissões vigentes da loja.

## Importação de imagens autorizadas

A seleção usa os complementos aprovados. O cliente copia JPEGs pelo upload existente da loja e a RPC de promoção exige o número aprovado de imagens, caminhos distintos e objetos recentemente reservados pelo titular. O banco confere propriedade e existência dos objetos. A leitura dos bytes sai do acervo aprovado, e o banco não recalcula o hash dos bytes que chegam ao Storage. A confirmação grava um cadastro inativo com estoque zero.

A ordem de implantação do recurso é conferir os guards e as tabelas existentes, instalar ou revisar os candidatos de promoção, seleção e prévia de imagem e, após ensaio de Storage no destino isolado, conceder execução das três funções a authenticated. A promoção usa a assinatura `(uuid,text[])`. Se a assinatura anterior tiver sido habilitada no destino, revogar sua execução no mesmo ciclo coordenado antes de abrir a nova. Para reversão, revogar os grants novos e voltar à versão anterior do cliente. Preservar os produtos e as imagens já vinculadas.

Promoções, custos, listas de visibilidade, parcelamento e configurações globais continuam fora da gravação. A cópia não deve ser apresentada como restauração integral do backup.

O importador também baixa do Storage cada JPEG recém-enviado e compara tamanho e SHA-256 com o conteúdo aprovado antes de solicitar a gravação. Essa checagem é executada no cliente. A validação de propriedade, existência e quantidade permanece na RPC.
