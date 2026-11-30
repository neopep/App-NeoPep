# Experimento do tema escuro azul

Base de Teste `334693bff87cbe211619a7ef062e4694a4cd1616`. As referências remotas indicavam `797dbc79330d363ca75df400521b72b4cafffd6f` para a candidata anterior de Produção e `db313cf5be06a89f98dcef54d9e3ac09f929e43c` para `main`. O experimento parte somente da base de Teste.

## Controle de cores

A revisão abrangeu CSS compartilhado e administrativo, estilos inline, SVGs, Canvas, assets decorativos, scripts com cores literais e metadados. A tabela registra a decisão por família de componentes. Cores compartilhadas com o tema claro podem permanecer no código como fallback. O seletor escuro aplica os tokens novos nesses casos.

| Local e componente | Paleta anterior | Nova paleta ou decisão | Estado |
| --- | --- | --- | --- |
| `dist/style.css`, base, autenticação, perfil e consentimentos | `#111210`, `#262720`, `#ead7ae`, `#c1b69f`, `#dfbd78` | `--bg` #0E2A4D, `--bg-secondary` #153A66, `--solid` #163657, `--ink` #F5F9FF, `--muted` #C0D2E5, `--accent` #A8CFF1 | Aplicado |
| Fundo, cards de Início, biblioteca, evolução e administração | Fundo dourado/oliva, gradientes champagne | Fundo azul estático com geometria do SVG claro, superfície #2A568A translúcida, bordas #D8E6F5 com baixa opacidade e sombra azul-marinho | Aplicado |
| Navegação, campos, focos, botões, diálogos e carregamento | `#e3c68d`, `#bd9958`, `#1d1b14`, `#05070599` | Destaques #6EA6D8 e #A8CFF1, texto de ação #0C2543, `--soft`, `--field` e `--overlay` | Aplicado |
| Gráficos, histórico de registros e decoração molecular | Gráfico `#d7b36a`, SVG com `#e7d7b2` e `#a68b53` | `--chart` #85B9E8, tokens de reflexos e profundidade do SVG | Aplicado |
| Calculadora, diário, frasco e seringa | Fallbacks âmbar e bronze nos SVGs | Tokens `--calc-art-*` para metal, vidro e luz, líquido #5C9BD2 | Aplicado |
| Fotos, comparações e exportação Canvas | Destaque `#dfbd78`, fundo `#12100e`, grade `#524233` | Canvas lê tokens computados. Grade #587FA4, fundo e texto compartilhados com a interface | Aplicado |
| Comunidade, conversas, atendimento e notificações | Destaques `#d8b76b`, `#d7b56b`, caixas bege e bordas âmbar | Superfícies `--surface` e `--surface-raised` #20466F, indicadores em azul claro | Aplicado |
| Loja, imagens de catálogo, parcelas, retorno e configurações | Placeholder `#9a8048`, retorno dourado `#e6c77f`, sombra carvão | `--solid`, `--surface-raised`, `--accent` e `--shadow`. Selo amarelo e percentuais de desconto mantêm suas cores semânticas | Aplicado |
| Administração, barra de estatísticas, campanhas e editor | Medidores `#dfbd78`, cards bege e área verde-oliva `#192720` | Tokens `--accent`, `--chart`, `--surface` e `--campaign-rail`. Estados de sucesso, alerta e falha preservados | Aplicado |
| Prévia específica de WhatsApp, Mercado Pago e outras marcas externas | Paleta própria das marcas | Preservada no conteúdo da prévia e nos respectivos assets. Interface geral herda os tokens | Preservado |
| Biblioteca, mídia e arquivos originais | Fundo neutro do player, controles cinza, cor original de PDFs, vídeos e imagens | Preservados. Superfícies e ações da Biblioteca usam os tokens do tema | Preservado |
| HTML, PWA, tela de exclusão e selo TESTE | Metadado `#111210`, etiqueta de Teste âmbar | Barra do navegador e manifesto #0E2A4D, etiqueta azul com a versão clara existente | Aplicado |

