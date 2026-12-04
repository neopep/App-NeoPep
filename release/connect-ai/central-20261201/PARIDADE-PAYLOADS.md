# Paridade dos payloads públicos de Campanhas

Base 7c5f71e. O planejador público de IA oferecia somente criação e
edição de texto. Foi adicionada a edição de legenda geral na primeira
foto usando o marcador nativo 01432001. A revisão autorizada deve ser
lida antes de preparar a edição, sem aceitar um rascunho arbitrário do
cliente. A escrita continua sob revisão e autorização nativas.
Use o ID da própria foto inicial, ou o ID da galeria de produto.
Para atualizar uma legenda use o ID existente do marcador.

| Área | Evidência pública | Integração ainda necessária |
| --- | --- | --- |
| Álbum e fotos múltiplas | Fixture chama a própria função do editor após serialização e reabertura. A primeira foto recebe legenda individual e geral, as demais preservam suas legendas. | Conferir o payload real de execução do álbum. |
| Galeria comercial | O planejador preserva metadados e usa product_save com editor_id. O editor aplica a legenda à posição inicial. URLs em legenda comercial são recusadas. | Comparar preços vigentes e link canônico após a legenda no payload nativo real. |
| Biblioteca, vídeo e documentos | Edição preserva blocos alheios; fixture de referência mantém o ID e posição. As fixtures do coletor usam os seis formatos. | Validar revogação e cópia entre canais do rascunho rico completo. |
| Datas e edição | O planejador mantém data e demais atributos; a fixture valida reabertura. | Comparar a duplicação e o reagendamento reais com o mesmo conteúdo. |
| Windows | O código público diferencia imagem, original e texto. A fixture apresenta a projeção de conteúdo desses ramos. | Certificar o contrato na 0.2.39 instalada. As fixtures não representam autorização de fila nem o envelope completo de álbum. |

No Windows descartável, mapear a projeção para a revisão e posição
aprovadas e passar os bytes finais ao coletor de digest existente.
Rodar com transporte desabilitado. Testar JPEG, PNG, WebP, PDF, MP4
e MOV conforme o formato efetivamente admitido pelo executor. Quando
houver derivação explícita, comparar com o certificado da derivação.
Não aceitar recibo de entrega com base no ensaio.

Integrar somente o planejador no Worker, preservando as 74 ferramentas
e a autorização nativa. Para reverter, retirar a chamada ao planejador.
Os marcadores persistidos usam o formato existente do editor.
Nenhuma alteração de Ubuntu, Storage, permissões ou fila.
