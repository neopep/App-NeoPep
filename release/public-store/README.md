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
