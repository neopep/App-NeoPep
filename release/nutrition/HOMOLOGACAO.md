# Homologação de Minha alimentação

## Base de Teste

Uma consulta somente de metadados ao projeto `neopep-staging` (`qnuluspqfazdppciermw`) confirmou PostgreSQL 17, `auth.users`, `public.neo_consents` e `storage.objects`. O campo `created_at` dos objetos é timestamptz. A chave dos consentimentos é `(user_id,purpose,version)`, a versão vigente é `2026-11-v1`, e a leitura é limitada ao titular. O bucket `neo-private` é privado. As políticas atuais vinculam leitura e exclusão ao primeiro segmento do caminho. A inserção requer os consentimentos de saúde, fotos e termos. A tabela `neo_nutrition` ainda não existia quando a consulta foi feita.

A etapa 012 está planejada no controle de execução. A auditoria do repositório e dos metadados de Teste não encontrou contrato de entitlements de assinaturas para o módulo. O acesso usa a sessão existente, a política por titular e os consentimentos vigentes. Integração por plano depende da entrega desse contrato.

## Sequência autorizada

1. Confirme o projeto Supabase acima e o destino Vercel de Teste. Confira os nomes das policies e a ausência do módulo novamente, pois a verificação foi pontual.
2. Aplique `004.candidate.sql` em Teste após autorização. A transação cria as tabelas próprias, as policies, a função de seleção segura e uma policy restritiva para o prefixo de fotografias do módulo. Nenhuma tabela de outros módulos é reescrita.
3. Integre seletivamente a branch no build de Teste e defina `NEO_STAGING_NUTRITION_ENABLED=1` no projeto de Teste. Use a pipeline de Teste existente. A interface também verifica a URL do Supabase e bloqueia a URL de Produção mesmo com a flag ligada. A branch de trabalho mantém autodeploy bloqueado.
4. Para reverter, retire a flag, gere o build de Teste e, se precisar congelar gravações, aplique `004.rollback.sql`. A leitura do titular, a exportação e a exclusão dos registros permanecem disponíveis pelo contrato. A política de limpeza continua protegendo referências.

## Roteiro do proprietário

1. Entre em Teste com uma conta sintética habilitada e com os consentimentos vigentes. Abra **Início → Minha alimentação → Acessar minha alimentação**. Em outra conta, confira o isolamento.
2. Em **Hidratação**, registre um copo, uma garrafa e um volume personalizado. Confira o total, a animação, o histórico por data e a remoção do último copo.
3. Em **Diário**, adicione uma refeição e preencha horário e detalhes. Habilite a permissão de fotografia em **Permissões**, anexe um JPEG fictício e abra a imagem. Edite e remova a foto. Tente repetir em outra conta e confira que o arquivo não pode ser acessado.
4. Em **Receitas**, crie uma receita para duas porções com `1 1/2 xícara de fruta` em uma linha. Ajuste para quatro e confira a quantidade recalculada. Linhas como `Canela a gosto` continuam como escritas. O ajuste é uma prévia, e a receita original permanece com as porções da edição. Use **Adicionar ao plano** ou **Enviar para compras** para transferir as quantidades mostradas.
5. Em **Planejamento**, selecione um dia, crie uma refeição e experimente a cópia diária ou semanal. Use **Gerar lista de compras** na semana que estiver aberta. Uma refeição só entra no diário se você confirmar **Copiar para diário**.
6. Em **Compras**, crie duas listas, renomeie uma e selecione-a no seletor. Adicione itens, duplique, arquive e restaure. Registros anteriores ficam na **Lista original**. Importações vão para a lista ativa selecionada, ou para a lista original quando nenhuma lista nomeada estiver selecionada.
7. Em **Histórico**, percorra mais de uma semana. Em **Meus dados de alimentação**, baixe **Exportar registros** e os lotes de fotos. O JSON organiza registros por tipo, vincula fotos pelo identificador e informa arquivos indisponíveis. Cada lote contém até 20 imagens.
8. Interrompa a conexão durante upload e durante a gravação do registro. Ao recuperar a rede, use **Retomar envio da foto** na mesma sessão. Confira que não surgiram duplicidades. Se o cliente tiver fechado, confira o registro após reabrir. Um envio sem referência pode ser removido por **Limpar fotos sem registro** após 24 horas.
9. Abra a mesma conta em duas sessões. Edite dados em ambas e confirme que a revisão antiga é rejeitada. Confira os temas claro, escuro e automático em celular e desktop.

A limpeza seleciona até 100 objetos antigos por chamada, no prefixo exato do titular. O servidor grava uma marca persistente para cada candidato. Essa marca impede que o objeto seja vinculado após a seleção ou excluído enquanto está referenciado. A remoção física usa a API Storage e uma nova tentativa pode recuperar uma remoção de resultado incerto. O rascunho de upload fica em memória da sessão e se perde ao fechar a página. Um novo envio verifica os bytes armazenados antes de tratar uma resposta incerta como aceita.

Os testes em PostgreSQL descartável e a revisão do esquema de Teste não equivalem a um ensaio com Auth e Storage reais. A execução desse roteiro permanece pendente de autorização para aplicar a candidata e disponibilizar um build no ambiente de Teste.

## Execução em Teste em 1/12/2026

- Domínio conferido em `https://teste.app.neopep.com.br`. O frontend publicado informava o commit `96d887edce0d555713f1ba6a3651f5a812885b44`. O status do commit no GitHub apontava para o deployment Vercel `4xvoVymDeZ1BCb6yqKEpB6qKLgeb` do projeto `app-neopep-staging`.
- A integração seletiva está em `integracao/minha-alimentacao-004-teste`, com o commit publicado de Teste como pai e o delta funcional de `3d6f3ae866f5810b551ddbdb8c42683bf8feb43e`.
- O [snapshot de metadados](staging-preflight.json) registrou as estruturas, permissões relevantes e a configuração do bucket antes da mudança. As tabelas da etapa ainda não existiam. A candidata é aditiva e não modifica linhas antigas. O arquivo não é um backup integral.
- O Supabase de Teste registrou `nutrition_004_staging` na versão `20261201130648`. Verifiquei as tabelas com RLS, a RPC e a policy restritiva do Storage. A Data API recusou leitura anônima com HTTP 401 e código PostgreSQL `42501`.
- Um ensaio transacional no banco remoto usou duas identidades sintéticas, conferiu CRUD do titular, rejeição de revisão antiga, leitura e exclusão bloqueadas entre contas e exigência de consentimento. A transação foi revertida e uma leitura posterior confirmou zero registros do módulo e zero contas do ensaio. O ensaio não efetuou login pelo Auth nem enviou arquivos ao Storage.
- O build local confirmou ativação com `NEO_STAGING_NUTRITION_ENABLED=1`, URL do Supabase de Teste e revisão de cache da PWA. O autodeploy da branch está desabilitado. O dashboard Vercel solicitou login, e o deployment integrado e as capturas do site publicado permanecem pendentes.
- Build, check e os sete testes direcionados de alimentação, PWA de Teste e preservação financeira passaram. A proteção financeira continua comparando os bytes anteriores e valida por hash o bloco isolado de alimentação. Os testes de localização, link canônico, revisão offline da ficha e expectativa antiga do comando Vercel já falham na base publicada `96d887e`.
