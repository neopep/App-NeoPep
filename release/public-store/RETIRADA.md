# Retirada da loja pública

A branch parte de `4ac9ce7`. A URL antiga reaproveita o link canônico e o fluxo autenticado. A rota antiga não consulta o catálogo. O acesso e as permissões da loja interna seguem seu contrato existente.

Para integração, registre primeiro os grants existentes das funções listadas no candidato. Aplique o candidato de revogação e confira a resposta para os papéis anônimo e autenticado. Confira o acesso ao link canônico e a importação JSON na versão web. Publique a versão revisada em Produção antes de preparar Teste com a configuração própria. A revogação preserva funções, tabelas e registros. Para reverter, restaure a versão web anterior e somente os grants registrados para esse destino.

O fluxo de acesso anterior ao onboarding, o convite opcional pós-compra e a recuperação comercial integral não estão neste pacote. Os rascunhos privados e os mecanismos de conferência continuam disponíveis. A homologação com provedores externos e Mercado Pago sandbox segue pendente.
