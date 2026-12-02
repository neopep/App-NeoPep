# Rascunhos ricos App e duplicação entre canais

Branch independente derivada de `6fc37ee`. A integração cumulativa avançou para `1a69bde` durante o trabalho. Referência de mídia anterior `8167089`. Esta entrega não substitui o Worker, o gravador textual, OAuth, catálogo ou as funções nativas de campanhas.

## Contratos candidatos

- `rich-assets.production.candidate.sql` valida blocos compatíveis, material da Biblioteca pelo acesso nativo e produtos pelo catálogo. Para anexos existentes, verifica titular do ticket, estado, MIME, tamanho, bucket privado e versão do objeto. PDF/MP4 também passam pelo validador nativo de originais. Esses metadados não fixam bytes futuros.
- `app-rich-draft.production.candidate.sql` usa `app_create/app_save` sob o mesmo titular e os locks do editor. O RPC recebe seletores de ticket para mídias novas e resolve os caminhos no servidor. Preserva todos os campos não editoriais de um rascunho existente, inclusive configurações App. Rascunho novo é neutro. Cada recibo vincula o pedido à conexão, publicação, conteúdo e revisão. Edição e replay rejeitam revisões ultrapassadas. A RPC exige consentimento para App e mídia e inicia com gate fechado.
- `copy-rich.production.candidate.sql` usa `copy_capabilities/copy_channel`. Exige confirmação e o mapa exato de revisões das publicações. A transação compara os blocos de origem com o resultado, rejeita agenda/público/ativação e reverte se o nativo descartar conteúdo. Os IDs dos rascunhos são independentes. O replay é vinculado à conexão e ao envelope e preserva o novo rascunho. Composições com álbum, legenda anexada ou galeria comercial privada são rejeitadas integralmente. As regras existentes para textos neutros permanecem disponíveis na ferramenta textual.
- `production-app-rich.mjs` oferece o adaptador privado de gravação e cópia, sem registrar ferramentas. Usa somente RPCs fixas e os quatro escopos do contrato.
- `app-rich-tickets.production.patch` prepara a adaptação do ticket ao canal App, separada dos módulos compartilhados. O gateway binário da candidata 26 continua restrito a WhatsApp. Para integrá-lo, o ChatGPT deve estender a rota e o validador de entrada com os dois escopos, gates e binding de campanha/publicação/bloco/revisão. O patch sobre o arquivo candidato não deve ser reaplicado como DDL em Produção. Produza um delta a partir da definição instalada e do hash confirmado.

## Mídia compartilhada e Biblioteca

A cópia candidata reaproveita um objeto certificado do próprio titular, sem cópia física. Se o objeto desaparecer ou mudar de versão, uma nova operação será recusada. As duas publicações não têm retenção física independente. Antes de habilitar a cópia real, verificar a política de remoção e substituição para proteger todas as referências até o estado terminal. Carregar arquivos da Biblioteca como anexos físicos permanece bloqueado até haver comprovante de autorização de compartilhamento, origem e destino fixos e redigest após a cópia. O campo de download da Biblioteca não autoriza republicação. Referências nativas de material foram testadas separadamente de anexos copiados.

## Integração e reversão

1. Confirmar o hash da Central e da cópia nativa e conferir as definições de originais, Biblioteca, catálogo e Storage no ambiente de referência.
2. Em banco descartável, instalar a validação de ativos, a RPC App rica e a RPC de cópia nesta ordem. Reconciliar o patch de ticket com o contrato existente e manter ambas as flags novas desativadas fora do ensaio.
3. Vincular o adaptador ao Worker revisado somente após consentimento vigente, sem redirecionar chamadas de escrita textual. Ensaiar com produto, anexos e materiais sintéticos. Conferir revisão, layouts, edição manual, isolamento de usuário e ausência de filas nos dois sentidos. Verificar que itens incompatíveis produzem resposta explícita e não criam cópia parcial.
4. Usar `app-rich-copy.production.rollback.sql` para desligar as flags e revogar as duas RPCs. Retirar o adaptador do Worker e reverter o delta de ticket App se ele tiver sido aplicado. Rascunhos, configurações, comprovantes e objetos permanecem disponíveis para auditoria.

O teste PGlite executa as RPCs candidatas e o código de `campaign_copy_channel` do repositório, com Central de criação/gravação, Storage e identidade simulados. Cobriu gravação, replay, duas direções, revisão incorreta, remoção simulada de bloco durante cópia, versão de objeto substituída, referência revogada e ausência de filas. Não comprova a escrita visual no editor publicado nem a entrega ao executor.