`background-light.svg` permanece byte a byte igual. O SVG dourado permanece como recurso histórico na base e sai do caminho de carregamento e do precache deste experimento. Âmbar em estados pendentes, aviso offline e marcadores de lembrete permanece semântico. Fotos, imagens de produto e conteúdo do usuário mantêm as cores originais. A folha de estilos do Connect Windows, as APIs, as credenciais, o Supabase e o checkout ficam fora da alteração.

## Verificação e retorno

- `npm run build`, `npm run check`, `npm test` e teste isolado do empacotamento de Teste.
- `tests/dark-blue-browser.cjs` usa componentes com dados fictícios e compara capturas do tema claro pixel a pixel com a base, em 375 e 1440 px. Exercita 12 larguras de 320 a 1920 px e cinco perfis mobile, inclusive paisagem. As capturas cobrem amostras de Início, Evolução, Registros, Calculadora, Comunidade, Biblioteca, Loja, Perfil e Administração.
- Testes de navegador complementares exercitam a preferência de aparência, player e Loja com fixtures. A validação autenticada dos módulos completos e a inspeção no Safari e na PWA de dispositivos físicos permanecem pendentes.
- Para publicar a candidata, usar exclusivamente `app-neopep-staging`. O build exige o ID de projeto de Teste e um SHA Git. O deploy automático da branch está desativado. Em caso de rejeição visual, retornar o domínio de Teste ao deployment correspondente a `334693b`. A branch de Teste original fica disponível e a chave de cache do experimento é própria.

### Resultado local

Build e check aprovados. O gate versionado de homologação passou nos 77 testes. Na suíte completa, 711 de 713 passaram. As duas falhas restantes foram reproduzidas no commit-base de Teste: o teste de localização importa uma rota exclusiva de Produção ausente nesta árvore, e o teste de compartilhamento espera o domínio oficial em um build que usa corretamente o domínio de Teste. O teste de empacotamento de staging foi atualizado para exigir o projeto correto e verificar o cache novo.

No Chromium, a matriz visual, a seleção de aparência, o player e a Loja passaram com fixtures. O teste isolado do editor de campanhas expira ao procurar “Formatar seleção” na candidata e na base. Capturas locais foram produzidas em `/workspace/shared/downloads/neopep-tema-azul`.

## Ajuste fino das superfícies

A composição molecular e as duas cores de fundo da revisão `f545212` foram mantidas. As camadas internas agora usam #1B2C3D para painéis, #273848 para superfícies rebaixadas, #314252 para cards e #384B5D para superfícies elevadas. As bordas e divisões usam #4F6478 e #5D7388. A paleta de texto é #F1F6FB, #C2D0DE e #9EB0C1 conforme a hierarquia. Os ícones e estados ativos mantêm os azuis #7FB2E3 e #5A9CE0.

O teste visual compara o tema claro com a base e o fundo molecular escuro com a revisão anterior, pixel a pixel em 375 e 1440 px. Também confere a hierarquia das superfícies e contraste mínimo de 4,5:1 nos pares de texto principais. O cache da PWA foi renovado. O retorno ao primeiro tema azul permanece disponível no commit `f545212`.

## Transparência dos cards

Cards e painéis do tema escuro passam a usar a base `rgba(105,119,137,.72)` e a sombra `rgba(86,101,121,.78)`, com desfoque de 20 px e saturação de 115%. Textos principais e secundários usam #FFFFFF e #E6EEF7. Bordas e divisores usam #D8E6F5 com 18% e 14% de opacidade. Campos e áreas menores mantêm superfícies mais densas para legibilidade. O fundo e a folha de estilos do tema claro permanecem como na revisão anterior.

A revisão concilia a base #697789 introduzida em `20238de` com a transparência solicitada, incluindo as superfícies de campanha e de resultado. A revisão opaca permanece disponível naquele commit. O cache desta integração usa `tema-escuro-azul-4`.
