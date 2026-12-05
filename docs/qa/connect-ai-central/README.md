# QA da central Connect AI

Base dab7dc6a. O HTML Admin, CSS da central, JavaScript da central e
configuração originais coincidiram por SHA-256 com os assets do domínio
oficial. A metadata do deployment não foi consultada.

O diálogo ocupa a viewport e abre um único módulo por vez. A navegação
preserva as rotinas de consentimento, instalação, conexões, conhecimento
e modalidades de agendamento. O painel autônomo duplicado foi removido.
Busca e situação filtram somente conexões secundárias. A conta NeoPep é
distinta do cliente OAuth. Nenhuma revogação foi iniciada automaticamente.

O teste Chromium `tests/connect-ai-central-layout.cjs` cobre largura
320, 375, 430 e 1280 px nos temas claro e escuro, abertura por teclado,
verificação de overflow, Escape e retorno do foco. Use Playwright e
Chromium, com `NEO_SCREENSHOTS` apontando para o diretório de saída.
As capturas são de um ambiente sintético, sem dados pessoais.

Continuam dependentes de contrato autenticado os indicadores globais
de catálogo, Face ID e Windows, a descoberta automática de propostas
e sua contagem, e o histórico unificado. Os módulos existentes
continuam determinando disponibilidade. A confirmação Face ID precisa
do backend e de teste físico com gesto explícito no iPhone. Preservar
o TOTP atual e reconciliar recibos antes de nova tentativa incerta.

Para integrar, comparar novamente os assets e aplicar somente este
delta de interface. Validar fatos da conta, revogação e consentimento
com conta isolada. Para reverter, restaurar o conjunto JavaScript,
HTML e CSS da central com suas versões de cache correspondentes.
Nenhuma mudança de SQL, Edge, backend de biometria ou dados.
