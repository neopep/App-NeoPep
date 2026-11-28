# Consolidação da revisão privada e conferência JSON

A branch `desenvolvimento/consolidacao-revisao-importacao` usa `011d43e` para reaproveitar a revisão documental e o backup V2 da base `a998aff`. As versões servidas de `shop.js` corresponderam a `a998aff` em Produção e `9324258` em Teste. O candidato preserva a frente da vitrine em `086e0b6` como dependência para consolidação pontual. O plano obrigatório está no histórico financeiro e foi conferido na revisão `b6dcc7e`.

## Conferência de catálogo

O botão Importar produtos (JSON) abre o seletor nativo em Loja → Gerenciar, junto à exportação. A comparação só lê o manifesto V2 autorizado pelo servidor. O navegador verifica o arquivo selecionado, mostra novos e existentes e destaca registros inválidos ou duplicados. Produtos válidos continuam pendentes de revisão. Preço, estoque, regra de visibilidade, identificação e contagem de fotos aparecem na conferência privada. Hashes e referências de imagem usam o validador V2 existente. A conferência informa a quantidade de promoções e a presença de metadados opcionais de parcelamento. O significado e a aplicação de políticas financeiras continuam na frente reservada.

O arquivo não entra no catálogo nem na Central de Pareceres automaticamente. A prévia indica o responsável cadastrado na mesma designação de revisão documental. O parecer, a autorização de exposição individual e uma eventual restauração persistente exigem controles próprios. A conferência não envia o arquivo nem consulta URLs ou imagens informadas no JSON.

## Designação e procedimento

A interface consulta o servidor ao abrir as configurações administrativas. O endpoint existente valida a sessão e usa `NEO_AUTH_ADMIN_IDS` antes de solicitar as opções. Somente administradores atuais aparecem e o principal pode escolher a própria conta. A persistência, as verificações de versão e o histórico continuam no módulo existente. O navegador recebe os candidatos elegíveis para designação e o estado atual. A configuração protegida fica no servidor.

A extensão [designation-options.sql](designation-options.sql) depende do esquema e da função original de designação. Produção tinha a RPC de backup V2 e ainda não apresentava o esquema de revisão. Teste apresentava o esquema e a RPC de designação, mas não a RPC de backup V2. Revisar separadamente os pré-requisitos de cada ambiente. Em instância isolada, aplicar primeiro os candidatos de revisão em sua ordem documentada e então a extensão de opções. Onde a designação já existir, conferir a assinatura e guardar a definição anterior antes da substituição. O endpoint atualizado deve ser promovido junto com a SQL compatível. Manter as permissões de execução existentes.

Nenhuma migração foi aplicada nesta branch. O rollback do painel consiste em voltar ao artefato anterior. O rollback da extensão restaura apenas a definição anterior de `neo_review_private.designation` via `CREATE OR REPLACE`, preservando vínculos e histórico. A seleção anterior permanece válida. A prévia JSON não deixa gravações no catálogo para reverter.

Antes da integração coordenada, conferir novamente os pontos de corte financeiro de Produção e Teste, revisar os diffs compartilhados de frontend e repetir a homologação isolada com materiais fictícios. A ativação pública, a aprovação de elegibilidade e a validação final de pagamentos continuam pendentes. Preservar o gate de deploy desta branch durante a revisão.

## Homologação isolada

`tests/private-inventory-import-browser.cjs` usa Playwright e Chromium para acionar o seletor de arquivos e conferir a prévia em desktop e celular emulado. As requisições ficam interceptadas; o catálogo e a sessão administrativa são fictícios. O teste SQL de designação usa PostgreSQL isolado via PGlite. A ativação conjunta da função Edge, do painel e das RPCs continua pendente no ambiente autorizado.
