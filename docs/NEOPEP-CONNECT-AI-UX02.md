# Central Connect AI UX02

Base pública c962b6f4daa3004889052530fe82d0438caeed4f. O recurso administrativo servido pelo domínio oficial foi comparado por SHA-256 com o arquivo dessa base. A branch de homologação é homologacao/connect-ai-ux02-20261206.

A nova autorização autônoma usa escopo, período e limite, revisão e confirmação. A busca local consulta apenas itens retornados pela conexão selecionada. Cada canal tem memória de seleção durante o uso do painel. A troca de conexão desmonta o painel e descarta seleções e desafios. A preparação biométrica acontece depois da revisão e a autenticação depende de um toque separado. O autenticador permanece disponível. Recibos e autorizações usam a RPC existente.

A Central reorganiza propostas assistidas, autorizações, históricos, filtros de gerenciamento, conexão principal, conhecimento e instalação. O catálogo autenticado, a agregação global de recibos e o diagnóstico Windows ainda precisam de contratos de leitura autorizados no navegador. A área de histórico encaminha para as consultas de cada módulo.

## Validação e integração

A CI da branch executa a regressão e a matriz de Chromium e WebKit. O ensaio visual usa apenas o editor local e dados sintéticos para a autorização. As capturas estão nos artefatos de cada execução. A biometria física, a sessão real e a integração Edge V6 precisam de homologação coordenada em iPhone. O ensaio não concede autorizações, agenda ou envia campanhas.

Para publicação coordenada, valide a versão atual de Produção, aplique os deltas web sobre a versão publicada e confira a versão do cache do admin e do service worker. Valide uma sessão administrativa e os fluxos biométricos existentes no ambiente autorizado antes de promover. Em caso de regressão, restaure o deployment anterior e confirme a invalidação do cache. O pacote não contém migrações.
