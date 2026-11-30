# Responsividade da Loja

Base de Produção confirmada na Vercel: `9589311`. A revisão substitui as colunas fixas do catálogo por uma grade dimensionada pela área disponível. Catálogo e carrinho lateral compartilham a linha apenas enquanto há espaço para ambos. O formulário de entrega e seu resumo usam o mesmo critério. Os preços, rótulos longos e controles podem quebrar linha, com área mínima de toque nos controles principais.

O balão mantém o componente de seleção existente. Sua largura e abertura para cima ou para baixo respeitam o espaço da Loja e da viewport visual. A regra principal não depende de `:has()`. O selo de oferta tem fonte de fallback sem `cqi`, os diálogos têm limites em `vh` antes de `dvh`, e os layouts mais estreitos caem para uma coluna quando necessário. Os scripts e o CSS da Loja foram versionados com o cache da PWA.

## Verificação

Executar `tests/shop-responsive-browser.cjs` com Playwright e Chromium disponíveis. Para gerar capturas, definir `NEO_SHOP_SCREENSHOTS` como um diretório de saída. A fixture usa preços altos, desconto por unidade, nomes longos, imagens fictícias e cotações com e sem juros. A matriz verifica 320, 360, 375, 390, 393, 414, 428, 430, 768, 820, 1024, 1280, 1440 e 1920 px, altura alinhada dos cards, controles de toque, balão e ausência de overflow horizontal. Ela cobre ficha pelo catálogo e pelo link, carrinho, formulário de entrega, revisão do pagamento, pedidos, gerenciamento, engrenagem, aviso de compra segura e os componentes de termos e retorno comercial.

Os testes usam Chromium real com perfis emulados de dispositivos e agentes de navegador. Incluem iPhone X em retrato e paisagem, largura de iPhone SE com fonte a 125%, tablet, Android com viewport reduzida e foco no formulário, desktop e perfis complementares de iPhone recente, Edge e WhatsApp. O teclado e o navegador do WhatsApp foram simulados. O cache offline foi exercitado com o service worker em teste automatizado. Os downloads do Firefox e WebKit retornaram HTTP 403. Firefox, Safari, Chrome/Edge nativos separados do Chromium, navegador interno do WhatsApp e PWA instalada ainda dependem de homologação em dispositivo.

A candidata preserva as integrações e o banco. A publicação consiste no pacote web, sem migração ou deploy de Edge Functions.

## Altura dos componentes

Cada fileira do catálogo usa a altura natural do seu maior card. A grade interna mantém imagem, informações e ações na ordem de leitura, sem empurrar botões para o fim do espaço sobrando. O recorte da miniatura fica restrito à área da imagem. Na ficha, a galeria segue a proporção da foto e limita imagens altas à área visível, com fallback em `vh` antes de `dvh`.

O balão de parcelas usa a altura disponível acima ou abaixo do acionador e permite rolar até a última opção. A engrenagem mede o conteúdo carregado no formulário quando possível e limita a altura à viewport e às áreas seguras. Checkout, carrinho e retorno comercial mantêm rolagem na área acessível em telas baixas.

A fixture compara alturas dentro da mesma fileira e entre fileiras, verifica fotos horizontais e verticais e exercita a última parcela em viewport reduzida. A matriz inclui perfis de navegador convencional, agente do WhatsApp e modo standalone simulado. As diferenças de interface do Safari, WhatsApp e PWA instalada precisam ser verificadas nos respectivos dispositivos.

## Engrenagem e configurações da Loja

O cabeçalho de gerenciamento usa uma engrenagem SVG alinhada à direita. O painel mantém o formulário e as consultas já existentes, com cinco seções recolhidas ao abrir. Cada seção pode ser expandida ou recolhida por toque ou teclado, preservando os campos durante a alternância. A superfície do painel acompanha o tema e os blocos internos usam divisores discretos. O teste de navegador verifica o alinhamento, a expansão independente e a preservação de um campo fictício.
## Balão compacto de parcelamento

Ajuste incremental sobre `cd89b4a`: o balão acompanha a largura do acionador entre 180 e 220 px, limitado à área útil, e volta ao teto de 300 px ou 45% da altura visível. Preserva a abertura acima/abaixo, rolagem, seleção e alvos de toque de 44 px. O espaçamento e a tipografia compactos foram restaurados somente dentro do balão. A matriz de regressão passa a exigir os tetos de largura e altura; a execução em navegador deve ser repetida antes da homologação. O cache do shell foi versionado como `loja-responsiva-3`.

## Controles após atualização silenciosa

A leitura de fundo não desabilita os botões renderizados. Um clique pode interromper apenas a leitura de fundo ainda não confirmada; se os dados já foram confirmados, conserva uma única intenção e a atende somente se o mesmo DOM, conta e destino continuarem válidos. Caso a página mude, pede novo toque. A chave de renderização considera o bloqueio real e as leituras de catálogo, fotos, pedidos, cotação e política têm prazo limitado. Nenhuma operação de gravação ou pagamento recebe cancelamento automático. Cache `loja-responsiva-4`. Regressões acrescentadas para a compra durante leitura atrasada e clique duplicado durante finalização; execução da suíte ainda pendente.

