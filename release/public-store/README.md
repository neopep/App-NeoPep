# Vitrine essencial — ponto de corte

Base publicada: 216335e73b441e5cb8d485ba39705270764c18cb.
A branch antiga da vitrine 086e0b6 divergiu da Produção. Reaproveitados somente o renderizador compartilhado e a fixture local com artigos fictícios, sem copiar alterações de checkout, Auth, pagamentos, campanha ou importação.

## Estado verificado
- Produção possui o fluxo de compartilhamento /?produto=UUID#loja, login e consulta de detalhe sob as permissões existentes.
- O catálogo e a elegibilidade pública não são equivalentes à visibilidade interna.
- Consulta agregada somente leitura nesta etapa: nenhum comprovante JSON, nenhum parecer revisado e nenhum item com elegibilidade pública comprovada. Não inferir autorização comercial pela presença de um produto no catálogo ou pelo modo public da visibilidade interna.
- O arquivo da prévia fica em tests/fixtures/shop-public, não em dist. Sem exposição de dados reais.

## Entrega mínima
Não contratar infraestrutura. Manter Auth, pagamentos, loja interna e Connect AI existentes. Antes de abrir a vitrine real, identificar somente bens de comercialização e divulgação permitidas, com autorização específica documentada por item. Não liberar por padrão, por categoria declarada pelo usuário ou por aprovação documental genérica. Não anunciar nem oferecer compra de itens não autorizados, sujeitos a restrição ou sem elegibilidade verificada.

O servidor deverá ser a autoridade de divulgação; o cliente não decide elegibilidade. O fluxo atual de compra permanece intacto. Nenhum novo cadastro comercial real, endpoint anônimo de catálogo, liberação de produtos, deploy ou alteração de banco neste ponto. A CI da branch consolida testes visuais e regressões do app. A validação completa deve preceder qualquer abertura pública.

## Rota externa candidata

- `/vitrine/` usa o catálogo e o detalhe compartilhados. `/vitrine/?produto=UUID` é o link informativo individual. A interface usa apenas nome, descrição, categoria e identificador da projeção autorizada. A lista aceita busca e categorias. Imagens, preço, estoque, carrinho e botões de compra ficam fora dessa projeção.
- A conta existente continua acessível. O link do detalhe chega à loja autenticada pelo parâmetro `produto` e mantém as verificações internas. O atalho de pedidos conserva apenas a intenção de abrir a tela autenticada, por aba. A loja interna continua consultando seus próprios pedidos e utiliza o estado do servidor. Nenhum parâmetro de retorno confirma um pagamento.
- A página externa não carrega o instalador. O atalho comercial desativa os convites de instalação temporariamente nas rotas de loja e login, com expiração de 15 minutos na aba. Sair para o aplicativo completo restaura o comportamento original. Esse marcador só afeta a apresentação.
- A rota fica desativada com `publicStoreEnabled: false`. [verified-information-route.sql](verified-information-route.sql) acrescenta o wrapper de leitura à base [verified-information-candidate.sql](verified-information-candidate.sql), com todos os grants externos revogados. Nenhuma linha de aprovação é gerada pela migração.

## Integração para avaliação posterior

1. Comparar a branch com o SHA publicado e revisar os diffs em `dist/shop.js`, `src/app.js` e no pacote estático. Reaplicar apenas os trechos necessários caso a frente financeira tenha avançado. Preservar as funções de pagamento, autorização da loja interna, checkout e webhook.
2. Aplicar primeiro a tabela/projeção e depois o wrapper em um banco descartável. Validar revogação, expiração, alteração de conteúdo e ausência de dados privados. Para o ensaio, conceder execução ao papel anônimo apenas nesse banco e usar itens fictícios. Encerre o ensaio revogando o grant.
3. Para uma eventual ativação, confirmar elegibilidade individual e referência independente do parecer documental. O operador autorizado deve registrar somente as aprovações conferidas, com snapshot e validade. Revisar a autorização anônima, as quotas de tráfego e o ambiente do cliente antes de habilitar o wrapper e o sinalizador. Para desativar, revogar execução de `public.neo_public_shop_information(uuid)` e voltar o sinalizador para `false`. Revogar a evidência individual remove o item da projeção.
4. O cadastro comercial independente, as permissões de uma conta simplificada e a continuidade de uma compra ainda não integram este candidato. A aprovação de divulgação não concede permissão de compra. O acompanhamento atual abre apenas os pedidos autenticados existentes. A entrega de imagens reais, o retorno comercial específico e qualquer checkout para novos itens exigem autorização e homologação própria. Os ensaios com serviços simulados não atestam Auth externo ou Mercado Pago reais.
