# Incremento de lotes Connect AI — 01/12/2026

Base 89d42ed3d50e7c87f16d14580f44ae05af0914bf. Builds e contratos publicados conferidos: Teste 3491f9e, Produção 0f4d495, Windows 1e12d21. O banco Teste possui tabelas de montagem, lotes e itens. A publicação do Worker e o consentimento de escrita permanecem pendentes de homologação; não habilitar o catálogo de lotes antecipadamente.

Alterações: o serviço exige autorização booleana explícita, e o runner valida todas as linhas reclamadas antes da primeira gravação, rejeitando IDs duplicados, destinos de campanha/canal misturados e payloads incoerentes. Mantém limites 60 itens/30 por montagem/6 por execução, idempotência nativa e parada por resultado incerto. Testes de regressão adicionados; executar suite Node antes de publicar. O banco e a infraestrutura não foram alterados. A leitura das definições do broker remoto não pôde ser concluída; a validação desta etapa é de código, não de integração SQL.
