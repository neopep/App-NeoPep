# Verificação da base ativa do Connect AI em Produção

Consulta de 2 de dezembro de 2026, horário de Brasília. O Cloudflare
confirmou o deployment `d7a71a4c-dd7e-488f-a30c-f53b296a794a` com 100% do
tráfego na versão `73a2ad20-93e8-4b9a-a487-b6772b09cbe3` e 36 bindings.
A versão anterior registrada é `f6fbc756-10dd-4bad-8fac-ec1ae5bcf38c`.

`modules.sha256.json` registra os 37 módulos do conteúdo ativo, com tamanho
e SHA-256 dos bytes de cada parte, excluídos cabeçalhos e separadores MIME.
Não contém código, valores de bindings nem credenciais. Para comparar uma
exportação dos módulos ativos, execute a partir da raiz:

```sh
node release/connect-ai/production-v49/compare-modules.mjs CAMINHO_DA_EXPORTACAO
node integrations/campaign-mcp/tests/manual/production-oauth-smoke.mjs
```

A comparação retorna erro se algum módulo presente na v49 faltar ou divergir.
Use o manifesto antes de aplicar mudanças para verificar a base da exportação.
Após alterações intencionais, confira separadamente a lista de divergências
esperadas e o inventário dos bindings. O smoke público confirma metadados
OAuth e resposta 401 sem sessão. Ele não confirma consentimento, renovação
efetiva ou catálogo após login.

## Estado da integração

- O Worker ativo contém `plannedLocal` na entrada e nos módulos de editor.
  A inspeção não encontrou `notifications/tools/list_changed` nesses módulos.
  O campo ainda requer validação no catálogo autenticado e no cliente.
- A candidata pública de Campanhas em `b76bc9ecf55e88170bb83625b74d5a48630f3821`
  tem 16 módulos de mesmo hash, 7 de hash diferente e 14 sem arquivo no
  mesmo caminho da árvore `integrations/campaign-mcp/src`. O ZIP local de
  Produção é 1.0.5. Essa candidata serve para validar os contratos locais.
- O GitHub retornou 404 para o repositório privado com as conexões
  disponíveis. A branch de agenda e os SHAs de agenda, consolidação e
  administração informados não foram localizados no repositório principal.
  O checkpoint V47 solicitado também não está na candidata pública.
- Permanecem pendentes a validação autenticada de agenda e mídia, a
  integração da administração privada e a revisão da versão instalada do
  Windows e das migrações. Nesta rodada não houve deploy, alteração de banco,
  mudança de gates, comando Windows, push de notificação ou envio.

## Retomada e reversão

Obter acesso de leitura ao repositório privado ou uma exportação autorizada
das fontes, configuração sem valores secretos e lockfiles da v49. Localizar
a agenda e a administração pelos SHAs informados. Conferir o manifesto e
integrar seletivamente sobre a base exata da v49. Usar o mesmo host OAuth
para o smoke autenticado e a atualização do catálogo sem revogar a sessão
por padrão. Exercitar a nova data de rascunho, remoção da data e revisão
antiga nas campanhas técnicas, sem confirmar operações que criem envios.

Antes de qualquer publicação, registrar a versão ativa novamente e
confirmar pré-requisitos SQL e rollback com os fingerprints atuais.
Se uma futura publicação exigir reversão do Worker, retornar à versão v49
anotada acima, desde que continue sendo a base anterior confirmada.

## Resultados desta rodada

- A Vercel retornou READY para o domínio oficial no deployment
  `dpl_5o9Tp51QG1FQch4rH96BmCvAsDUN`, commit
  `5abc023caf8ef22b034c34554f11ebbc5c368e93`.
- O registro remoto de migrações inclui
  `connect_ai_whatsapp_planned_local`, `connect_ai_media_parts_and_expiry`,
  `connect_ai_mcp_default_destination`, `connect_ai_wa_draft_destinations`
  e `connect_ai_wa_campaign_destinations_batch`. A listagem confirma
  instalação registrada. Os fingerprints SQL não foram recalculados.
- Na candidata pública, build e check passaram. App: 760/762.
  Falhas da base verificada: ausência de `api/location-observe.js`
  e expectativa de link canônico do produto.
- MCP: 196/197, sem falhas e com um ensaio concorrente omitido por padrão.
  Ao solicitar o ensaio concorrente e o de retenção com PostgreSQL Docker,
  ambos foram bloqueados antes da execução pela ausência da imagem fixada.
  O download do digest fixado falhou por falta de espaço no armazenamento
  Docker. As versões locais com fixtures SQL seguem cobertas na suíte.
- Os ZIPs locais foram reproduzidos e conferidos pelo verificador do
  repositório. Seu resultado não valida o ZIP 1.0.13 informado.

## Nova execução dos ensaios PostgreSQL

Os ensaios de retenção e de aprovação concorrente aceitam um PostgreSQL
descartável já provisionado em localhost. O comportamento padrão dos testes
continua usando o contêiner fixado para esses ensaios. Para executar sem
Docker, use duas instâncias PostgreSQL locais isoladas com autenticação de
teste e bancos vazios chamados `neo_fixture_approval` e
`neo_fixture_retention`, respectivamente. Use instâncias distintas porque
os conjuntos de dados de teste criam roles no nível do cluster.

```sh
NEO_LOCAL_POSTGRES_RACE=1 \
NEO_LOCAL_POSTGRES_FIXTURE_URL=postgres://postgres@127.0.0.1:55483/neo_fixture \
node --test integrations/campaign-mcp/tests/production-app-operation.test.mjs
NEO_RETAINED_POSTGRES_RACE=1 \
NEO_LOCAL_POSTGRES_FIXTURE_URL=postgres://postgres@127.0.0.1:55484/neo_fixture \
node --test integrations/campaign-mcp/tests/app-rich-copy.test.mjs
```

O ensaio de aprovação passou em duas conexões PostgreSQL distintas, com
o mesmo recibo e apenas uma execução nativa. O ensaio de retenção confirmou
que a cópia continua válida após a remoção da origem sintética. Resultado
dos arquivos executados: 5/5 e 3/3. As bases eram descartáveis, sem acesso
ao banco ou ao Storage de Produção.

Foram removidos cache npm e artefatos locais regeneráveis. O Docker, com
driver VFS, excedeu o espaço disponível ao copiar a imagem PostgreSQL
pré-existente para um contêiner. O PostgreSQL local evitou essa cópia.
Imagens e volumes do Docker foram preservados.

A verificação direcionada no commit publicado `5abc023c` passou 4/4.
A ausência de `api/location-observe.js` e o link canônico apontando para
Teste são diferenças da candidata pública. As duas falhas não são
regressões verificadas no commit publicado.

O repositório privado ainda retorna 404 para o conector GitHub e para a
conta atual do Git. O ZIP 1.0.13 não foi localizado nas áreas de anexos e
downloads desta sessão. A consolidação, a atualização do ZIP, o diagnóstico
autenticado da consulta do ticket e a comparação das sete ferramentas
continuam pendentes. A próxima entrada necessária é o acesso de leitura ao
repositório privado e ao artefato, ou o fornecimento de uma exportação
autorizada com os commits, o ZIP e seu hash.
