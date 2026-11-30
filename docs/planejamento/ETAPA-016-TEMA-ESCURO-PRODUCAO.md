# Etapa 016 — preparação do tema escuro para Produção

| Referência | Revisão Git | Deployment |
| --- | --- | --- |
| Produção ativa, base da candidata | `797dbc79330d363ca75df400521b72b4cafffd6f` | `dpl_At19qBkP4Sc5QWUg25toUGZDN1vN` |
| Tema aprovado servido em Teste | `32e4365ca21c11ed3ebd02d2e21263b98f1fdffa` | `dpl_6pfDjCSypqHhek7zcqs2RdVu7S6F` |
| Campanhas em andamento, na verificação inicial | `2ac34bd1a6a08318092b45abca9a3cdd53edca3e` | Trabalho em branch separada |

## Transferência

- `dist/style.css` e `dist/assets/background-blue.svg` correspondem ao tema aprovado em Teste. O empacotamento de Produção preserva sua configuração de ambiente.
- `src/app.js` e `dist/app.js` recebem os tokens do SVG e do Canvas de comparação. `dist/appearance.js` mantém a seleção e a persistência existentes e troca apenas a cor da barra de sistema no tema escuro.
- `dist/index.html`, `dist/admin/index.html`, `dist/payment-return.html`, `dist/excluir-conta/index.html`, `dist/manifest.webmanifest` e `dist/sw.js` recebem as referências visuais ou versões do cache. O script da Loja mantém a versão da base de Produção.
- `scripts/package-preview.cjs` inclui os fundos na prévia portátil. Os testes verificam o tema, a renderização de fotos e a PWA. `vercel.json` desativa especificamente o deploy automático de `fix/tema-escuro-producao-etapa-016`.

## Consolidação futura

O commit desta branch contém somente a Etapa 016. Quando a revisão definitiva da Etapa 014 estiver disponível, integrar o commit à candidata consolidada. Revisar especialmente `dist/style.css`, `dist/index.html`, `dist/admin/index.html`, `dist/sw.js` e os pontos de entrada de `src/app.js` se ambos os trabalhos os modificarem. Preservar os seletores, scripts e assets adicionados por campanhas e reaplicar os tokens aprovados em componentes novos. Compor uma única versão de cache a partir da candidata consolidada e repetir build, check, suíte e comparação visual.

O deployment ativo de Produção indicado acima permanece como referência de rollback após uma publicação autorizada. A integração e a publicação futuras exigem validação da candidata consolidada. A preparação local não contém migrações, mudanças de API ou commits da branch de campanhas.

## Evidências locais

- Build e check aprovados. A suíte completa passou com 705 testes.
- O CSS servido em Teste coincide com o da candidata, desconsiderando a marca d'água TESTE. O SVG molecular é idêntico byte a byte. A fixture visual compara o escuro aprovado e o claro de Produção pixel a pixel em 375 e 1440 px. A matriz usa 12 larguras e cinco perfis de dispositivos no Chromium.
- Os testes de aparência, player, Loja, parcelamento e modal passaram com fixtures. A suíte de browser da Central de Campanhas encontrou um seletor ambíguo no campo “Nome da publicação”, reproduzido também na base de Produção. Safari e PWA em dispositivo físico ficam para a validação consolidada.
- Capturas locais em `/workspace/shared/downloads/neopep-tema-016`. Usam dados fictícios. A inspeção de todos os módulos autenticados em Produção permanece para depois da consolidação e autorização.
