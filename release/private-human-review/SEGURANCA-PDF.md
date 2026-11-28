# PDF privado — inspeção estrutural candidata (28/11/2026)

## Evidência anterior
Workflow documental #16 (a1372dd) e #18 (f01861d) constam verdes nas capturas do administrador. Aprovação técnica dos testes de retenção e do ensaio de JSON/parecer em PostgreSQL descartável. Prazos, registro externo de exclusões e restauração de backups ainda não homologados; nenhum grant novo em Produção.

## Candidato PDF
pdf-preflight-candidate.py usa qpdf JSON v2 para inspecionar os objetos interpretados (não mera busca textual no arquivo), rejeita criptografia, formulários, anotações, ações, arquivos anexos e referências externas abrangidas pelo perfil restritivo. Rejeita avisos/erros de estrutura, tamanho acima de 2 MiB, acima de 100 páginas e limites de complexidade; processa com timeout e limites de CPU, memória e saída. Não altera os bytes nem executa ações PDF; devolve SHA-256 calculado sobre os bytes originais, tamanho e número de páginas. É um filtro conservador: PDFs legítimos com recursos não aceitos poderão ser recusados. Não é antivírus nem certificação de que o arquivo seja seguro; qpdf não valida toda a semântica dos streams.

O CI instala qpdf do repositório do runner, registra a versão e testa somente documentos sintéticos. Não introduz dependência no aplicativo ou credenciais. A execução ainda precisa ser confirmada. A versão e imagem de runtime de uma eventual implantação deverão ser fixadas e revisadas separadamente.

## Pré-requisitos para integração real (não executados)
- Escolher runtime isolado sem rede, credenciais nem acesso a arquivos da plataforma para o parser; usuário sem privilégios, quotas de CPU/memória, tempo, saída, concorrência e fila; atualizar o parser regularmente. Os limites do subprocesso no protótipo não substituem isolamento real.
- Autenticar a sessão e verificar associação administrativa antes de aceitar bytes limitados no servidor. Revalidar a sessão e a permissão ao persistir. Não confiar em hash ou sinalização de validação enviados pelo navegador.
- Manter o wrapper público de arquivamento PDF bloqueado. Uma rota de servidor confiável deve ser a única forma de arquivar bytes analisados; vincular a análise aos bytes e à versão exatas, evitar reutilização de confirmação, manter versão e hash no banco. Testar revogação e corrida entre validação e gravação.
- Não abrir o original em iframe, navegador ou visualizador automaticamente. Servir apenas download privado autenticado como attachment, no-store, nosniff; prévia futura somente por renderização isolada. Incluir análise de malware e testes com documentos legítimos e malformados, sem enviar documentos reais ao CI.
- Aprovar a retenção e homologar backup/registro externo antes de arquivamento real. O PDF e o parecer não autorizam publicação ou venda.

Referências técnicas: https://qpdf.readthedocs.io/en/latest/json.html e https://qpdf.readthedocs.io/en/latest/cli.html.

Sem migração, sem deploy, sem ativação de PDF, sem mudança em Teste, loja interna, catálogo, pagamentos, Connect AI ou branches financeiras.
