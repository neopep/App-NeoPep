# Ficha da Loja pelo link compartilhado

A candidata parte de `b46ecdc`, confirmado como ativo na Vercel. A carga inicial consultava `product_detail`, mas as atualizações seguintes podiam trocar a ficha por uma linha parcial de `catalog`. A Loja mantém a ficha anterior enquanto busca a atualização. Antes de publicar o novo estado no DOM, consulta e valida o detalhe do produto aberto. Uma resposta sem autorização remove a ficha da vitrine. Se a revalidação falhar, a Loja exibe indisponibilidade e volta a tentar na próxima atualização. Respostas de uma conta, revisão de visibilidade ou destino anterior são descartadas.

O destino do link permanece no histórico da navegação, associado à conta autenticada. O link URL e o metadado da confirmação de e-mail continuam sendo os pontos de entrada. Recarregar a mesma entrada ou retornar a ela restaura o produto para a mesma conta e aciona nova autorização no servidor. Escolher o catálogo esquece a ficha lembrada. As atualizações periódicas e os eventos de foco, aba visível e retorno do cache do navegador usam a mesma carga.

A versão dos scripts da Loja, da aplicação e da orientação de instalação mudou junto com o cache da PWA. O service worker aceita apenas as URLs versionadas exatas desses scripts. Parâmetros arbitrários, rotas de autenticação e APIs ficam fora do cache. O CSS dos componentes permanece igual. Nenhuma migração, função de checkout, webhook ou rotina de sincronização de parcelas foi alterada.

A regressão usa somente produtos e contas fictícios. Ela cobre o catálogo que retorna apenas a identidade do produto, reconsulta no foco e no ciclo automático, perda de acesso e resposta tardia de outro destino. A ficha pelo link foi comparada com a ficha interna. Chromium foi usado com perfis desktop, Edge, Android, WhatsApp e iPhone emulados nos dois temas. O WebKit não pôde ser instalado devido ao HTTP 403 do repositório de downloads. Safari, navegadores internos e PWA em dispositivo físico continuam pendentes.

## Correção complementar da leitura de parcelas

Aplicar `release/financeiro-01/20261130012000_shop_installment_offer_alias.sql` após a migração de lotes `20261130011000`. A correção qualifica `offers.offer` no SELECT e no filtro da fila. Por meio de CREATE OR REPLACE, preserva a assinatura, as permissões e os demais ramos da RPC. Nenhuma alteração de dados faz parte da migração.

Em PostgreSQL isolado, a própria definição extraída de Produção reproduziu o erro 42702. Após a correção, a execução com papel autenticado e `product_ids` devolveu a cotação promocional do cache. A regressão confirma o enfileiramento apenas do preço autorizado, a reaplicação segura e a igualdade do cache antes e depois. A aplicação remota fica para o release coordenado desta candidata.
