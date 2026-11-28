# Revisão humana privada — candidato isolado

Este pacote implementa o núcleo de registro de pareceres humanos sobre documentos sintéticos: responsável único, identidade administrativa confirmada no servidor, versão e hash vinculados ao parecer, histórico de decisões, bloqueio de versões antigas e de contas substituídas. Não há IA nem serviços externos.

**Limites:** o operador confiável do banco designa o responsável no ensaio; não existe ainda uma interface administrativa conectada a esse núcleo. O hash é o da versão registrada no ensaio, não uma comprovação do conteúdo real entregue. As tabelas e funções não têm grants de cliente nem RPC exposta. Pareceres privados não habilitam publicação, acesso anônimo ou aquisição. O candidato não contém catálogo real, não altera checkout, Mercado Pago, Connect AI ou o backup. Não aplicar diretamente a Produção ou Teste.

Executar `node --test tests/private-human-review.test.cjs` com as dependências versionadas do repositório. O teste usa PGlite descartável, sem credenciais nem acesso remoto. A integração de eventual catálogo público exige escopo de materiais efetivamente elegíveis e revisão da autorização server-side.

## Isolamento obrigatório da loja existente
A revisão destina-se exclusivamente à futura loja pública. Não deve alterar cadastro, visibilidade, acesso, preço, carrinho, pedidos, pagamentos ou rotinas da loja interna autenticada. A prévia de interface em `tests/fixtures/private-human-review/index.html` utiliza apenas documentos fictícios, dados em memória e acesso local; não chama APIs nem grava autorizações reais. Para visualizá-la localmente, servir a raiz do repositório por HTTP em 127.0.0.1 e abrir esse caminho. A interface não foi integrada ao aplicativo nem ao banco real. Nenhuma autorização comercial decorre desses pareceres.

## Evidência de QA
O GitHub Actions, execução 46186993185, confirmou 649 testes aprovados, nenhum erro e um teste ignorado na suíte de 650, incluindo o ensaio SQL do responsável único. Acrescentados testes da interface local para designação, troca de responsável, nova versão, limpeza de histórico ao alternar para membro comum e ausência de integração com a loja existente. Estes novos testes ainda dependem da execução de CI. O módulo permanece sem integração ou liberação comercial.

## Painel administrativo — consulta privada
A execução 46187313107 confirmou 652/653 testes, zero falhas, um ignorado. O novo candidato `audit-status.sql` adiciona exclusivamente a consulta de contagens e do estado do próprio administrador, sem conceder acesso direto a tabelas, nomes, documentos ou pareceres. O cartão em Admin → Configurações consulta o servidor sob demanda, protegido por sessão e geração. A função de administrador principal existente usa uma lista protegida no servidor (`NEO_AUTH_ADMIN_IDS`); o painel não cria um novo principal nem atribui automaticamente o responsável. Ainda não há designação pelo painel ou autorização comercial. Nenhum SQL foi aplicado remotamente. A consulta depende de homologação do novo teste SQL e da integração com a versão atual de Produção; não implantar a branch divergente diretamente.
