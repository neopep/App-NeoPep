# Worker PDF isolado — candidato de QA

O usuário confirmou backup manual atualizado e pediu adiar a restauração local, pois não consegue executá-la agora. Ensaio de recuperação permanece pendente, sem atribuir referência de restauração fictícia nem ativar exclusões. Os prazos 90/365 já foram aprovados. A interface e a ativação seletiva JSON/pareceres permanecem preparadas.

## Evolução independente
- pdf-worker.py recebe somente bytes PDF por stdin, lê no máximo 2 MiB + 1 byte, chama o preflight QPDF existente e retorna metadados mínimos (hash original, tamanho, páginas, perfil) ou rejeição genérica. Não é endpoint HTTP, não guarda arquivos nem recebe credenciais.
- Dockerfile.pdf-worker cria candidato não privilegiado. Testes executam cada arquivo fictício em contêiner independente, rede desativada, filesystem somente leitura, tmpfs limitado, capacidades removidas, no-new-privileges, limites CPU/memória/PIDs e sem montagem de socket Docker ou credenciais. Testes verificam propriedades de isolamento no processo e resultado/hash dos documentos fictícios. CI estende o job pdf-preflight. Execução ainda pendente.
- A imagem de QA usa tag base e pacotes não fixados por digest/versão. Não publicar como runtime definitivo sem fixar artefato, revisar vulnerabilidades, garantir atualizações e comprovar isolamento no host real. Docker não é garantia absoluta contra escape.

## Integração restante
Host/broker dedicado, sem disponibilizar socket Docker ao servidor web, precisa autenticar e revalidar a sessão, limitar corpo, fila, concorrência, timeout e saída do worker, conferir SHA-256 dos bytes exatos antes de persistir, implementar inspeção antimalware, vincular resultado à operação autorizada e impedir chamadas de arquivamento sem análise. O worker atual é apenas uma peça de QA, não o broker. Downloads futuros privados, attachment/no-store/nosniff, sem abrir original automaticamente. Nenhum serviço pago contratado.

Nenhuma migração, deployment, alteração de permissão ou gravação real. Não modificar Teste, loja, pagamentos, catálogo, Connect AI ou frente financeira. A restauração do backup manual e procedimento externo de exclusões ficam adiados, não homologados.