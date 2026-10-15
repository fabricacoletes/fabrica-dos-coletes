# Anexos e comprovantes — 15/10/2026

Branch exclusiva candidata-producao-segura. HEAD inicial ce97ad4ddd95f0a8ee26e7a5deee7922dc7b1da9. Nenhuma mudança em main, produção, variáveis ou dados Railway.

## Reprodução e correções

Commit d42cd413c9876d6285f186b8174b98d3908178f9; run 38722742346, job migration 116381048562: listagem direta de anexos retornou HTTP 200 sem sessão, esperado 401. Limpeza do schema e diretório temporário confirmada. Esse teste direto não afirma que o middleware público estivesse liberando acesso.

app/api/processos/[id]/arquivos/route.ts agora exige sessão no GET, rejeita MIME ausente e grava o anexo em transação com bloqueio do pedido ativo. Se INSERT/escrita falhar antes do COMMIT, faz rollback e remove o arquivo criado. Se a resposta do COMMIT for perdida, preserva arquivo potencialmente confirmado e retorna 503/resultado_incerto, orientando consultar a lista antes de reenviar. Não remove registros ou arquivos alheios.

app/api/processos/[id]/arquivos/[arquivoId]/route.ts codifica nome UTF-8 em Content-Disposition e inclui nosniff, mantendo cache privado sem armazenamento.

app/api/processos/[id]/pagamentos/[pagamentoId]/comprovante/route.ts inclui cache privado/no-store e nosniff.

scripts/testar-anexos-postgres.mjs executa handlers reais com arquivos reais em diretório temporário e PostgreSQL 16 efêmero. Workflow candidata-build.yml inclui a bateria. Sessão fictícia somente no processo CI; nenhuma rota alternativa de autenticação criada.

## 18 cenários da bateria

Listagem e upload sem sessão; gravação real e vínculo; download de bytes idênticos/cache privado; rejeição de outro pedido; pedido inativo sem resíduos; MIME proibido; MIME ausente; arquivo vazio; acima de 20 MB; falha de INSERT sem arquivo órfão; identificação do responsável; arquivo físico ausente com erro controlado; resposta de COMMIT perdida preserva vínculo/arquivo; download de anexo sem sessão; comprovante sem sessão; bytes/cache do comprovante; comprovante não pode ser acessado por outro pedido.

Cleanup: DROP apenas do schema UUID criado pela bateria, ausência em pg_namespace conferida; remoção do diretório temporário próprio e ausência conferida. Nenhuma fixture Railway. A bateria não comprova persistência de volume após redeploy, armazenamento S3, varredura de malware, autenticacão real ou interface.

Resultado de testes/build/deploy deste commit deve ser lido nas execuções associadas antes de informar sucesso. Nenhum resultado futuro é antecipado neste documento.

## PDFs e pendências

Endpoint de PDF revisado: exige sessão e orçamento ativo e delega a geração ao renderer real com Chromium. Geração binária e revisão visual do PDF não executadas nesta bateria; continuam pendentes. Também permanecem pendentes persistência após redeploy/volume, upload pela interface, sessão real e casos com falhas físicas de armazenamento/limpeza.

Chave Geral, IA e follow-ups não alterados; não houve consulta SQL das flags nesta etapa. Nenhum envio externo, pagamento ou movimentação financeira. Estorno e devolução física continuam sem procedimento específico implementado. Backups restauráveis e teste de recuperação seguem como requisitos de produção.
