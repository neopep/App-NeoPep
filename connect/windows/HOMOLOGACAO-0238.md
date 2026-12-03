# Homologação física do Connect 0.2.38

A candidata sem assinatura foi compilada no Windows em
`7f2457c5cc1dbcbc0ecca150376c6a1531fbaa95`. A execução 47161094101
valida o SHA-256 do instalador contra o manifesto anexado. O digest
SHA-256 do artefato ZIP 15753143091 é
`f2c722bc0dc364a19ed55621d9ef437cfac291bb8f364e7feb4b33086832b1c1`.
As mudanças posteriores desta branch são testes, documentação e um
conversor isolado que não participa do runtime Windows atual.

## Sequência com sessão autorizada

1. Em Windows isolado, registrar versão, perfil, estado da sessão, grupos
   selecionados e ausência de trabalho despachável. Manter o cofre DPAPI
   na mesma conta Windows. Guardar o instalador anterior aprovado.
2. Conferir versão, commit e SHA-256 de `manifest.json`. Para distribuição,
   gerar os hashes do executável final depois da assinatura e validar a
   autenticidade pelo procedimento oficial. O artefato CI serve ao ensaio.
3. Com conta WhatsApp já vinculada, deixar a tela WhatsApp fechada.
   Cortar a rede, aguardar estado desconectado, restaurar a rede e
   observar a recuperação sem QR. Repetir após suspensão e retomada e
   após encerrar apenas o processo filho da bridge.
4. Registrar horários e os códigos WA sanitizados. Verificar que há
   apenas um processo filho e que os grupos permanecem selecionados.
   Conferir que resposta IPC sem confirmação da conta não sinaliza
   WhatsApp conectado. Comparar com o teste automatizado do socket mudo.
5. Verificar os bloqueios de sessão terminal e o resultado incerto com
   simuladores, sem disparos. Registrar separadamente os cenários de
   hardware e de simulação.
6. Se houver regressão, encerrar a candidata e voltar ao instalador
   0.2.37 aprovado pelo procedimento local. Preservar cofre, perfil,
   seleção de grupos e histórico. Não sobrescrever canal de atualização.

## Contratos de Campanhas

| Etapa | Contrato a preservar |
| --- | --- |
| Foto e vídeo | JPEG no bucket privado de imagens; MP4/MOV e PDF usam originais privados e limites efetivos do executor. |
| Álbum e legenda | Gate de álbum separado. Preservar ordem, legenda geral e individual. Comunicação sequencial e álbum nativo têm semânticas distintas. |
| Produtos e destinos | Revalidar preço, disponibilidade e permissões pelo contrato comercial nativo. O grupo precisa pertencer à seleção autorizada da conexão. |
| Agenda e confirmação | Central nativa com revisão, horário São Paulo, confirmação recente e solicitação idempotente. |
| Fila e cancelamento | Cancelamento só afeta itens elegíveis. Claim/reserva não equivale a aceite. O executor só inicia quando a sessão está apta. |
| Recibos | Vincular resposta ao lote e alvo. Preservar aceite, entrega e resultado incerto como estados distintos. |

A homologação isolada de fila, revisão, TOTP sintético, concorrência e
rollback está no checkpoint público `0c6eb0d`. O editor, o Worker e o
plugin permanecem fora deste pacote.

## Conversão isolada

`connect/whatsapp-lab/image-to-jpeg.mjs` usa um ImageMagick 7 confiável
com caminho absoluto fornecido pelo chamador. Entrada até 12 MiB,
limites de 8192 px e 16 megapixels, saída até 2048 px por lado e
1 MiB, qualidade padrão 88. Preserva proporção, compõe transparência
sobre branco, rejeita sequências e remove metadados. O processo tem
tempo e memória limitados. A integração futura deve usar executável e
política ImageMagick aprovados e ambiente local isolado.
