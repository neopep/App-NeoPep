# Loja compartilhada

Base `4ac9ce7`. A branch informativa termina no mesmo commit. As branches de fechamento e finanças foram comparadas para preservar o renderer compartilhado e reutilizar o contrato de galeria verificada. A parte financeira continua no pacote de homologação próprio, sem mudança na Edge ativa.

A rota independente reutiliza os cards, a busca, as categorias, os detalhes, o tema e a galeria de `NeoShop.storefront`. A opção **Exibir na vitrine pública** continua sob o controle administrativo existente. O candidato de galeria exige a projeção educacional vigente e a autorização do JPEG pelo contrato de galeria existente. A galeria privada, os caminhos de Storage e os dados de pedidos ficam protegidos.

Para ensaio local use projeções sintéticas. Para preparar ativação, revisar primeiro as funções da projeção educacional e da galeria verificada no destino. Aplicar o wrapper novo somente depois dessas dependências, conferir a revogação e a validade das duas aprovações e então revisar o grant de execução do wrapper. Manter revogado o acesso direto à função de galeria subjacente. O novo sinalizador `publicEducationalGalleryEnabled` fica desligado. Para reverter, desligar o sinalizador e revogar o grant do wrapper.

A navegação informativa permanece sem login. O fluxo completo de compra ainda exige um contrato de elegibilidade comercial separado e homologação autorizada de preços, parcelas, carrinho, expiração, pagamento, notificações e entrega digital. Os ensaios de regressão financeira são simulados.
