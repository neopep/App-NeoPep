# Etapa 004 em Produção

O proprietário aprovou Minha alimentação e o novo card da Home e autorizou a publicação em 1/12/2026, condicionada às verificações técnicas e de segurança.

## Base e diagnóstico

O domínio oficial apontava para `dpl_tDAnrUc4AJGHbqHxXFgXGfBwVngS`, commit `f37d3b8982c397843362cfa5d2bf567dd90c9365`, no projeto Vercel `prj_Qd8luBAEbXtJgk5dIwwoSbnrBIki`. A candidata parte do descendente `596df6d7d5aa3d85e4b0d7e7a404fbf968fc7089` para preservar também as correções 01442. O deploy `dpl_B2jr5p3rKgMVPH65NFP2W2RudTKr` passou pelas etapas anteriores do build e falhou no teste offline da ficha. O teste solicitava revisões antigas de JS e CSS. Agora verifica os URLs exatos do HTML contra o service worker e preserva a rejeição de parâmetros extra.

O código da etapa vem de `08b17eadd564bd138bed79e3640a36a062f7be01`. A ativação requer a flag própria, o domínio oficial e o Supabase Produção. A suíte obrigatória permanece habilitada e o autodeploy está desabilitado na branch de integração.

## Migração e reversão

A consulta de preflight mostrou que as tabelas da etapa estavam ausentes e registrou o bucket privado e as políticas existentes. Veja [snapshot de metadados](production-preflight.json). O snapshot cobre os objetos afetados e não é um backup integral. A candidata cria tabelas próprias e uma política restritiva para exclusão de fotos no prefixo do módulo. Não reescreve dados existentes. A análise usa apenas metadados e fixtures sintéticas.

Aplique a candidata apenas no Supabase Produção `cpslafpzjtbpmoxxysaa`, antes de trocar o deployment. Verifique RLS, recusa anônima e acesso pelo titular. Preserve os registros da etapa ao reverter. Para reverter a interface, restaure o deployment anterior. Se também for preciso congelar gravações, use `004.rollback.sql`, que revoga somente inserção e atualização nas tabelas de registros.

A interface registra refeições e hidratação sem metas restritivas, contagem de calorias ou avaliação corporal. Os dados de alimentação permanecem isolados pelo identificador do titular e pelo consentimento existente. As fotos usam o bucket privado, com política por titular e sem URL pública.

## Resultado da publicação

- Branch `integracao/minha-alimentacao-004-producao`, commit implantado `6c063de98b6ee923c5b3422d3edad9cad38a0c59`.
- Migração `20261201135436` (`nutrition_004_production`) aplicada. RLS e policy de Storage confirmadas. Ensaio transacional com duas identidades sintéticas confirmou acesso e atualização pelo titular, bloqueio entre contas e exigência de consentimento. Nenhuma conta do ensaio persistiu. A Data API recusou leitura anônima com HTTP 401 e código 42501.
- Build, check, 56 testes do gate financeiro, 12 testes direcionados de campanhas e 749 testes da suíte local aprovados. A Vercel registrou 748 aprovados, zero falhas e um teste ignorado pelo ambiente de build.
- Deployment `dpl_2SzBUfisq1AJYkYNL8JBP7M9CmUL` em estado READY e vinculado ao domínio oficial. HTML, configuração, código do módulo e service worker conferidos byte a byte. Confirmada a geração do card com a configuração pública servida pelo domínio. O percurso autenticado e o upload real de fotos em Produção não foram exercitados.
