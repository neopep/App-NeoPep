# D2 — triagem do relatório residual recebido em 01/12/2026

Fonte: arquivo neopep-auditoria-residual(1).json, 646250 bytes, analisado integralmente. Não incluir relatório bruto no repositório (contém inventário detalhado do host). Tracker disponível, SHA-256 a586055e55ceb5674b5201056226d03b318a27e5ac3b974d90c49db54ea42067. Status review_required. Imagens exatamente R1: parser 4bc6069fb6fd7e38c10d5b32dcf89012dc64efb0d44aa718d8993520a44c2351; scanner 9b8373675bb760b3ee4407ef3877062c46208d96c8d872a6b5055ea3a0132f0a. Não confundir com R2 testado isoladamente.

- Parser: 296 pacotes, 521 registros (514 open, 7 undetermined; 415 urgência não atribuída, 104 unimportant, 2 low), 74 fontes sem entrada no tracker.
- Scanner: 125 pacotes, 221 registros (217 open, 4 undetermined; 165 urgência não atribuída, 56 unimportant), 26 fontes sem entrada.
- Total 742 ocorrências, 569 CVEs distintos, 173 compartilhadas; nenhum fixed_version informado no snapshot. Não equivale a 742 vulnerabilidades exploráveis. Ausência de entrada ou classificação não é aprovação.

## Decisões e prioridades
1. FFmpeg (212 registros, 7:7.1.5-0+deb13u1). CVE-2026-107678 permanece listado no tracker Debian em 01/12/2026: https://security-tracker.debian.org/tracker/CVE-2026-107678 . R2 mitigação conservadora pssh antes do subprocesso; não corrige binário nem demais CVEs. Priorizar demux MOV/MP4 e H264/AAC; revisão do probe antes da seleção de codecs; outros protocolos, encoders, hardware e formatos não presumidos alcançáveis nem marcados como corrigidos. Manter MP4 gate fechado até revisão direcionada.
2. JPEG: Pillow 13.0.0, libjpeg_turbo 3.2.0 embarcado; dpkg libjpeg-turbo separado. Verificar dependências da wheel e atualizações upstream, não concluir pelo tracker Debian. Decoder forçado JPEG, limites de formato/dimensões e isolamento reduzem superfície. Não habilitar outros tipos.
3. PDF: pypdf e descompressão/objetos sob limites; revisar versão efetiva e advisories Python/native. Não presumir que todos os CVEs de OpenJPEG/TIFF/LibXML são alcançáveis pelo parser; scanner pode ter caminhos diferentes.
4. Scanner: ClamAV instalado fora de dpkg, portanto sua ausência no inventário não prova ausência de vulnerabilidades. Versão 1.4.7 confirmada anteriormente; anúncio oficial https://blog.clamav.net/2026/11/clamav-155-147-security-patch-release.html confirma patch de segurança 1.4.7/1.5.5. Não concluir atestado global. Bibliotecas dinâmicas libcrypto/libxml2/zlib/PCRE2 etc. e dependências estáticas requerem análise própria. FreshClam host 1.5.4 (diferente do daemon); verificar atualização do pacote Ubuntu pelo canal oficial. Não parar scanner ou modificar serviço agora.
5. Host Ubuntu/WSL/Docker/cloudflared fora do escopo dos CVEs Debian de containers. Inventário de versão apenas, sem avaliação de advisories do host. Manter rootless, rede desabilitada nos containers, read-only, limites e serviço health-only.
6. Não aprovar upload com base apenas na triagem por componentes. Comparar R1 e R2 inventários exatos com compare-parser-r2.py, então avaliar delta e testar PDF/MP4 sintéticos próximos do limite, consumo de memória e comunicação VPC binária. Auditoria integral de cada caminho relevante ainda pendente. Se inventários iguais, reutilizar snapshot R1 para dependências (não para atestar comportamento R2); dados da wheel e binários exigem revisão adicional. Nenhum deploy/gate/migração/alteração de serviço.

## Próximo comando local
cd ~/neopep-connect-ai-validator && git pull --ff-only && python3 integrations/campaign-mcp/validator-candidate/compare-parser-r2.py

O script somente inspeciona imagens existentes e executa inventários em containers descartáveis sem rede; não imprime segredos. Não foi executado no host nem modifica serviço ativo. Código de saída 2 indica diferença de inventário a revisar, não falha de segurança confirmada.
