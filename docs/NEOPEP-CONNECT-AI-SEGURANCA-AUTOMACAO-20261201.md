# NeoPep Connect AI — segurança e operação privada

Candidata independente `desenvolvimento/connect-ai-seguranca-automacao-20261201`, derivada de `8ef6dd3b058d83b811ff880244cbb91ac7ae6514`. A complementar `desenvolvimento/connect-ai-especialistas-criativos-20261127` foi conferida em `4da3e1c4`. A etapa 004 já tem transporte, bundle e health VPC autenticado demonstrados nos registros. A homologação integrada e clientes finais continuam separadas. Nenhum trabalho da complementar foi mesclado.

## Auditoria residual

| Superfície | Avaliação | Evidência e decisão |
| --- | --- | --- |
| FFmpeg 7.1.5 | CVE-2026-107678 alcançável no fluxo MP4. A política chama explicitamente `-f mov` em ffprobe e ffmpeg, e a versão upstream correspondente inclui o handler `mov_read_pssh`. O MP4 claro é o formato permitido. MOV como tipo de entrada continua recusado. | O registro CNA indica versões até 9.0.2. A tag upstream n9.1 usa liberação iterativa, mas isso não prova o estado do pacote Debian instalado nem resolve todos os riscos do demuxer. A candidata R2 bloqueia preventivamente o marcador `pssh` antes de qualquer subprocesso nativo. Essa recusa conservadora pode abranger coincidência em bytes legítimos. R1 permanece disponível. [CNA](https://github.com/CVEProject/cvelistV5/blob/main/cves/2026/107xxx/CVE-2026-107678.json) · [FFmpeg n7.1.5](https://github.com/FFmpeg/FFmpeg/blob/n7.1.5/libavformat/mov.c) · [FFmpeg n9.1](https://github.com/FFmpeg/FFmpeg/blob/n9.1/libavutil/encryption_info.c) |
| Pillow e pypdf | O relatório anterior registra ausência de resultado no OSV para os pacotes Python consultados. A wheel Pillow tem dependências nativas com ciclo próprio. No caminho atual o parser força JPEG e limita pixels. Bibliotecas habilitadas no artefato e outras entradas são avaliadas separadamente. | A rotina nova lista features/versões e arquivos nativos do ID R1. Este executor não contém a imagem. [Dependências de build Pillow](https://github.com/python-pillow/Pillow/blob/main/docs/installation/building-from-source.rst) |
| ClamAV e dependências | O registro anterior confirma ClamAV 1.4.7 e EICAR no R1. O inventário dpkg é insuficiente para dependências compiladas estaticamente. | A rotina nova recolhe bibliotecas dinâmicas do executável exato e versões do host. OpenSSL, Zlib, BZip2, PCRE2 e dependências Rust entram na revisão pela configuração upstream e comprovação no artefato. [ClamAV 1.4.7](https://github.com/Cisco-Talos/clamav/blob/clamav-1.4.7/CMakeLists.txt) |
| Host e limites | Scanner e parser seguem em containers separados. O diagnóstico verifica rootless, ID de imagem, usuário, ausência de rede, memória/swap, PIDs, capacidades e rootfs. O parser tem deadline, saída limitada no gateway persistente e descarte do container. As assinaturas devem estar atuais no daemon. | A leitura direta do Debian Security Tracker retornou HTTP 403 neste executor. Não há atestado global. Ferramenta usa o tracker oficial quando alcançável e mantém achados sem classificação em revisão. [Debian](https://security-tracker.debian.org/tracker/source-package/ffmpeg) |

Os updates direcionados de zstd e shadow já registados no R1 foram preservados. R2 é apenas mitigação candidata, sem atualização indiscriminada de dependências. Ainda é necessário auditar o inventário efetivo R1, confirmar a assinatura carregada e cruzar as versões nativas e do host com fabricantes. A CI local não consegue medir pico real em cgroups nem confirmar recarga de ClamAV real no computador do proprietário.

## Operação local

Um comando no Ubuntu a partir da raiz do clone com esta branch:

```bash
bash integrations/campaign-mcp/validator-candidate/verify-maintenance.sh
```

Executa casos sintéticos, diagnóstico local autenticado e inventário dos IDs R1. Em falha de qualquer etapa, continua as independentes e retorna código não zero. Nenhum segredo ou saída bruta de logs é impresso. A atividade da unidade do túnel é distinta da conectividade VPC. O diagnóstico sozinho não reexecuta a sonda VPC aprovada. `maintenance.py start` oferece recuperação sob demanda das unidades locais instaladas e inativas, sem reinstalação. A inicialização automática tenta seis vezes e usa as políticas de recuperação já instaladas após a subida.

Para homologar R2, `bash integrations/campaign-mcp/validator-candidate/build-parser-security-r2.sh` produz uma imagem separada e verifica o ID base e o hash do parser antes do build. Depois comparar com o teste sintético existente do gateway persistente usando explicitamente o ID R2, medir memória/CPU com fixtures e confirmar a remoção de containers temporários. Capacidade real próxima de 1 MiB e 5 MiB ainda exige benchmark no WSL. A publicação do gateway operacional continua fora deste pacote.

No PowerShell comum da conta proprietária, a partir do diretório que contém o script, um comando de instalação:

```powershell
.\install-windows-startup.ps1 -Mode Install -Distribution Ubuntu-24.04 -LinuxUser USUARIO_UBUNTU
```

Use o nome real da distribuição e do usuário WSL. A tarefa registra somente o logon do proprietário, em nível limitado, sem senha armazenada. Usa processo WSL sem janela, mantém a distribuição ativa e inicia as unidades existentes na ordem Docker → scanner → gateway → túnel. FreshClam é o serviço de sistema já instalado e sua atividade é verificada antes de declarar prontidão. Bloquear a tela mantém a sessão. Logoff encerra a sessão interativa, e após reboot a tarefa roda no próximo login. Startup antes do logon e sobrevivência ao logoff não são prometidos. Ainda é necessário testar no Windows real os cenários de reboot, logoff e bloqueio. A tarefa falha de forma segura se faltar Windows Script Host ou se a distribuição e o clone não corresponderem.

Reversão Windows com o mesmo script e `-Mode Remove`, que remove apenas a tarefa própria. Nenhuma unidade existente nem instalação do NeoPep Connect Windows é alterada. Para reverter a mitigação, preservar os IDs R1 e descartar a imagem candidata R2 se necessário. Não alterar serviços ativos durante a homologação.

## Validação e integração

- Suíte local de 15 casos Python e 4 casos do adaptador MCP de mídia aprovada. Inclui formatos sintéticos válidos e truncados no parser local, MIME e hash divergentes, limites exatos via HTTP simulado, concorrência, interrupção, falha fechada, recuperação, rotina de startup com retry limitado e diagnóstico sem segredos.
- As dependências locais de formato são diferentes do artefato R1. Windows/PowerShell, Docker rootless com os IDs reais, EICAR de novo na candidata R2, pico de memória, atualização de assinaturas e reboot ainda dependem do host. Os ensaios reais R1 constam no progresso anterior.
- Incorporar somente os scripts de manutenção, testes, inventário e patch R2. Gateway, adaptadores MCP, units instaladas, Cloudflare, túnel, consentimento e flags operacionais permanecem no trabalho concorrente. Nenhum deploy, SQL remoto ou upload real foi realizado.
