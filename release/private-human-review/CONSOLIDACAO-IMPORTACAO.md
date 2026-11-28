# Consolidação da revisão privada e conferência JSON

A branch `desenvolvimento/consolidacao-revisao-importacao` usa `011d43e` para reaproveitar a revisão documental e o backup V2 da base `a998aff`. As versões servidas de `shop.js` corresponderam a `a998aff` em Produção e `9324258` em Teste. O candidato preserva a frente da vitrine em `086e0b6` como dependência para consolidação pontual. O plano obrigatório está no histórico financeiro e foi conferido na revisão `b6dcc7e`.

## Conferência de catálogo

O botão Importar produtos (JSON) abre o seletor nativo em Loja → Gerenciar, junto à exportação. A comparação só lê o manifesto V2 autorizado pelo servidor. O navegador verifica o arquivo selecionado, mostra novos e existentes e destaca registros inválidos ou duplicados. Produtos válidos continuam pendentes de revisão. Preço, estoque, regra de visibilidade, identificação e contagem de fotos aparecem na conferência privada. Hashes e referências de imagem usam o validador V2 existente. A conferência informa a quantidade de promoções e a presença de metadados opcionais de parcelamento. O significado e a aplicação de políticas financeiras continuam na frente reservada.

Após a prévia íntegra, o administrador pode encaminhar à central um comprovante explícito de até 100 produtos, desde que haja responsável ativo. O comprovante contém os campos permitidos de identificação e descrição. A prévia não consulta URLs do JSON e o envio mantém o backup, fotos, custos e membros de listas no aparelho. A central mostra o comprovante junto aos documentos e usa o fluxo de parecer e histórico do mesmo responsável. O parecer não altera o catálogo e não decide elegibilidade comercial.

## Designação e procedimento

A interface consulta o servidor ao abrir as configurações administrativas. O endpoint existente valida a sessão e usa `NEO_AUTH_ADMIN_IDS` antes de solicitar as opções. Somente administradores atuais aparecem e o principal pode escolher a própria conta. A persistência, as verificações de versão e o histórico continuam no módulo existente. O navegador recebe os candidatos elegíveis para designação e o estado atual. A configuração protegida fica no servidor.

A extensão [designation-options.sql](designation-options.sql) depende do esquema e da função original de designação. Produção tinha a RPC de backup V2 e ainda não apresentava o esquema de revisão. Teste apresentava o esquema e a RPC de designação, mas não a RPC de backup V2. Revisar separadamente os pré-requisitos de cada ambiente. Em instância isolada, aplicar primeiro os candidatos de revisão em sua ordem documentada e então a extensão de opções. Onde a designação já existir, conferir a assinatura e guardar a definição anterior antes da substituição. O endpoint atualizado deve ser promovido junto com a SQL compatível. Manter as permissões de execução existentes.

Nenhuma migração foi aplicada nesta branch. O rollback do painel consiste em voltar ao artefato anterior. O rollback da extensão restaura apenas a definição anterior de `neo_review_private.designation` via `CREATE OR REPLACE`, preservando vínculos e histórico. A seleção anterior permanece válida. A prévia JSON não deixa gravações no catálogo para reverter.

Antes da integração coordenada, conferir novamente os pontos de corte financeiro de Produção e Teste, revisar os diffs compartilhados de frontend e repetir a homologação isolada com materiais fictícios. A ativação pública, a aprovação de elegibilidade e a validação final de pagamentos continuam pendentes. Preservar o gate de deploy desta branch durante a revisão.

## Homologação isolada

`tests/private-inventory-import-browser.cjs` usa Playwright e Chromium para acionar o seletor de arquivos e conferir a prévia em desktop e celular emulado. As requisições ficam interceptadas; o catálogo e a sessão administrativa são fictícios. O teste SQL de designação usa PostgreSQL isolado via PGlite. A ativação conjunta da função Edge, do painel e das RPCs continua pendente no ambiente autorizado.

## Comprovante JSON e rastreabilidade

