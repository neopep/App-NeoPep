# Cadastro comercial e convite pós-compra

A base é o deployment oficial READY `dpl_7Qo5JwWeVhvNfUvLgKsjZQkFTwKR`, commit `09d24b82bfbc5df06529b18a5d8570153bb444b8`. A branch `main` consultada estava em `db313cf5be06a89f98dcef54d9e3ac09f929e43c` e não continha a mesma revisão.

O link privado seleciona o cadastro já existente e dispensa a orientação de instalação durante a jornada comercial. A mesma sessão Supabase abre o produto pelo catálogo autorizado. O destino fica na sessão do navegador e, no cadastro por e-mail, também pode ser recuperado no callback da conta que o registrou. Os redirecionamentos de Auth permanecem nas URLs configuradas.

O aceite comercial continua sujeito ao consentimento `terms` já existente. O cadastro pode registrar esse aceite depois de autenticar a conta. Uma decisão anterior recusada ou revogada exige confirmação explícita. O checkout continua validando termos, visibilidade, preço, disponibilidade e pedido no servidor. A jornada comercial não concede consentimento de saúde nem marca o perfil como completo.

O convite em Meus pedidos usa o pedido da conta retornado pela RPC da Loja. O convite também aparece para pedidos sem pagamento. O aviso de pagamento confirmado exige `paid` e ambiente `production`, ou `test_paid` e ambiente `test` no Supabase de Teste. Parâmetros de retorno não confirmam pagamento. “Começar minha evolução” abre as boas-vindas do onboarding existente. “Agora não” mantém os pedidos visíveis.

Build, check e empacotamento passaram. Dos 126 testes selecionados, 124 passaram. As duas falhas de testes de importação JSON também ocorreram na revisão oficial em checkout separado. O importador, exportador, checkout, webhook, Connect AI, cookies e produtos foram preservados. Nenhuma cobrança ou alteração remota executada.

O Supabase Teste estava com novos cadastros desativados. Produção estava com confirmação automática de e-mail. As configurações de Auth foram preservadas. A validação de cadastro com SMTP e a confirmação autenticada de pagamento fictício em Teste continuam pendentes. O gate de release permanece pendente. O deploy em Produção e o deploy posterior em Teste não foram executados.
