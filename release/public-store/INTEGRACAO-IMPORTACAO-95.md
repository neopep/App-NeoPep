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
6. Aplique `commercial-payment-guard-candidate.sql` por último. Em homologação conceda ao papel de serviço execução de `neo_shop_commercial_payment_route(uuid,uuid)`. Configure a Edge existente com `SHOP_COMMERCIAL_PAYMENT_ENABLED=true` e confirme o guard antes de conceder a `authenticated` a execução de `neo_commercial_order(uuid,jsonb)`. Habilite `publicStoreEnabled` e `commercialCheckoutEnabled` somente no ambiente isolado autorizado.

## Recuperação e auditoria

A ordem completa é revisão privada → importação → complementos → conta comercial → projeção verificada → wrapper informativo → galeria → pedido comercial → guard de pagamento. Os novos candidatos deixam os grants fechados.

Em Loja → Gerenciar, um rascunho revisado permite autorizar ou revogar complementos pelo identificador da evidência. O operador provisiona primeiro a evidência verificada em `catalog_verified_evidence` com produto, parecer, validade e SHA-256 do JSONB canônico. O responsável designado pode efetivar a autorização e a transação grava autor, ação, evidência e horário. Para o ensaio, conceda a `authenticated` execução de `neo_private_manage_catalog_complement(uuid,uuid,uuid,boolean)` e `neo_private_recover_catalog_complement(uuid,uuid,text,jsonb)`. A autorização de importação inicial e a elegibilidade de venda continuam sob responsabilidade do operador.

O conteúdo recuperável inclui `price_cents` e `stock`, com opção de incluir `payment_name` e até seis imagens JPEG de até 192 KiB por imagem. A opção ampliada precisa de hash próprio. Os bytes ficam no rascunho privado. Imagens incompatíveis, permissões de visibilidade, destaques, promoções, custos e parcelamento permanecem fora da gravação. Uma recuperação anterior é preservada. A autorização documental é independente da autorização de venda.

## Pagamento e reversão

A página mantém o checkout existente para o fluxo interno. O contexto comercial chama a criação de pedido verificado. A Edge existente classifica o pedido pelo dono e pela origem, revalida antes de gerar ou devolver uma URL gravada e revalida depois de salvar a URL nova. O callback comercial volta à loja com o ID do pedido. A confirmação vem da consulta autenticada dos pedidos. A versão interna conserva o callback anterior. O checkout na interface ainda passa pelas permissões e pelo onboarding já exigidos pela loja.

Homologue com credenciais de sandbox próprias da operação, incluindo pedido com itens mistos, revogação durante a ida ao provedor, pagamentos pendentes e já liquidados, retorno com login expirado e cotação com o pacote de parcelamento de destino. A checagem e o provedor são operações separadas. Uma URL entregue enquanto autorizada continua sujeita ao ciclo do provedor. Nenhum webhook foi alterado.

Para reverter a abertura, desligue as chaves web e revogue a criação de novos pedidos comerciais. Mantenha a Edge com o guard ativo enquanto existirem pedidos comerciais que possam receber ou reutilizar links. Revise e encerre esses links no provedor antes de remover o guard. Para reverter a recuperação de backup, revogue as duas RPCs de complementos e preserve rascunhos e auditoria conforme a retenção aplicável.
