# Conexão local dos processadores PDF — 28/11/2026

Evidência: workflow #53, commit 2eee2fb, verde na captura do operador. ClamAV real testado com assinatura benigna; base oficial atualizada e varredura completa em host definitivo ainda não homologadas.

## Implementação desta etapa
- pdf-local-worker-host.py implementa transporte local por stdin/stdout entre broker e contêineres de inspeção e scanner. Aceita IDs imutáveis de imagens locais e diretório confiável de assinaturas; não recebe comandos, caminhos ou imagem do navegador.
- Dockerfile.pdf-malware empacota o scanner sem credenciais. Execução local sem rede, sem privilégios, sem volumes de dados do aplicativo, raiz somente leitura, tmpfs e recursos limitados. Assinaturas do scanner montadas somente para leitura. Saída limitada a 4096 bytes por canal, tempo limitado e tentativa de limpeza/verificação de ausência do contêiner.
- tests/private-review-pdf-local-host.py testa transporte real do PDF sintético, rejeição quando não existe base oficial e ausência de chamada de arquivamento nesse cenário, limite de saída e recusa de tags mutáveis. CI ampliado. Nova execução ainda não conferida.

## Limites e decisão de infraestrutura
O adaptador é de host dedicado confiável; não executar no processo web da Vercel nem expor socket Docker ao aplicativo. Imagens de QA ainda usam base/pacotes não fixados por digest e versão na construção. Antes de produção: selecionar host Linux compatível e autorizado, fixar/revisar imagens, validar atualizador oficial de assinaturas e scanner, implementar supervisão/limpeza de órfãos e limites globais, transporte autenticado até host isolado e persistência transacional no Supabase com revalidação do ator, sessão, integridade e versão. A homologação de rejeição por ausência de assinaturas não demonstra sucesso com base oficial. Não disponibilizar upload ou download real antes da integração completa. Nenhuma contratação ou escolha de host foi feita.

Backup manual atualizado confirmado; restauração real e procedimento de reaplicação das exclusões continuam adiados por solicitação do operador. Prazos aprovados; não criar referência fictícia de backup. JSON/pareceres ainda não ativados. Não houve alteração no banco, Vercel, Teste, catálogo, pagamentos, frente financeira ou Connect AI.