[json-intake.sql](json-intake.sql) acrescenta uma tabela privada com RLS, duas RPCs sem grants de execução e um bloqueio de alteração do documento do comprovante. O servidor exige sessão administrativa e designação ativa para registrar, revalida a estrutura e descarta campos fora da lista permitida. Registra autor, data, SHA-256 informado pelo navegador para o backup integral e SHA-256 calculado no servidor sobre a projeção arquivada. Como o backup bruto fica no aparelho, seu hash é uma referência declarada para futura comparação. Reenvios idênticos retornam o mesmo documento. O parecer exige o responsável atual, a versão e o hash arquivado e a revisão do histórico.

[json-intake-activate.sql](json-intake-activate.sql) habilita somente as duas RPCs do comprovante para o papel autenticado após aprovação e homologação dos pré-requisitos. [json-intake-rollback.sql](json-intake-rollback.sql) reverte a extensão quando estiver vazia, preservando o módulo PDF. Com comprovantes registrados, o rollback estrutural é bloqueado. Revogue as RPCs de comprovante e recoloque o frontend anterior enquanto a retenção dos registros é revisada.

### Produção

Partir da referência `a998aff`, que tem o backup V2. O esquema privado de revisão estava ausente na auditoria anterior. Preparar a base de revisão, designação, registro, parecer e arquivo em pacote dormente, seguida de `designation-options.sql` e `json-intake.sql`. Executar a instalação base em transação com os grants finais revogados. Antes de qualquer ativação, verificar a definição do administrador principal no serviço, o endpoint de designação, retenção, rollback e sessão de cada perfil. A ativação do comprovante é separada da ativação da vitrine.

### Teste

Partir da referência `9324258`. O esquema de revisão já existia com execução revogada, e a RPC V2 estava ausente na auditoria anterior. Verificar assinaturas e grants, evitar recriar as tabelas instaladas e preparar somente a configuração V2 compatível e as extensões de opções e comprovante. A homologação de sessão e função Edge exige autorização nesse ambiente. Não aplicar o pacote financeiro de Produção em Teste nem vice-versa.

## Revisão da vitrine `086e0b6`

O worktree destacado executou 44 testes de isolamento, cadastro e retorno. A vitrine restringe a montagem a loopback, não carrega no HTML de Produção e não chama checkout. O cadastro simplificado mostrado pela prévia ainda é um protótipo, com ponte de Auth e onboarding para ensaio local. O retorno testado usa pedidos simulados e separa respostas de contas diferentes, pedidos ausentes ou divergentes e sinais contraditórios na URL. Ainda faltam a abertura por servidor para itens autorizados, prova de elegibilidade vinculada à versão, entrega autorizada de imagens, continuidade comercial e homologação do retorno público. A revisão documental não concede nenhum desses acessos.

Para consolidar, comparar os trechos de `dist/shop.js`, `src/cloud.js`, HTML e cache com os dois candidatos financeiros. Transportar somente os adaptadores de catálogo e Auth, a montagem da vitrine e as verificações de leitura do retorno que tiverem contrato compatível. A API de cotação, as políticas de parcelamento, os limites por produto e a apresentação das condições efetivas devem vir da frente financeira após sua homologação. O checkout, o webhook, os links atuais e os gates financeiros ficam sob seus contratos existentes. Conferir o hash dos arquivos de pagamento e o catálogo de RPCs de cada ambiente antes de uma publicação coordenada.

O ensaio do seletor também liga o botão de encaminhamento à RPC real num PostgreSQL descartável. A identidade e o manifesto de catálogo são simulados, e o banco arquiva e devolve o comprovante real. Os dois tamanhos de tela passaram. Os testes SQL separados cobrem ausência de grant antes da ativação, reenvio idempotente, recusa de substituir um comprovante por PDF, parecer com hash incorreto, revogação da designação e rollback com e sem registros.

## Registro da instalação em Teste — 28/11/2026

