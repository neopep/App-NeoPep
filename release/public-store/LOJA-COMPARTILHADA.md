# Loja compartilhada

Base `4ac9ce7`. A branch informativa termina no mesmo commit. As branches de fechamento e finanças foram comparadas para preservar o renderer compartilhado e reutilizar o contrato de galeria verificada. A parte financeira continua no pacote de homologação próprio, sem mudança na Edge ativa.

A rota independente reutiliza os cards, a busca, as categorias, os detalhes, o tema e a galeria de `NeoShop.storefront`. A opção **Exibir na vitrine pública** continua sob o controle administrativo existente. O candidato de galeria exige a projeção educacional vigente e a autorização do JPEG pelo contrato de galeria existente. A galeria privada, os caminhos de Storage e os dados de pedidos ficam protegidos.

Para ensaio local use projeções sintéticas. Para preparar ativação, revisar primeiro as funções da projeção educacional e da galeria verificada no destino. Aplicar o wrapper novo somente depois dessas dependências, conferir a revogação e a validade das duas aprovações e então revisar o grant de execução do wrapper. Manter revogado o acesso direto à função de galeria subjacente. O novo sinalizador `publicEducationalGalleryEnabled` fica desligado. Para reverter, desligar o sinalizador e revogar o grant do wrapper.

A navegação informativa permanece sem login. O fluxo completo de compra ainda exige um contrato de elegibilidade comercial separado e homologação autorizada de preços, parcelas, carrinho, expiração, pagamento, notificações e entrega digital. Os ensaios de regressão financeira são simulados.

## Carrinho de ensaio e entrega

Em loopback, `/vitrine/?demo=1` usa o renderer existente com preços fictícios, adição e remoção em memória. Este carrinho não usa conta, dados reais nem rede. A vitrine pública continua em modo informativo.

O candidato `commercial-digital-delivery.candidate.sql` vem depois do candidato de pedido comercial e da projeção verificada. Ele serve conteúdo textual explicitamente provisionado para o snapshot de venda aprovado. A RPC exige pedido comercial do titular, item no pedido e estado persistido `test_paid` em Teste ou `paid` em Produção. A autorização vigente é reavaliada a cada leitura. A RPC nasce sem grant. Para ensaio isolado, conceder execução somente a `authenticated` e provisionar apenas conteúdo fictício. Para reverter, revogar a execução e preservar registros. Nenhum bucket tem sua política alterada.

A entrega ainda precisa ser ligada à tela de acompanhamento. A cotação pública, desconto, identificação, carrinho persistente e a passagem ao pagamento hospedado não fazem parte do ensaio local. O webhook e os mecanismos de notificação ativos permanecem no contrato existente.
