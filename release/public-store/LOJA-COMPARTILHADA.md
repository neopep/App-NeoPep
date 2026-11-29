# Loja compartilhada

Base `4ac9ce7`. A branch informativa termina no mesmo commit. As branches de fechamento e finanças foram comparadas para preservar o renderer compartilhado e reutilizar o contrato de galeria verificada. A parte financeira continua no pacote de homologação próprio, sem mudança na Edge ativa.

A rota independente reutiliza os cards, a busca, as categorias, os detalhes, o tema e a galeria de `NeoShop.storefront`. A opção **Exibir na vitrine pública** continua sob o controle administrativo existente. O candidato de galeria exige a projeção educacional vigente e a autorização do JPEG pelo contrato de galeria existente. A galeria privada, os caminhos de Storage e os dados de pedidos ficam protegidos.

Para ensaio local use projeções sintéticas. Para preparar ativação, revisar primeiro as funções da projeção educacional e da galeria verificada no destino. Aplicar o wrapper novo somente depois dessas dependências, conferir a revogação e a validade das duas aprovações e então revisar o grant de execução do wrapper. Manter revogado o acesso direto à função de galeria subjacente. O novo sinalizador `publicEducationalGalleryEnabled` fica desligado. Para reverter, desligar o sinalizador e revogar o grant do wrapper.

A navegação informativa permanece sem login. O fluxo completo de compra ainda exige um contrato de elegibilidade comercial separado e homologação autorizada de preços, parcelas, carrinho, expiração, pagamento, notificações e entrega digital. Os ensaios de regressão financeira são simulados.

## Carrinho de ensaio e entrega

Em loopback, `/vitrine/?demo=1` usa o renderer existente com preços fictícios, adição e remoção em memória. Este carrinho não usa conta, dados reais nem rede. A vitrine pública continua em modo informativo.

O candidato `commercial-digital-delivery.candidate.sql` vem depois do candidato de pedido comercial e da projeção verificada. Ele serve conteúdo textual explicitamente provisionado para o snapshot de venda aprovado. A RPC exige pedido comercial do titular, item no pedido e estado persistido `test_paid` em Teste ou `paid` em Produção. A autorização vigente é reavaliada a cada leitura. A RPC nasce sem grant. Para ensaio isolado, conceder execução somente a `authenticated` e provisionar apenas conteúdo fictício. Para reverter, revogar a execução e preservar registros. Nenhum bucket tem sua política alterada.

A entrega ainda precisa ser ligada à tela de acompanhamento. A cotação pública, desconto, identificação, carrinho persistente e a passagem ao pagamento hospedado não fazem parte do ensaio local. O webhook e os mecanismos de notificação ativos permanecem no contrato existente.

O candidato `commercial-catalogue-price.candidate.sql` usa o preço do cadastro interno e uma indicação de disponibilidade, sem revelar quantidade em estoque. Aplique depois da projeção educacional, da projeção verificada e do candidato de pedido comercial. A execução externa começa revogada e `publicCommercialCatalogueEnabled` vem desligado. A exibição usa os cards e detalhes compartilhados. Revogue o grant e desligue a flag para reverter.

O retorno confirmado consulta o pedido comercial do titular. Se a conta ainda estiver sem onboarding completo e o servidor retornar `paid`, a tela de preparação oferece completar o cadastro normal. O convite não concede privilégios adicionais.

Promoções, cupons, parcelamento, transferência do carrinho a uma sessão e checkout público continuam dependendo da ligação à cotação autenticada e da homologação do provedor. A prévia local mantém o carrinho fictício. Não habilitar operações comerciais com este incremento.

O link compartilhado reutiliza o gerador da loja interna. Com a flag comercial habilitada em ensaio, o link canônico consulta a autorização no servidor antes de encaminhar um visitante ao detalhe público. Sessões autenticadas continuam com o comportamento anterior. O catálogo candidato calcula ofertas automáticas públicas com o planejador de descontos da loja. Cupons, regras individuais e promoções com limites de uso continuam sujeitos à cotação autenticada. Os cards e os detalhes usam os mesmos preços formatados e selos de oferta da loja interna.

### Retomada após autenticação

O botão Comprar registra somente a intenção de abrir um item, com validade de 15 minutos na aba. O login reaproveita a conta existente. Para contas novas, o fluxo de cadastro atual e a confirmação de e-mail continuam necessários. A retomada solicita o marcador comercial e chama `neo_commercial_start_cart`. O servidor verifica sessão, elegibilidade, disponibilidade e carrinho existente, e reutiliza a mutação da loja para iniciar o carrinho. Uma repetição com o mesmo item é idempotente. Um carrinho diferente não é substituído. Para contas com onboarding completo, a entrada abre o detalhe interno existente.

O candidato `commercial-cart-handoff.candidate.sql` depende do catálogo comercial e da conta comercial. A função nasce revogada. Após revisão, conceder execução apenas a `authenticated` para o ensaio isolado. O carrinho abre os componentes existentes de entrega e pagamento. A criação do pedido comercial continua sob a validação transacional de elegibilidade. Para reverter, manter as flags comerciais desligadas e revogar a execução. Nenhuma publicação remota foi necessária para este incremento.

O cadastro iniciado pela compra pede e-mail e senha, conserva o aceite existente e usa a confirmação de e-mail do Auth. Nome e endereço entram na etapa de entrega. Um retorno com pedido comercial válido e ainda sem confirmação abre o acompanhamento. O convite ao onboarding completo depende do estado pago confirmado pelo servidor.

O botão **Abrir loja pública** fica no cabeçalho da loja para administradores com acesso de gerenciamento. O seletor **Exibir na vitrine pública** continua por produto e depende da elegibilidade retornada pelo servidor. A conta comercial com perfil inicial incompleto recebe o convite ao onboarding após a confirmação do pagamento pelo servidor. O convite apenas encaminha ao cadastro normal. A política de confirmação de e-mail e a integração privada permanecem preservadas.

O catálogo consulta os dados atuais ao abrir a página. Alterações cobertas pela autorização vigente aparecem na próxima consulta. Alterações que invalidem o conteúdo autorizado exigem nova validação antes da divulgação.

Links de campanha mantêm o endereço canônico do produto. Sem sessão, o encaminhamento consulta a mesma projeção usada pela loja pública antes de abrir o detalhe. Com sessão, o fluxo interno é preservado.