## Rodapé alinhado dos cards

Estoque, Comprar e Carrinho formam um rodapé único no catálogo. O conteúdo superior conserva sua altura natural e a margem automática posiciona o rodapé na base do card, sem impor altura fixa à fileira nem esticar os elementos internos. A matriz visual passa a comparar as coordenadas inferiores dos três controles entre cards da mesma fileira. Cache `loja-responsiva-5`. Validação em navegador pendente.

## Tipografia do selo de oferta

O tamanho externo do selo permanece definido pelos estilos existentes. A legenda OFERTA e o percentual usam texto vetorial em uma área interna proporcional, com largura máxima de 62 e 72 unidades em uma área de 100 unidades. O percentual preserva a precisão original e sua largura adapta-se ao comprimento. A mesma marcação é reutilizada no catálogo, ficha e destaques. A matriz visual inclui verificação dos limites circulares; ainda deve ser executada em navegador. Cache `loja-responsiva-6`.

## Aviso de cookies compacto

Removidos o título visual e seu foco automático; o aviso mantém identificação acessível, botão OK e link Preferências menor. O texto informa que OK autoriza estatísticas opcionais. Recusa, revogação, cookies necessários e controle de telemetria permanecem disponíveis; nenhuma escolha é pré-ativada. Cache `loja-responsiva-7`; teste de regressão acrescentado, execução pendente.

## Ocultar lembrete de registros hoje

O diálogo de registros pendentes ganha o link discreto Ocultar hoje. A escolha usa a data civil de C.today() e armazenamento local separado por conta, com fallback em memória, sem alterar os horários de lembretes, notificações push ou registros. A dispensa cobre todos os registros do diálogo até a mudança de data. O aviso de configuração inicial continua independente. Fonte e distribuição de app.js atualizadas; cache `loja-responsiva-8`. Teste acrescentado, execução pendente.

## Profundidade do tema claro

Substituída a regra de fundo sólido por camadas estáticas de luz azul-acinzentada, degradê neutro e um SVG local decorativo com traços moleculares, seguindo a linguagem gráfica do fundo escuro. A camada existente não captura cliques, não possui animação e não muda dimensões de componentes. Mantidos os tokens de cor, a translucidez dos cards e o tema escuro. O novo SVG integra o cache offline `loja-responsiva-9`. Teste de integridade acrescentado; inspeção visual em navegador pendente.

## Adicionar aplicação no histórico

O botão + da tela Aplicações foi movido do cabeçalho geral para o cabeçalho da lista Histórico de aplicações. O fluxo abre o formulário original de aplicação mesmo quando não existe frasco ativo; nesse caso oferece um botão explícito Adicionar frasco. A exigência de vínculo e saldo para salvar novas aplicações, a edição de registros anteriores, os protocolos e o cálculo de saldo permanecem inalterados. Cache `loja-responsiva-10`. Teste acrescentado, execução pendente.

## Configurações do Admin recolhidas

As cinco seções existentes da aba Configurações passam a usar details/summary independentes, fechadas ao entrar e com os títulos sempre visíveis. As expansões são preservadas em atualizações da mesma aba, mas não ao retornar de outra aba. Os formulários, seus IDs, hierarquias internas, autorização e integrações permanecem. A tela exclusiva de pagamento e Connect AI não são alterados. Cache `loja-responsiva-11`. Teste acrescentado; execução pendente.

## Retomada do Admin sem reinicializar a tela

SIGNED_IN/INITIAL_SESSION para a mesma conta não descartam o DOM: a autorização é consultada em segundo plano; recusa de autorização encerra o painel. Troca de conta e logout continuam limpando conteúdo e invalidando respostas anteriores. A rota da aba passa a constar na URL, usando a navegação existente das campanhas. Ao recarregar realmente a página, recupera-se a seção, não dados de formulários sensíveis ou edições não salvas. Cache `loja-responsiva-12`. Testes acrescentados, execução e validação física pendentes.

## Backup privado recolhido

O card Backup privado de produtos em Loja → Gerenciar usa details/summary fechado por padrão. Os controles originais permanecem dentro da seção que os manipuladores consultam via closest('section'). Nenhuma alteração nas permissões, exportação, importação, rascunhos ou arquivos. Cache `loja-responsiva-13`. Teste de estrutura acrescentado; execução pendente.

## Profundidade molecular do fundo claro

O SVG local foi refinado com esferas iluminadas por gradientes radiais, ligações cilíndricas, reflexos discretos, sombras difusas e três planos de escala/opacidade. A paleta azul-acinzentada, os demais estilos, o tema escuro e a camada sem interação foram preservados. Sem imagens externas, animações ou filtros de desfoque. Cache `loja-responsiva-15`. Validação física pendente.

## Ondas e moléculas volumétricas nos dois temas

Composição compartilhada com moléculas 18% menores, mantendo curvas originais, novas faixas translúcidas, linhas iluminadas e pontos luminosos. Tema claro em azul acinzentado; escuro em carvão, dourado e verde-oliva discreto, conforme tokens existentes. Somente fundos estáticos e versões de cache alterados. Cache `loja-responsiva-16`.