CI independente do candidato `be49ea9`: [execução 46195743217](https://github.com/neopep/App-NeoPep/actions/runs/46195743217), 647 aprovados, zero falhas, um ignorado, build e check aprovados.

No projeto de Teste `qnuluspqfazdppciermw`, a migração remota `private_review_receipt_dormant_staging` aplicou as extensões `designation-options.sql` e `json-intake.sql` numa transação, com pré-condições de ausência de registros e ausência de permissões de execução. Mantidos os grants revogados; nenhuma ativação. As duas observações SQL sobre compartilhamento do advisory lock com alterações administrativas existentes foram corrigidas nos comentários do SQL aplicado: esse compartilhamento não foi confirmado na consulta ao schema neo_private. A concorrência com revogação de administrador deve ser validada antes de habilitar as funções.

Verificação independente após a migração: seis tabelas privadas com RLS, nove wrappers RPC, zero funções executáveis por anon/authenticated/service_role, zero documentos, zero comprovantes e zero responsáveis designados. Advisor relacionado: INFO de RLS sem policy, esperado para tabelas privadas sem acesso direto. A função Edge, a sessão real, a política de retenção e a validação de concorrência continuam pendentes. Não houve alteração do catálogo, backup V2, checkout, Mercado Pago, Produção, branches financeiras ou Vercel. A RPC V2 de Teste ainda é pré-requisito não instalado. A loja pública e a gravação de produtos continuam fora desta instalação.

## Produção — preparação da estrutura privada (28/11/2026)

Migração `private_document_review_dormant_production` aplicada no projeto `cpslafpzjtbpmoxxysaa`, em transação, com os oito candidatos SQL da revisão e dos comprovantes. Nenhum GRANT de execução foi habilitado. Verificação posterior: 6 tabelas com RLS, 9 wrappers RPC, 0 funções acessíveis aos papéis anon/authenticated/service_role, 0 documentos, 0 comprovantes e 0 responsáveis. Backup V2 existente e permissão de execução autenticada preservados. Advisor relacionado: INFO de RLS sem policy, esperado para acesso direto bloqueado. Os comentários sobre compartilhamento de lock com operações administrativas foram tratados como não verificados, conforme registro de Teste. Produção e Teste agora têm a estrutura privada dormente. Não houve deploy do frontend ou Edge, concessão de acesso real, alterações financeiras ou restauração de catálogo. A ativação ainda depende de homologação de sessão, revogação concorrente e retenção documental. O módulo não autoriza comercialização.

## Produção — ativação parcial de leitura privada (28/11/2026)

Migração `private_review_readonly_session_guard_production` aplicada. Habilitados somente os wrappers status, register e history e suas funções privadas correspondentes para authenticated. As funções passaram a verificar também o session_id do JWT contra auth.sessions, usuário correspondente e not_after. A transação verificou status e lista vazia sob papel authenticated com claims simulados a partir de uma sessão administrativa existente, e rejeitou session_id inexistente. Isso não constitui teste HTTP com JWT real. Consulta posterior confirma 3 RPCs habilitadas, 0 grants para anon/service_role, schema privado sem USAGE para authenticated, nenhum documento/responsável, backup V2 preservado. Advisor relacionado: INFO de RLS sem policy. Arquivos de ativação e revogação de leitura registrados nesta branch. Permanecem bloqueadas as outras seis RPCs, incluindo designação e gravação. Edge e frontend não publicados. A retenção documental e concorrência de revogação ainda exigem validação. Nenhum produto ou configuração comercial alterado; Teste, Mercado Pago e branches financeiras preservados.

## Produção — função de designação privada publicada (28/11/2026)

Migração `private_review_designation_session_production` aplicada com o candidato `designation-session.sql`. Nova RPC vinculada a sessão ativa, com locks de leitura nas linhas de sessão e de associação administrativa durante a designação. Executável exclusivamente por service_role, sem grants para authenticated/anon; wrapper anterior permanece bloqueado. O teste SQL sob service_role confirmou opções iniciais, operação nula sem mudança e rejeição de sessão inexistente. Não testou a sessão HTTP real nem a concorrência com alterações administrativas; nenhuma conta foi designada. Edge `private-review-designation` versão 1, ACTIVE, verify_jwt=true, publicada no projeto de Produção. Valida identidade pelo Auth, allowlist `NEO_AUTH_ADMIN_IDS`, session_id e associação administrativa. A configuração protegida não foi lida nem modificada. Painel ainda não publicado; designação real deve ser realizada pela sessão do administrador principal. Arquivo/parecer/comprovante e comercialização permanecem bloqueados. Não houve deploy Vercel ou alteração da frente financeira. CI do candidato 48ff0c6 iniciada: 46196810465.
