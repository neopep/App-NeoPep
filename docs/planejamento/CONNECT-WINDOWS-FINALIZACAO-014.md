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

## Entrega pelo pipeline privado

A execução privada `46461427180` usou o SHA `1d222e954fb39c1d77fa606663e1a57e7659053f` e gerou o artefato restrito `connect-teste-0.2.30-46461427180-1`. A CI confirmou hash e tamanho contra o manifesto, instalação limpa, abertura com `--background` e remoção. O EXE suporta os dois perfis. Este manifesto de build corresponde ao canal de Teste. O workflow de release exige um SHA já presente na `main` para o canal de Produção.

### Assinar e preparar rascunho no computador do proprietário

Use a mesma conta Windows em que o agente oficial e o certificado CNG RSA estão instalados. O GitHub CLI precisa ter acesso de leitura ao repositório e aos artefatos privados, com credencial no cofre Windows. Para processar a execução já concluída, acione a tarefa existente e confira o recibo do run:

```powershell
Start-ScheduledTask -TaskName 'NeoPep Connect Release Agent Teste'
$agentDir = Join-Path $env:LOCALAPPDATA 'NeoPep Connect Release Agent'
Get-Content (Join-Path $agentDir 'receipts\46461427180-1.json')
```

O resultado esperado é `RASCUNHO_PRONTO`. O assinador confere o pino público, recalcula SHA-256, assina e verifica o manifesto com a chave não exportável, envia o EXE ao bucket privado e registra o rascunho em Teste. A liberação fica no painel.

Se o agente ainda não existir, execute a instalação oficial pela primeira vez no checkout revisado, usando o thumbprint do certificado já autorizado em `Cert:\CurrentUser\My` e o blob revisado do workflow privado desta execução. Informe a credencial do agente somente na entrada segura do script e configure apenas seu digest no segredo da Edge de Teste conforme o procedimento oficial. Inclua os parâmetros de bootstrap para aceitar o build já concluído:

```powershell
.\release\connect\install-release-agent.ps1 `
  -SigningThumbprint '<thumbprint do certificado autorizado>' `
  -WorkflowBlob '3def75a277a54e9eda489e9068ea9ced42e5c723' `
  -BootstrapRunId '46461427180' `
  -BootstrapSourceSha '1d222e954fb39c1d77fa606663e1a57e7659053f' `
  -BootstrapVersion '0.2.30'
```

Em agente existente, `ERROR_PROVENIENCIA` pede verificar se o blob fixado corresponde ao workflow revisado e se a conta consegue ler o artefato. `ERROR_ASSINATURA` pede conferir validade e correspondência do certificado CNG RSA não exportável com a chave pública do build. `ERROR_STORAGE` ou `ERROR_RASCUNHO` pede conferir a credencial e a Edge de Teste. Preserve a chave e a configuração existentes ao diagnosticar.

### Homologar o upgrade

Em Windows com uma conta autorizada de Teste, use a atualização do painel quando o rascunho estiver assinado e aprovado pelo proprietário. Confirme que a instalação conserva preferências, cofre, vínculo e grupos autorizados em relação a 0.2.29. Com o app minimizado e sem campanha ativa, interrompa e restabeleça a rede. Confira o heartbeat e a retomada sem novo QR. Reinicie o Windows com inicialização automática habilitada e repita a verificação de sessão. Esses ensaios físicos complementam o smoke de CI e o teste simulado de reconexão.

A suíte completa registrou 724 aprovações em 729 testes após ajustar as asserções de limite de mídia e do payload administrativo. As cinco falhas também foram reproduzidas no ponto de corte `02153c11`: projeções do rascunho de produto, módulo de localização oficial, snapshot financeiro de Produção, domínio canônico de produto e instalação PWA de Teste. Os arquivos de execução da candidata permanecem no SHA do build. As revisões seguintes documentam a entrega e atualizam apenas os testes.
