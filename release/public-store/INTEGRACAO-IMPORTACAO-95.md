# Importação privada e continuidade da vitrine

## Importação privada

Em **Loja → Gerenciar**, selecione o backup V2 original em **Conferir produtos (JSON)** e clique em **Consultar importação revisada**. Selecione os itens autorizados e confirme **Importar seleção como rascunho privado**. Os resultados aparecem por item e os últimos 100 rascunhos ficam disponíveis em **Rascunhos privados**.

O servidor exige sessão administrativa ativa, comprovante compatível com o SHA-256 informado e a mesma projeção de ID, nome, categoria e descrição. A classificação original integra o hash do comprovante. A classificação atual é recalculada a partir do catálogo e dos rascunhos. A gravação usa exclusivamente os valores arquivados, revalida o parecer vigente e exige autorização privada, específica do item e daquele parecer. O SHA-256 enviado pelo navegador identifica o comprovante e a projeção arquivada limita o que pode ser gravado. O arquivo bruto, valores financeiros, estoque, configurações, listas privadas e imagens ficam no aparelho.

O rascunho está em `neo_review_private.catalog_import_drafts`. Essa separação permite recuperar os campos documentais sem inventar preço ou estoque para preencher as exigências da tabela comercial. A lista de gerenciamento consulta esse armazenamento. Para transformar um rascunho em produto comercial, ainda será preciso um fluxo explícito de cadastro com valores confiáveis e autorização independente de venda. Registros existentes e rascunhos anteriores são preservados.

## Cadastro e galeria

A entrada atual de loja usa o Auth existente. Após a autenticação, no contexto da vitrine, a tela de preparação oferece o cadastro comercial e a entrada voluntária no onboarding original. A inscrição é idempotente, exige e-mail confirmado e vincula o marcador ao próprio ID da sessão. Nenhum perfil do aplicativo ou permissão de compra é criado nessa inscrição. O onboarding completo mantém suas telas e verificações originais.

O candidato de galeria serve até seis cópias JPEG revistas por produto, com até 192 KiB cada. Utilize apenas cópias verificadas, reencodificadas e sem metadados pessoais. A autorização expira e é associada ao snapshot aprovado; restringir ou revogar a divulgação do produto remove sua galeria das consultas seguintes. As políticas e os buckets privados atuais não são alterados. A revogação não recolhe cópias já recebidas enquanto estavam autorizadas.

## Integração coordenada

1. Em banco descartável, confira os contratos de `neo_review_private.assert_review_session()`, `documents`, `history`, `json_intakes` e `public.neo_admin_access()` instalados. Aplique [catalog-import-candidate.sql](../private-human-review/catalog-import-candidate.sql). Teste com itens fictícios. Todo candidato é instalado com as funções externas revogadas.
2. Para validar a importação no ambiente descartável, conceda `EXECUTE` a `authenticated` exclusivamente sobre `public.neo_private_catalog_import(uuid,text,jsonb,uuid[],bigint,text)` e `public.neo_private_catalog_drafts(uuid)`. Use um operador de banco autorizado para registrar em `catalog_import_authorizations` uma autorização por documento, parecer, produto, evidência e validade. O parecer documental não cria esse registro.
3. Aplique [commercial-account-candidate.sql](commercial-account-candidate.sql) somente após verificar se o marcador da versão anterior já existe no destino. Se já existir, compare os contratos e incorpore apenas a função nova e as revogações necessárias. Conceda `EXECUTE` sobre `public.neo_enroll_commercial_account(uuid)` a `authenticated` somente para o ensaio autorizado. Exercite signup, confirmação de e-mail, retorno por PKCE e conclusão do onboarding com o mesmo usuário.
4. Depois do candidato informativo e do wrapper já versionados, aplique [verified-gallery-candidate.sql](verified-gallery-candidate.sql). Verifique a autorização separada das cópias JPEG antes de qualquer carregamento. No ensaio isolado, conceda `EXECUTE` sobre `public.neo_public_shop_gallery(uuid)` a `anon`. Mantenha a chave de ativação pública desabilitada nos ambientes publicados até revisão e autorização.
5. Revise [commercial-order-candidate.sql](commercial-order-candidate.sql) contra a versão efetiva de `public.neo_shop` e a ordem dos locks do pacote financeiro. A função candidata chama o checkout existente na mesma transação, revalida a autorização independente de venda para cada item efetivamente encomendado e registra a origem comercial. Uma negativa reverte o pedido e seus efeitos locais. A revogação também bloqueia tentativas de retomada pela função candidata. A consulta restrita ao dono retorna somente ID e estado persistido. O ensaio usa um checkout simulado.
6. Mantenha as duas funções comerciais de pedido sem grants até concluir a ligação do cliente e a integração financeira. A geração ou retomada do link de pagamento precisa revalidar a origem e a elegibilidade no contrato do servidor. O callback comercial deve consultar o estado persistido usando a mesma conta. A vitrine ainda não chama essas funções nem oferece iniciar compra. Preserve os webhooks, o checkout interno e o caminho atual de acompanhamento.

## Reversão

Revogue os grants acima e mantenha `publicStoreEnabled: false`. Preserve rascunhos e registros de auditoria para a decisão de retenção. Uma reversão de código pode retornar ao commit anterior sem apagar tabelas. Nenhum preço, estoque, promoção, ordem, pagamento, política de Storage ou produto comercial sofre alterações pelos candidatos novos.

## Complementos do backup privado

O painel de conferência exibe preço, estoque, visibilidade, destaque, nome de pagamento, parcelamento presente e prévias compatíveis das imagens verificadas no backup. As prévias são locais. A recuperação disponível nesta etapa grava preço e estoque em uma tabela privada vinculada ao rascunho. Imagens e configurações podem ser conferidas no arquivo e continuam fora da recuperação efetiva.

Aplique `catalog-complements-candidate.sql` depois de `catalog-import-candidate.sql`. O operador registra em `catalog_complement_authorizations` a autorização individual com evidência independente, validade, parecer e SHA-256 do JSONB canônico com os campos `price_cents` e `stock`. A função confere o comprovante, o último parecer e o hash dos valores. Valores divergentes e campos extras são recusados. Uma recuperação idêntica pode ser repetida sem nova escrita. A mesma função não sobrescreve os valores gravados anteriormente.

Para o ensaio isolado, conceda execução de `public.neo_private_recover_catalog_complement(uuid,uuid,text,jsonb)` a `authenticated`. Para reverter, revogue a execução e mantenha as evidências e os valores já preservados até decisão de retenção.

A ordem consolidada é pré-requisitos da revisão privada, importação, complementos, conta comercial, projeção verificada, wrapper informativo, galeria e candidato de pedido. Os grants continuam fechados por padrão. A integração do pagamento comercial ainda depende do contrato efetivo de geração e retomada da frente financeira.

Por último, aplique `commercial-payment-guard-candidate.sql`. Ele fornece ao servidor a classificação pelo proprietário, pela origem persistida e pela elegibilidade vigente. A função não cria links. A frente financeira deve integrar a checagem na operação efetiva de claim, respeitando os locks existentes, antes de gerar ou devolver qualquer URL já gravada. Somente o papel de serviço deve receber execução após a revisão. Para o retorno comercial, consulte `neo_commercial_order_status` na sessão do proprietário. O fluxo interno conserva o contrato atual.
