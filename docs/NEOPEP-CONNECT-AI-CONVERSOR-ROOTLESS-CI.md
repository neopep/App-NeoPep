# Evidências da CI rootless do conversor JPEG

Em 3 de dezembro de 2026, a validação partiu de
`a64eafbedc6d7af2b8d6b6c3ddc4181019bbbd72`. A revisão ensaiada foi
`0182d6f53115cb83b2ec6007544fc200430ab90c`. Os 18 ensaios HTTP
anteriores foram preservados sem nova execução.

| Execução | Evidência |
| --- | --- |
| [47180772185](https://github.com/neopep/App-NeoPep/actions/runs/47180772185) | Ubuntu 24.04. RootlessKit reportou `fork/exec /proc/self/exe: permission denied` e indicou a restrição de namespaces do AppArmor. |
| [47181090297](https://github.com/neopep/App-NeoPep/actions/runs/47181090297) | Ubuntu 22.04. O daemon rootless saiu antes da verificação de cgroups. O build independente em Ubuntu 24.04, com CA do runner e rede de build do host, recebeu do APT `The repository 'https://deb.debian.org/debian trixie Release' does not have a Release file.` |

O digest da base oficial está fixado na receita e o ImageMagick está
fixado na revisão Debian `8:7.1.1.43+dfsg1-1+deb13u14`. O runner não
gerou um ID da imagem final. A etapa que mede CPU, memória, swap, PIDs,
filesystem, rede e UID e executa os codecs ficou bloqueada pelo setup
rootless. Foram verificados localmente a sintaxe Bash e os 14 hashes
SHA-256 do manifesto.

O próximo ensaio requer um runner descartável autorizado com namespace
rootless funcional, cgroup v2 delegado e acesso HTTPS aos índices
Debian assinados. Para medir o contrato HTTP completo, o operador
precisa disponibilizar em VPC descartável o artefato oficial do scanner,
o parser aprovado, as assinaturas atualizadas e o cliente candidato
com credencial efêmera. A imagem esperada do scanner consta no guia
`integrations/campaign-mcp/validator-candidate/CONVERSION-JPEG.md`.
O scanner oficial não estava disponível no daemon local. O cliente
candidato e o prazo integral com scanner permanecem sem homologação.

Nenhum deploy, SQL remoto, disparo, alteração no Worker ou no
`fileParams`, mudança de permissões em Produção ou ativação de gates.
