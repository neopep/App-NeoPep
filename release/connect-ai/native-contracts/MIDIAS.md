# Contrato nativo de mídia e cópia com retenção

A integração usa a Central existente e os gates de Produção. A origem
é revisada e a cópia é criada como rascunho inativo. Os candidatos
públicos reaproveitados vieram de `b76bc9ec`.

## Transferência e limites

| Caminho nativo | Contrato observado |
| --- | --- |
| `campaignMediaUpload(path,jpeg)` | `neo-campaign-images`, JPEG até 1.048.576 bytes no adaptador. O editor pode converter outras imagens legíveis em JPEG. |
| `campaignOriginalUpload(path,file)` | `neo-campaign-originals`, PDF, MP4 ou MOV até 52.428.800 bytes no adaptador, com MIME e extensão coerentes. Usa ArrayBuffer e impede sobrescrita. |
| Biblioteca | Consultar `neo_library_upload_limits_v1`. O teto aceito pelo adaptador é 209.715.200 bytes. Autorizar compartilhamento por arquivo com `neo_library_campaign_share('authorize', …)` antes de emitir URL assinada. |
| Cópia com recibo | A candidata reconhece JPEG, PDF e MP4. Tamanho e formatos anunciados devem seguir os gates e o transporte de tickets efetivamente instalados. O limite manual de 50 MiB não autoriza transferências maiores no MCP. |

A adaptação de álbum a imagens sequenciais, o encaixe de legendas, a
conversão de galeria em referência comercial e a redução de capa da
Biblioteca a referência exigem consentimento explícito na prévia. Não
há conversão automática de disco ou de MIME. O destino não herda
entregas, horários ou públicos ativos. Galerias convertidas preservam
a referência e a autorização nativa ao produto, mas deixam fotos,
artes e legendas individuais na origem. A adaptação de capa também não
transfere o anexo da origem. A apresentação idêntica nesses casos e a
certificação do transporte de arquivos grandes pelo MCP permanecem pendentes.

## RPCs

- `neo_connect_ai_retained_copy_v1(p_connection,p_phase,p_data)`.
  `preview` recebe `requestId`, `campaignId`, `channel` e
  `revisions` (IDs das publicações e suas revisões atuais).
  Opções booleanas `sequentialAlbum`, `foldCaptions`,
  `referenceGallery` e `referenceLibraryCover` vinculam as adaptações
  ao fingerprint. `reserve` repete a intenção com fingerprint e
  `confirmed:true`. Os tickets de destino retornados devem receber cópias
  independentes dos bytes por meio do transporte autorizado.
  `finalize` recebe `requestId`, fingerprint e `receipts` com
  `ticketId`, `sha256` e `version`. Retorna campanha, canal e
  número de publicações. Repetir o UUID com o mesmo contexto recupera o
  resultado. Mudança de revisão retorna `40001`, autorização ausente
  `42501`, conflito de solicitação `23505` e mídia indisponível `55000`.
- `neo_connect_ai_copy_source_v1` recebe conexão, campanha,
  publicação, canal, revisão, bloco e ticket. Vincula a cópia à revisão
  salva. O adaptador precisa verificar hash e versão do objeto após a
  leitura e no destino. Não devolver caminhos privados ou credenciais
  ao cliente MCP.
- `neo_connect_ai_app_rich_draft_v1` usa criação, gravação e configuração
  no editor App. `neo_connect_ai_copy_rich_v1` é a cópia compatível
  existente. Use a variante com retenção quando houver mídias que
  precisem sobreviver à origem.
- `neo_private.connect_ai_retained_copy_orphans_v1` recebe titular e
  solicitação. Retorna candidatos com ticket, bucket e versão apenas
  após expiração da reserva e verificação das referências. A consulta
  não exclui objetos e não constitui autorização para excluir.
- A candidata `retained-media-protection` registra proteção por
  chave estrangeira no mesmo commit da finalização. Se a versão do
  objeto desaparecer antes, a finalização reverte. Se estiver protegida,
  excluir a linha do objeto falha por integridade referencial. A aplicação
  desta barreira à exclusão física ainda deve ser validada com a API
  Storage descartável, usando os mesmos papéis de Produção.
  A proteção desta candidata cobre os destinos de cópias finalizadas.
  Não autoriza limpeza automática nem oferece liberação das proteções.

## Ordem e rollback

Conferir primeiro fingerprints, compatibilidade de tickets App/WhatsApp,
`storage.objects.id` e versão de cada objeto. Revisar a adaptação de
tickets App contra o contrato instalado. Sequência candidata em
`release/connect-ai/central-20261201/`: `rich-assets`, `app-rich-draft`,
`copy-rich`, `copy-source`, `copy-retained` e
`retained-media-protection`. Manter gates fechados durante a integração.
Se já houver cópias retornadas com mídias, a proteção rejeita a instalação
até existir um backfill validado. Aplicar também essa condição quando
comparar com o banco de destino.

A reversão conserva rascunhos, tickets e blobs. Desativar a cópia e a
limpeza antes de reverter. Manter a proteção ao desativar a operação;
usar o rollback específico da proteção apenas se outra barreira equivalente
for instalada ou se as cópias protegidas tiverem sido tratadas.
