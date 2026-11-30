# Etapa 014 — Connect Windows 0.2.30

Base `02153c11f82a0e60394f71062bb8bd68e78ca05f`. Branch independente `fix/connect-windows-finalizacao-014`. A referência confirmada pelo proprietário para o instalador atual é 0.2.29. A migração de compatibilidade 017 versionada também inclui 0.2.29. A distribuição autenticada atual não foi verificada com uma sessão Windows.

O ciclo do Connect conserva o cofre DPAPI por perfil e o supervisor existente. A recuperação por heartbeat aguarda um envio ativo, e a desconexão intencional aguarda envio ou sincronização em curso. Com vínculo já sincronizado, a desconexão confirma a revogação no servidor antes de apagar o cofre. O número confirmado, quando disponível, permanece no cofre. Mudança detectada revoga o identificador anterior, esvazia a seleção ativa e exige revisão do vínculo. Se um identificador conhecido não puder ser confirmado, o cliente suspende o uso dessa sessão para campanhas. Cofres antigos sem identidade confiável recebem uma referência na primeira identificação verificável. Grupos históricos permanecem no vínculo revogado.

## Contratos candidatos

1. Conferir os contratos ativos e instalar, conforme ambiente, health e reconnect se ausentes. A atualização de grupos usa o mesmo registro de comandos, a mesma autenticação do dispositivo e o mesmo fence e prazo.
2. Revisar `connect-sync-groups.candidate.sql`. O painel envia `wa_reconnect_request` com `command: sync_groups`. Apenas administrador proprietário de instalação aprovada em 0.2.30 pode solicitá-lo. O Windows correlaciona a foto atual dos grupos à solicitação. A conclusão atualiza apenas metadados dos grupos já selecionados, com trava de conexão e revisão capturada no claim. Snapshot incompleto conserva a seleção anterior. Repetição confirmada devolve a revisão já registrada. O comando não altera gates de campanha.
3. Revisar as definições de `neo_campaign_dispatch_device_v1`, `neo_campaign_rich_admin_v1`, `neo_campaign_rich_device_v1` e `campaign_wa_auto_rebind`. Fornecer os fingerprints revisados na configuração de sessão `neopep.connect_030_contracts` para `connect-030-compat.candidate.sql`. A candidata estende as listas existentes de 0.2.29 para 0.2.30. Confirmar registrador e heartbeat de `neo_connect_device`, contrato de distribuição `neo_connect_update` e manifesto assinado no perfil certo antes de instalar. Se Teste não possuir as mesmas capacidades, revisar o delta e manter gates fechados.
4. Antes de aplicar, guardar as definições atuais. Em caso de reversão, retirar a oferta de atualização, manter histórico dos comandos, restaurar os gates versionados e os helpers após revisar comandos ativos. As novas colunas podem ser preservadas para auditoria.

## Mídia

Baileys e a bridge revisados expõem envio individual com recibo. O álbum nativo continua sem suporte homologado. A conversão explícita existente no editor reaproveita a fila de fotos individuais, com ordem, legenda e recibo por imagem. O dispatcher atual e as regras de retry/falha incerta permanecem. O corte continha limites de 25 MiB e envelope IPC de 40 MiB. A candidata alinha o original MP4/MOV a 50 MiB nas duas camadas, considerando a expansão base64 do IPC e preservando 5 MiB para PDF. O limite de upload e as autorizações no servidor continuam necessários.

## Compilação e distribuição

O workflow de candidata para Windows usa o script existente `connect/windows/build.ps1 -Perfil Teste -Version 0.2.30`, que gera binário para os dois perfis, setup, SHA-256 e manifesto. A CI de candidata não publica artefatos do repositório público. O instalador oficial precisa de execução e armazenamento privados e do assinador RSA autorizado. Depois do build oficial, verificar manifesto, SHA-256, assinatura, upgrade de 0.2.29, preservação dos cofres e modo minimizado. Homologar recuperação de rede e reinício em Windows, com provedor ou grupo autorizado antes de oferecer atualização. Os ensaios locais são simulados. Nenhuma migração remota, publicação web ou mensagem real faz parte desta entrega.

## Evidência final

- Consulta somente leitura de Produção confirmou uma instalação aprovada em 0.2.29 e zero registros na tabela de releases privadas. A instalação é verificável pelo heartbeat. A origem e a assinatura do instalador usado nesse computador não foram verificadas.
- Nos quatro contratos de compatibilidade de Produção, as listas com 0.2.29 aparecem 1 vez no dispatcher de dispositivo, 7 no administrador rico, 14 no dispositivo rico e 1 no rebind. Em Teste, o dispatcher de dispositivo não usa a lista 0.2.29. A candidata conservadora rejeita esse ambiente até revisão seletiva desse contrato.
- Build web e check aprovados. Os testes locais cobriram bridge, reconexão simulada, atualização correlacionada, ordem de imagens, limites MP4/MOV/PDF e SQL isolado, incluindo fence inválido, versão antiga, retry e revisão concorrente.
- A execução Windows `46460627382` no commit `0535f920b16a653ffd0679597d7d1c0a4d94282c` compilou a candidata 0.2.30 e validou a existência do setup e do manifesto. A execução pública reteve zero artefatos. Para fornecer o EXE assinado, executar no pipeline privado com o assinador do proprietário. O ensaio em Windows físico de upgrade, bandeja e interrupção de rede continua pendente.
