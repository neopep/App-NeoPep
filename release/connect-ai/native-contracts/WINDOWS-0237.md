# NeoPep Connect Windows 0.2.37 candidata

Base de Campanhas `f55169e985850d8445040c2c319909a7c5b548fe`.
A árvore Windows/bridge da referência 0.2.36 foi recuperada de
`1e12d21c096771a2d269a405b581ac0c77ec8c30`. Esta é uma candidata, sem
reserva oficial de versão. A consulta de tags e releases públicos e do
repositório privado de builds não encontrou a 0.2.37.

## Recuperação e IPC

O diagnóstico WA-ENVELOPE-FORMATO vinha do tratamento de argumentos ou
formato na leitura do envelope de stdout. O código não identifica o
conteúdo da linha que falhou no equipamento. A leitura agora separa
framing, payload e cofre, ignora envelopes inválidos e registra apenas
um código IPC por processo. O heartbeat continua verificando o bridge
mesmo sem abrir a aba de conexão.

O watchdog do provedor e a recuperação do processo têm responsabilidades
distintas. A recuperação do processo mantém uma única tentativa pendente,
com intervalos de 5 a 300 segundos. O vínculo de sessão substituída ou
expirada é bloqueado no próprio cofre DPAPI. A desconexão voluntária
continua usando a remoção local e a revogação existentes. Não há
repetição automática de mensagens incertas. Preserva-se a atualização
dos grupos após confirmação da conta e a recuperação remota anterior ao
envio, com limite de sessão e sem interromper envios ativos.

## Build, assinatura e rollback

O CI compila o instalador x64 com a versão candidata e verifica seu
manifesto e SHA-256. O CI da branch pública não publica o instalador.
Para gerar o pacote de assinatura no Windows, use o PowerShell com
Node x64 24.22.1 e a chave pública oficial:

```powershell
./connect/windows/build.ps1 -Perfil Teste -Version 0.2.37 -PublisherPublicKey <chave-publica> -Output <pasta-privada>
```

O EXE contém os perfis Produção e Teste. O assinador autorizado deve
seguir a cadeia existente e recomputar o SHA-256 do EXE final caso a
assinatura modifique seus bytes. Aguardar o aceite físico em atualização
de 0.2.36, com rede, suspensão, reinício, bridge interrompida, grupos e
recibo simulado. O rollback operacional é a reinstalação aprovada da
0.2.36 com backup do perfil protegido feito no mesmo computador e
usuário Windows. Não apagar nem migrar o cofre no rollback. Uma sessão
substituída deve continuar bloqueada até decisão explícita do titular.

## Checkpoint de validação

- Fonte compilada: `38817d1a091ca104c8164bdba40c2efb0c243d5b`.
- Windows x64: execução 47115781822, job 144286269188, compilação
  e validação de manifesto aprovadas. Alvo de build staging com os
  dois perfis. O passo conferiu o SHA-256 contra o EXE gerado.
  O endpoint de download dos logs recusou acesso, portanto o valor
  do SHA-256 do instalador não foi recuperado nesta sessão.
- Suítes: App 772/772, MCP 23/23, contratos Windows 26/26,
  bridge 23/23 e álbuns/protocolo 5/5. Build e check do App aprovados.
- A seleção dos grupos continua sujeita à confirmação explícita.
  Após recuperar a conexão, o cliente atualiza a lista da conta
  confirmada e anuncia o estado conectado ao servidor.
- A origem observada da divergência do cloud.js foi o artefato
  compilado. O rebuild isolado de `src/cloud.js` de `5abc023c`
  reproduziu byte a byte o asset público, SHA-256
  `bd443b5f4c94961190618be56ee82b3f8b247210c65c3a4811716778748e8e25`.
- Campanhas cumulativas seguem no manifesto v56. TOTP autenticado
  das demais operações, arquivos grandes pelo MCP, equivalência
  de galerias e retenção com Storage/Windows físicos ainda precisam
  de homologação. Esta etapa preserva o Worker e os plugins ativos.
