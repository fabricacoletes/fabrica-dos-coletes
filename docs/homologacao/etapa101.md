# Etapa101 — ordens de commit, bloqueio e recuperação do orçamento

Commit8fc39d7c4770e39a6c010e86a6e610749541c45f. Deploy7fb1dc69-35e6-4a03-9749-9cbbe83f68ef observado SUCCESS/Online,1/1réplicas. Projeto/ambiente/serviço de homologação previamente conferidos.

16/16 verificações executadas e lidas: automações desligadas; espera real do POST observada no PostgreSQL sob exclusão SQL não confirmada; rejeição após commit, mensagem sem SQL e nenhuma gravação; espera real do DELETE observada sob vínculo SQL não confirmado; conflito409 após commit e preservação do vínculo; POST503 após bloqueio prolongado sem orçamento; recuperação201 sem duplicação; DELETE409 do vínculo criado por POST; ausência de pagamento/início de produção; limpeza de processos/clientes próprios; automações desligadas no fim. Regressão99 repetida28/28 com limpeza.

Evidências HTTP: ordem exclusão primeiro=>POST400,erro Cliente, vendedor ou produto não encontrado. Atualize os dados e tente novamente.; ordem vínculo primeiro=>DELETE409,erro Este cliente possui vínculos e não pode ser excluído.; bloqueio prolongado=>POST503,erro Cadastro em atualização. Aguarde e tente novamente.

As barreiras usam uma transaçãoSQL e um handlerHTTP em cada ordem; não são dois handlersHTTP simultâneos. Complementam as seis corridasHTTP/HTTP da99, nas quais ambas as combinações de resposta foram observadas em uma regressão anterior. Espera observada via pg_stat_activity/pg_blocking_pids; não presumida por atraso fixo. Fixtures exclusivas, cliente inativo, nenhum contato externo/pagamento. Numeração fictícia consumida sem rebobinar sequência.

POST de orçamento passou a limitar lock_timeout3s, mapear bloqueios/deadlock para503, referência ausente para400 e mensagem de entrada inválida para400; erros desconhecidos retornam500 genérico. ErrosSQL não são expostos na resposta do POST.

Validação local: tsc completo e build completo passaram;12 testes existentes de segurança/pagamentos passaram. Logs integrais no diretório evidencias101. Nenhuma nova chamadaOpenAI/Meta. Main/produção inalteradas, Chave Geral/IA/follow-ups desligados.

Acumulado de asserções de baterias, reexecuções/mocks excluídos:1.726+16=1.742; não representa contratos independentes sem sobreposição. Próxima falha identificada no código: PUT de orçamento pode converter fase e modificar venda;DELETE pode inativar venda pela rota de orçamento. Etapa102 protege essas operações e testa somente fixtures próprias.
