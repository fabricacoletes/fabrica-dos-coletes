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

## Complemento executado — anexos

Commit ef87a42a4a94386f3c1832e920e6094b3c528c40: 18/18 cenários aprovados no job migration 116381763193, run 38722951400; 34 regressões de conversão/recebimento e 35 de produção/entrega/cancelamento aprovadas. Deployment 681ba21a-947b-436f-9480-8e7e0b89223b observado SUCCESS; healthcheck HTTP 200/database connected em 15/10/2026 10:52:04 UTC.

## Complemento — PDF com desconto duplicado

Commit de reprodução e608b813a050f12e6f85c9a7701529a3a3890ab3; run 38723240161, job migration 116382728231: geração real Chromium produziu PDF, caso sem desconto passou; caso com valor_total líquido 90 e desconto geral 10 imprimiu R$80,00, esperado R$90,00. PDFs temporários removidos.

Correção em lib/orcamento-pdf-renderer.ts: utiliza quoteTotal, a mesma regra central de totais líquidos/compatibilidade legada; soma subtotais em centavos para evitar erro binário. Não modifica pedidos, recebimentos, aparência do documento ou políticas comerciais.

scripts/testar-pdf-real.mjs gera PDFs reais em Chromium do CI. Seis cenários: sem desconto, total líquido sem desconto duplicado, compatibilidade legada, desconto por item e geral, soma decimal de centavos, rejeição de total inconsistente antes de abrir Chromium. Confere assinatura binária PDF, tamanho não vazio, MIME/cache, valor na página efetivamente renderizada e conteúdo de observação escapado sem executar script. Bloqueia requisições externas na página. Limpeza do diretório próprio e fechamento do Chromium.

Resultado final desses seis cenários e build/deploy deste complemento: consultar execuções associadas a este commit antes de declarar aprovação. A geração binária agora tem teste real; revisão visual de paginação, geração autenticada no Railway e persistência de arquivos após redeploy continuam pendentes. Essa seção atualiza a pendência inicial de geração binária, sem antecipar o resultado do CI.
