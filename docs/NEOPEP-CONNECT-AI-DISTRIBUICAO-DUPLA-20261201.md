# Regra permanente de distribuição — MCP direto e ZIP (01/12/2026)

Manter as duas modalidades privadas, independentes, para ambos os ambientes:
| Ambiente | MCP remoto | Pacote Desktop |
|---|---|---|
| Produção | https://connect.neopep.com.br/mcp | https://app.neopep.com.br/assets/NeoPep_Connect_AI_Producao_1.0.5.zip |
| Teste | https://connect-teste.neopep.com.br/mcp | https://teste.app.neopep.com.br/assets/NeoPep_Connect_AI_Teste_1.0.5.zip |

As modalidades apontam para o mesmo backend de cada ambiente, com OAuth e consentimento individual. ZIP não é segundo backend, nem substitui autenticação. Não exigir reinstalação por mudanças remotas de OAuth; revisar manifesto, skill e versão quando contrato distribuído mudar. Não prometer sincronização de contas/clientes, nem escrita em pacote de leitura. Preservar a distribuição privada e disponibilizar ZIP apenas nas superfícies compatíveis.

Conferidos deployments Vercel READY: Produção 0f4d495934968dde06f6acb029d60557c179c500; Teste 3491f9ebf5fab86d15f416dd2ddf46c4f4bac8d2. Painéis incluem ambas modalidades. ZIPs 1.0.5 conferidos no GitHub: três entradas (plugin.json, mcp.json, skill); manifests Read, nomes e URLs específicos por ambiente. MCP configs streamable-http com URL correta, sem tokens. Blobs Prod d0eb843ba6b5797bd8b3e894d35d9f5c531a9a27 / Teste 1e6fe09c0d291f2f19518b42f82b6b5c539c535. Não regenerados. A instalação real do ZIP Teste e revalidação do ZIP Prod após a correção permanecem pendentes.

VALIDAÇÃO REAL NESTA CONVERSA: Produção nova conexão 21:42:03 BRT, sessão ativa, get_capabilities e list_campaigns bem-sucedidos (5 campanhas, contrato preview.4, 8 ferramentas habilitadas). Teste get_capabilities bem-sucedido, 8 ferramentas de leitura. Workers vigentes Prod 4d0a96b6-7b06-449f-b2fd-71b8ce8beee9, Teste 590e7948-63ee-4956-b301-e72e0889ffc7. Ambos corrigidos para OAuth/refresh; escrita Prod bloqueada. Teste pilot gate habilitado, conexão individual de leitura. O catálogo efetivamente exposto nesta conversa ainda contém somente 8 ferramentas Teste. Não se pode solicitar a ferramenta de escrita a partir desse catálogo; é preciso atualizar descoberta no cliente, possivelmente em nova conversa, e consentimento oficial read+drafts, sem revogar a leitura atual. Não confundir permissões de ação do ChatGPT com OAuth. Depois homologar um rascunho sintético sem mídia/destino/horário/envio, edição bidirecional, idempotência, revisão e ausência de fila. Renovação após expiração prolongada e integração real do ZIP ainda pendentes.

Sem alterações de infraestrutura, ZIP, banco, campanhas, Vercel ou Windows nesta etapa. Branch Windows 1e12d21c096771a2d269a405b581ac0c77ec8c30 conferida. Não publicar candidata integral. Preservar referências criativas e separar trabalho concorrente.
