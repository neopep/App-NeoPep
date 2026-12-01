# Etapa 004 · Minha alimentação

Base local `db313cf5be06a89f98dcef54d9e3ac09f929e43c`, HEAD de `main` consultado antes da implementação. O HEAD de `staging/permanente` era `0970ae6b7c7d846915f98f4582780382c71a80e9`. A especificação histórica está na PR #40, revisão `23bae6fd085005c0429c69e4394223fc49b4a551`. A branch tem bloqueio explícito de autodeploy.

| Etapa | Entrega local |
|---|---|
| 004.01 | Home, navegação, temas, Supabase Auth, consentimentos, exclusão de conta e pipeline reutilizados. Alimentos cadastrados manualmente. A redistribuição da TBCA/TACO depende da confirmação de licença, fonte e versão. |
| 004.02 | Diário por data local, refeições personalizadas, porções livres, preferências de copo e garrafa, hidratação com SVG e movimento reduzido. |
| 004.03 | Seleção de data, navegação semanal e indicadores de volume e quantidade de refeições. |
| 004.04 | Planejamento separado do diário, cópia de dias e semanas, receitas pessoais, favoritos, pesquisa e transferência explícita de refeição planejada. |
| 004.05 | Lista de compras por categoria com marcação e importação de linhas de ingredientes. Fotos privadas reaproveitam o bucket e a conversão JPEG existentes. |
| 004.06 | Banco descartável com RLS, revisão, consentimento, reversão e exclusão de conta. Testes de interface com serviços simulados. Aceite e homologação externa pendentes. |

## Integração autorizada e reversão

1. Conferir a revisão atual do aplicativo e o destino de homologação.
2. Conferir `auth.users`, `public.neo_consents`, as políticas vigentes do bucket `neo-private` e a rotina de exclusão de conta. Aplicar `004.candidate.sql` somente no destino autorizado.
3. Habilitar `NEO_CONFIG.nutritionEnabled` somente no build do ambiente autorizado. O valor ausente mantém o card Em breve. A flag controla a interface. A segurança dos dados depende de Auth, grants e RLS.
4. Homologar em duas contas sintéticas, incluindo dispositivos independentes, logout, revogação de consentimentos, concorrência e upload/exclusão de fotos. Conferir os temas e os estados offline e de movimento reduzido.
5. Para reverter, desligar a flag e aplicar `004.rollback.sql` se for necessário interromper as gravações. A reversão preserva os registros e o acesso do titular para leitura e exclusão. A cascata remove os registros com a exclusão da conta. O fluxo já existente remove objetos no prefixo do titular.

## Decisões e limites

A candidata usa uma linha por titular, com revisão otimista e limite de 500 registros ou 512 KiB para limitar a transferência de snapshots. Entidades são discriminadas por tipo e suas referências são locais ao titular. Um conflito exige recarregar antes de editar. A versão inicial deixa alterações offline indisponíveis e mantém os dados somente em memória no navegador. O Service Worker recebe o script, sem cache de dados privados.

O titular pode exportar os registros estruturados em JSON. Fotos são acessadas individualmente por download autenticado com identificadores vinculados ao prefixo da conta, e a interface revoga as URLs de objeto. A exportação em lote de fotos e a limpeza automática de objetos após uma interrupção com resultado indeterminado ainda precisam de implementação e homologação. Fotos só podem ser adicionadas com os consentimentos existentes. A lista de compras atual tem uma lista por titular, sem arquivo de listas e sem soma automática de quantidades. Ajuste proporcional de receitas, exportação específica de compras, integração final de entitlements e validação de acessibilidade e de PWA em aparelhos físicos permanecem pendentes.

A tabela e o rollback são candidatos. Nenhum banco remoto recebeu SQL. A etapa não incorpora restrição calórica, recomendação clínica, integração com medicamentos ou serviços de inteligência artificial.

## Evidências locais

O Chromium executou o componente real com o adaptador de persistência simulado. A passagem cobriu cadastro de refeição, inclusão de água, gráfico, mudança de sessão e ausência de rolagem horizontal na largura testada. Capturas com dados sintéticos em [celular claro](evidence/hidratacao-light-390.png), [tablet escuro](evidence/hidratacao-dark-768.png) e [desktop escuro](evidence/hidratacao-dark-1280.png). PGlite e linkedom já constavam nas dependências de desenvolvimento.

O conjunto também inclui capturas do [painel e diário](evidence/painel-e-diario.png), [histórico](evidence/historico.png), [planejamento](evidence/planejamento.png), [receitas](evidence/receitas.png), [compras](evidence/compras.png), [alimentos](evidence/alimentos.png) e [preferências](evidence/preferencias.png) no mesmo ambiente isolado.

O ensaio inclui o card da Home nos temas [claro](evidence/home-claro.png) e [escuro](evidence/home-escuro.png), o [estado vazio](evidence/estado-vazio.png) e o [estado de erro](evidence/estado-erro.png) com falha simulada.

## Continuação da etapa 004

A versão complementar oferece listas nomeadas e arquiváveis, ajuste culinário de porções, exportação JSON agrupada com lotes de fotos, recuperação na sessão e limpeza autorizada de órfãos. As notas anteriores descrevem a primeira entrega. Consulte o [roteiro vigente para Teste](HOMOLOGACAO.md), a [análise das fontes nutricionais](FONTES.md) e as [capturas complementares](evidence-complemento/).
